import { createHmac, timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getSquareCredentials, squareApiBaseUrl, type SquareMode } from '@/lib/square/config';
import { supabaseAdmin } from '@/lib/supabase/server';
import { sendSquarePaymentSuccessNotification } from '@/lib/email/sender';
import { decryptSquareToken, decryptSquareWebhookSignature } from '@/lib/square/accountHistory';

export const runtime = 'nodejs';

function validSignature(rawBody: string, signature: string, url: string, key: string) {
  const expected = createHmac('sha256', key).update(url + rawBody).digest('base64');
  const a = Buffer.from(expected);
  const b = Buffer.from(signature || '');
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const signature = request.headers.get('x-square-hmacsha256-signature') || '';
  try {
    type Candidate = { mode: SquareMode; accessToken: string; locationId: string; webhookSignatureKey: string; webhookUrl: string; accountLinkId: string | null };
    const candidates: Candidate[] = [];
    const { data: history, error: historyError } = await supabaseAdmin.from('square_account_links')
      .select('id,mode,location_id,webhook_url,access_token_ciphertext,access_token_iv,access_token_tag,webhook_signature_ciphertext,webhook_signature_iv,webhook_signature_tag')
      .order('linked_at', { ascending: false });
    if (historyError) throw new Error('Could not load saved Square account history for webhook verification.');
    for (const row of history || []) {
      candidates.push({
        mode: row.mode as SquareMode,
        accessToken: decryptSquareToken(row),
        locationId: String(row.location_id),
        webhookSignatureKey: decryptSquareWebhookSignature(row),
        webhookUrl: String(row.webhook_url),
        accountLinkId: String(row.id),
      });
    }
    for (const candidate of ['sandbox', 'production'] as const) {
      const config = await getSquareCredentials(candidate).catch(() => null);
      if (config?.accessToken && config.webhookSignatureKey && config.webhookUrl) {
        candidates.push({ ...config, accountLinkId: config.accountLinkId });
      }
    }
    const credentials = candidates.find(candidate => validSignature(rawBody, signature, candidate.webhookUrl, candidate.webhookSignatureKey));
    if (!credentials) return NextResponse.json({ error: 'Invalid Square webhook signature.' }, { status: 401 });
    const mode = credentials.mode;

    const event = JSON.parse(rawBody);
    if (!['payment.created', 'payment.updated'].includes(String(event.type))) return NextResponse.json({ received: true });
    const paymentId = String(event.data?.object?.payment?.id || '');
    if (!paymentId) return NextResponse.json({ received: true });
    const response = await fetch(`${squareApiBaseUrl(mode)}/v2/payments/${encodeURIComponent(paymentId)}`, {
      headers: { Authorization: `Bearer ${credentials.accessToken}`, 'Square-Version': '2026-11-18' },
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload.payment) throw new Error('Could not retrieve Square payment for confirmation.');
    const payment = payload.payment;
    if (payment.status !== 'COMPLETED') return NextResponse.json({ received: true, status: payment.status });
    if (!payment.order_id || payment.location_id !== credentials.locationId) throw new Error('Square payment does not match the configured location/order.');

    const { data: order, error: orderError } = await supabaseAdmin.from('orders').select('*')
      .eq('square_order_id', payment.order_id).eq('square_mode', mode).eq('checkout_flow', 'square-checkout').maybeSingle();
    if (orderError) throw new Error('Could not find the CompareMag order for this Square payment.');
    if (!order) return NextResponse.json({ received: true, unmatched: true });
    if (order.square_account_link_id && credentials.accountLinkId && order.square_account_link_id !== credentials.accountLinkId) {
      throw new Error('Square payment was sent by an account different from the one assigned to this order.');
    }
    if (Number(payment.amount_money?.amount) !== Math.round(Number(order.product_price) * 100) ||
        String(payment.amount_money?.currency || '').toUpperCase() !== String(order.full_order_data?.product?.currency || 'USD').toUpperCase()) {
      throw new Error('Square payment amount/currency does not match the saved order.');
    }
    if (order.paid_at && order.square_payment_id === payment.id) {
      const notification = await sendSquarePaymentSuccessNotification(order, {
        paymentId: payment.id,
        amount: Number(payment.amount_money.amount),
        currency: String(payment.amount_money.currency || 'USD'),
        paidAt: order.paid_at,
      });
      if (!notification.success) throw new Error('Square payment was recorded, but the admin notification needs retry.');
      return NextResponse.json({ received: true, alreadyProcessed: true });
    }
    if (order.paid_at) throw new Error('A different payment is already recorded for this order.');
    const paidAt = payment.updated_at || new Date().toISOString();
    const { data: updated, error: updateError } = await supabaseAdmin.from('orders').update({
      status: 'paid', is_converted: true, paid_at: paidAt, square_payment_status: 'COMPLETED',
      square_payment_id: payment.id, square_paid_at: paidAt,
      ...(credentials.accountLinkId ? { square_account_link_id: credentials.accountLinkId } : {}),
      updated_at: new Date().toISOString(),
    }).eq('id', order.id).is('paid_at', null).select('*').maybeSingle();
    if (updateError) throw new Error(`Could not record Square payment: ${updateError.message}`);
    if (!updated) {
      const { data: latest } = await supabaseAdmin.from('orders').select('square_payment_id,paid_at').eq('id', order.id).maybeSingle();
      if (latest?.square_payment_id === payment.id && latest?.paid_at) {
        const notification = await sendSquarePaymentSuccessNotification({ ...order, ...latest }, {
          paymentId: payment.id,
          amount: Number(payment.amount_money.amount),
          currency: String(payment.amount_money.currency || 'USD'),
          paidAt: latest.paid_at,
        });
        if (!notification.success) throw new Error('Square payment was recorded, but the admin notification needs retry.');
        return NextResponse.json({ received: true, alreadyProcessed: true });
      }
      throw new Error('Payment arrived while order status changed.');
    }
    const notification = await sendSquarePaymentSuccessNotification(updated, {
      paymentId: payment.id,
      amount: Number(payment.amount_money.amount),
      currency: String(payment.amount_money.currency || 'USD'),
      paidAt,
    });
    if (!notification.success) throw new Error('Square payment was recorded, but the admin notification needs retry.');
    return NextResponse.json({ received: true, status: 'paid' });
  } catch (error) {
    console.error('[Square webhook] Processing failed:', error instanceof Error ? error.message : 'Unknown error');
    return NextResponse.json({ error: 'Square payment confirmation failed.' }, { status: 500 });
  }
}
