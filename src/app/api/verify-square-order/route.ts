import { createHmac, timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/server';
import { sendSquarePaymentSuccessNotification } from '@/lib/email/sender';
import { decryptSquareToken } from '@/lib/square/accountHistory';
import { getSquareCredentials, squareApiBaseUrl, type SquareMode } from '@/lib/square/config';

export const runtime = 'nodejs';

function isValidReceipt(orderId: string, receipt: string) {
  if (!/^[0-9a-f-]{36}$/i.test(orderId) || !/^[0-9a-f]{64}$/i.test(receipt)) return false;
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) return false;
  const expected = createHmac('sha256', secret).update(`comparemag-square-return:${orderId}`).digest();
  const supplied = Buffer.from(receipt, 'hex');
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

async function getCredentialsForOrder(order: any) {
  const mode = (order.square_mode === 'production' ? 'production' : 'sandbox') as SquareMode;
  if (order.square_account_link_id) {
    const { data: account, error } = await supabaseAdmin.from('square_account_links')
      .select('id,mode,location_id,access_token_ciphertext,access_token_iv,access_token_tag')
      .eq('id', order.square_account_link_id).maybeSingle();
    if (error) throw new Error('Could not load the Square account linked to this order.');
    if (account && account.mode === mode) {
      return {
        mode,
        locationId: String(account.location_id),
        accessToken: decryptSquareToken(account),
      };
    }
  }

  const active = await getSquareCredentials(mode);
  if (!active?.accessToken || !active.locationId || (order.square_account_link_id && active.accountLinkId !== order.square_account_link_id)) {
    throw new Error('The Square account for this order is unavailable.');
  }
  return { mode, locationId: active.locationId, accessToken: active.accessToken };
}

async function findCompletedPayment(order: any, credentials: { mode: SquareMode; locationId: string; accessToken: string }) {
  if (!order.square_order_id) return null;
  const orderResponse = await fetch(`${squareApiBaseUrl(credentials.mode)}/v2/orders/${encodeURIComponent(order.square_order_id)}`, {
    headers: { Authorization: `Bearer ${credentials.accessToken}`, 'Square-Version': '2026-11-18' },
    cache: 'no-store',
    signal: AbortSignal.timeout(10000),
  });
  const orderResult = await orderResponse.json().catch(() => ({}));
  if (!orderResponse.ok || !orderResult.order) throw new Error('Could not verify the Square order.');
  if (orderResult.order.id !== order.square_order_id || orderResult.order.location_id !== credentials.locationId) {
    throw new Error('The Square order does not match the account linked to this checkout.');
  }

  const paymentIds = Array.from(new Set<string>((orderResult.order.tenders || [])
    .map((tender: any) => String(tender.payment_id || ''))
    .filter(Boolean)));
  for (const paymentId of paymentIds) {
    const response = await fetch(`${squareApiBaseUrl(credentials.mode)}/v2/payments/${encodeURIComponent(paymentId)}`, {
      headers: { Authorization: `Bearer ${credentials.accessToken}`, 'Square-Version': '2026-11-18' },
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.payment) throw new Error('Could not verify the Square payment.');
    const payment = result.payment;
    if (payment.status !== 'COMPLETED') continue;
    if (payment.order_id !== order.square_order_id || payment.location_id !== credentials.locationId) {
      throw new Error('The Square payment does not match this checkout.');
    }
    const expectedAmount = Math.round(Number(order.product_price) * 100);
    const expectedCurrency = String(order.full_order_data?.product?.currency || 'USD').toUpperCase();
    if (Number(payment.amount_money?.amount) !== expectedAmount || String(payment.amount_money?.currency || '').toUpperCase() !== expectedCurrency) {
      throw new Error('The Square payment amount does not match this order.');
    }
    return payment;
  }
  return null;
}

async function notifyAdmin(order: any, payment: any, paidAt: string) {
  const notification = await sendSquarePaymentSuccessNotification(order, {
    paymentId: payment.id,
    amount: Number(payment.amount_money.amount),
    currency: String(payment.amount_money.currency || 'USD'),
    paidAt,
  });
  if (!notification.success) throw new Error('The payment was recorded, but the admin notification needs retry.');
}

export async function POST(request: NextRequest) {
  try {
    const { orderId, receipt } = await request.json();
    if (typeof orderId !== 'string' || typeof receipt !== 'string' || !isValidReceipt(orderId, receipt)) {
      return NextResponse.json({ status: 'pending' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
    }

    const { data: order, error } = await supabaseAdmin.from('orders')
      .select('id,status,paid_at,product_title,product_slug,product_price,customer_email,full_order_data,square_mode,square_order_id,square_account_link_id,square_payment_status,square_payment_id,square_paid_at')
      .eq('id', orderId).eq('checkout_flow', 'square-checkout').maybeSingle();
    if (error || !order) return NextResponse.json({ status: 'pending' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });

    const credentials = await getCredentialsForOrder(order);
    const payment = order.paid_at && order.square_payment_status === 'COMPLETED'
      ? { id: order.square_payment_id, amount_money: { amount: Math.round(Number(order.product_price) * 100), currency: String(order.full_order_data?.product?.currency || 'USD') } }
      : await findCompletedPayment(order, credentials);
    if (!payment) return NextResponse.json({ status: 'pending' }, { headers: { 'Cache-Control': 'no-store' } });

    const paidAt = order.paid_at || payment.updated_at || new Date().toISOString();
    let confirmedOrder = order;
    if (!order.paid_at) {
      const { data: updated, error: updateError } = await supabaseAdmin.from('orders').update({
        status: 'paid', is_converted: true, paid_at: paidAt, square_payment_status: 'COMPLETED',
        square_payment_id: payment.id, square_paid_at: paidAt, updated_at: new Date().toISOString(),
      }).eq('id', order.id).eq('checkout_flow', 'square-checkout').is('paid_at', null).select('*').maybeSingle();
      if (updateError) throw new Error(`Could not record Square payment: ${updateError.message}`);
      if (updated) confirmedOrder = updated;
      else {
        const { data: latest, error: latestError } = await supabaseAdmin.from('orders').select('*').eq('id', order.id).maybeSingle();
        if (latestError || latest?.square_payment_id !== payment.id || !latest?.paid_at) throw new Error('The order changed while Square payment was being confirmed.');
        confirmedOrder = latest;
      }
    }

    await notifyAdmin(confirmedOrder, payment, String(confirmedOrder.paid_at || paidAt));
    return NextResponse.json({
      status: 'paid', orderId: order.id, amount: Number(payment.amount_money.amount),
      currency: String(payment.amount_money.currency || 'USD').toUpperCase(),
      productTitle: order.product_title, productSlug: order.product_slug,
      customerEmail: order.customer_email, quantity: Number(order.full_order_data?.product?.quantity || 1),
    }, { headers: { 'Cache-Control': 'no-store, max-age=0' } });
  } catch (error) {
    console.error('[Square return] Verification failed:', error instanceof Error ? error.message : 'Unknown error');
    return NextResponse.json({ status: 'pending' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
