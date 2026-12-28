import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { getStripeKeyHistoryAdmin } from '@/lib/admin/stripeKeyHistoryAuth';
import { decryptStripeSecret } from '@/lib/stripe/accountHistory';
import { supabaseAdmin } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

type BalanceResult = {
  payment: 'unpaid' | 'processing' | 'paid' | 'refunded' | 'unknown';
  balance: 'pending' | 'available' | 'not_applicable' | 'unknown';
  availableOn: string | null;
};

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await getStripeKeyHistoryAdmin(request);
    if (!auth) return NextResponse.json({ error: 'Super Admin access required.' }, { status: 403 });

    const { id } = await context.params;
    const { data: account, error: accountError } = await supabaseAdmin.from('stripe_account_links')
      .select('id,stripe_account_id,mode,secret_key_ciphertext,secret_key_iv,secret_key_tag')
      .eq('id', id).maybeSingle();
    if (accountError || !account) return NextResponse.json({ error: 'Stripe account history record not found.' }, { status: 404 });

    const secretKey = decryptStripeSecret(account);
    const stripe = new Stripe(secretKey, { apiVersion: '2026-09-30.endive', timeout: 10000, maxNetworkRetries: 1 });
    const { data: orders, error } = await supabaseAdmin.from('orders')
      .select('id,status,stripe_payment_status,stripe_payment_intent_id,paid_at')
      .eq('stripe_account_link_id', id).in('checkout_flow', ['stripe', 'stripe-hosted'])
      .order('created_at', { ascending: false }).limit(50);
    if (error) throw new Error('Could not read Stripe orders for balance status.');

    const statuses: Record<string, BalanceResult> = {};
    // Bound Stripe API concurrency so opening this audit view does not create a burst.
    let cursor = 0;
    const workers = Array.from({ length: Math.min(4, orders?.length || 0) }, async () => {
      while (cursor < (orders?.length || 0)) {
        const index = cursor++;
        const order = orders![index];
        const recordedStatus = String(order.stripe_payment_status || '').toLowerCase();
        if (['refunded', 'partially_refunded', 'disputed', 'dispute_lost', 'dispute_won'].includes(recordedStatus)) {
          statuses[order.id] = { payment: 'refunded', balance: 'not_applicable', availableOn: null };
          continue;
        }
        if (!order.stripe_payment_intent_id) {
          statuses[order.id] = order.paid_at || order.status === 'paid' || recordedStatus === 'succeeded'
            ? { payment: 'paid', balance: 'unknown', availableOn: null }
            : { payment: 'unpaid', balance: 'not_applicable', availableOn: null };
          continue;
        }
        try {
          const intent = await stripe.paymentIntents.retrieve(order.stripe_payment_intent_id, {
            expand: ['latest_charge.balance_transaction'],
          });
          if (intent.status !== 'succeeded') {
            statuses[order.id] = {
              payment: intent.status === 'processing' ? 'processing' : 'unpaid',
              balance: 'not_applicable',
              availableOn: null,
            };
            continue;
          }
          let charge = typeof intent.latest_charge === 'string' || !intent.latest_charge
            ? null
            : intent.latest_charge as Stripe.Charge;
          if (!charge && typeof intent.latest_charge === 'string') {
            charge = await stripe.charges.retrieve(intent.latest_charge, { expand: ['balance_transaction'] });
          }
          let balanceTransaction = charge?.balance_transaction && typeof charge.balance_transaction !== 'string'
            ? charge.balance_transaction as Stripe.BalanceTransaction
            : null;
          if (!balanceTransaction && typeof charge?.balance_transaction === 'string') {
            balanceTransaction = await stripe.balanceTransactions.retrieve(charge.balance_transaction);
          }
          statuses[order.id] = {
            payment: 'paid',
            balance: balanceTransaction?.status === 'available' ? 'available' : balanceTransaction?.status === 'pending' ? 'pending' : 'unknown',
            availableOn: balanceTransaction?.available_on ? new Date(balanceTransaction.available_on * 1000).toISOString() : null,
          };
        } catch {
          statuses[order.id] = order.paid_at
            ? { payment: 'paid', balance: 'unknown', availableOn: null }
            : { payment: 'unknown', balance: 'unknown', availableOn: null };
        }
      }
    });
    await Promise.all(workers);

    return NextResponse.json({ statuses, checkedCount: Object.keys(statuses).length, limit: 50 }, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    console.error('[Stripe Account History] Balance status check failed:', error instanceof Error ? error.message : 'Unknown error');
    return NextResponse.json({ error: 'Could not check Stripe payment balance status.' }, { status: 500 });
  }
}
