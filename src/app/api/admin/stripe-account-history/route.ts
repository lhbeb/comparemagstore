import { NextRequest, NextResponse } from 'next/server';
import { getStripeKeyHistoryAdmin } from '@/lib/admin/stripeKeyHistoryAuth';
import { supabaseAdmin } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const auth = await getStripeKeyHistoryAdmin(request);
    if (!auth) return NextResponse.json({ error: 'Super Admin access required.' }, { status: 403 });

    const fullHistory = request.nextUrl.searchParams.get('scope') === 'all';
    const accountPage = (offset: number) => supabaseAdmin.from('stripe_account_links')
      .select('id,stripe_account_id,account_label,mode,publishable_key,secret_key_masked,linked_by,linked_at,last_linked_at,linked_count,last_revealed_at,last_revealed_by')
      .order('last_linked_at', { ascending: false }).order('id').range(offset, offset + 249);
    const { data: rows, error } = await accountPage(0);
    if (error) throw new Error(`Could not read Stripe account history: ${error.message}`);

    if (rows && rows.length === 250) {
      for (let offset = 250; ; offset += 250) {
        const page = await accountPage(offset);
        if (page.error) throw page.error;
        rows.push(...page.data);
        if (page.data.length < 250) break;
      }
    }
    const accounts = await Promise.all((rows || []).map(async (row) => {
      const orderPage = (offset: number) => supabaseAdmin.from('orders')
        .select('id,order_number,product_title,product_slug,product_price,status,stripe_payment_status,paid_at,created_at', { count: 'exact' })
        .eq('stripe_account_link_id', row.id).order('created_at', { ascending: false }).order('id').range(offset, offset + 249);
      const readPaidTotals = async () => {
        const totals: Record<string, number> = {};
        let paidCount = 0;
        for (;;) {
          const { data, error } = await supabaseAdmin.from('orders').select('product_price,currency:full_order_data->product->>currency')
          .eq('stripe_account_link_id', row.id).in('checkout_flow', ['stripe', 'stripe-hosted'])
          .in('stripe_payment_status', ['succeeded', 'partially_refunded', 'refunded', 'disputed', 'dispute_lost', 'dispute_won'])
          .not('paid_at', 'is', null).order('id').range(paidCount, paidCount + 249);
          if (error) throw new Error('Could not load successful payment totals.');
          for (const order of data) {
            const currency = String(order.currency || 'USD').toUpperCase();
            totals[currency] = (totals[currency] || 0) + Math.round(Number(order.product_price) * 100);
          }
          paidCount += data.length;
          if (data.length < 250) return { paidCount, totals };
        }
      };
      const [{ data: orders, error: ordersError, count }, { paidCount, totals }] = await Promise.all([
        orderPage(0), readPaidTotals(),
      ]);
      if (ordersError) throw new Error('Could not read the orders assigned to a Stripe account.');
      if (fullHistory && orders) {
        for (let offset = orders.length; offset < (count || 0); offset += 250) {
          const page = await orderPage(offset);
          if (page.error || !page.data.length) throw new Error('Could not load the remaining orders.');
          orders.push(...page.data);
        }
      }
      return {
        id: row.id,
        stripeAccountId: row.stripe_account_id,
        label: row.account_label,
        mode: row.mode,
        publishableKey: row.publishable_key,
        secretKeyMasked: row.secret_key_masked,
        linkedBy: row.linked_by,
        linkedAt: row.linked_at,
        lastLinkedAt: row.last_linked_at,
        linkedCount: row.linked_count,
        lastRevealedAt: row.last_revealed_at,
        lastRevealedBy: row.last_revealed_by,
        orderCount: count || 0,
        paymentCount: paidCount,
        grossPaymentTotals: Object.entries(totals).map(([currency, cents]) => ({ currency, amount: cents / 100 })),
        orders: (orders || []).map(order => ({
          id: order.id,
          orderNumber: order.order_number,
          product: order.product_title || order.product_slug,
          amount: Number(order.product_price) || 0,
          status: order.status,
          paymentStatus: order.stripe_payment_status,
          paidAt: order.paid_at,
          createdAt: order.created_at,
        })),
        ordersTruncated: (count || 0) > (orders?.length || 0),
      };
    }));

    const { count: unassignedCount, error: unassignedError } = await supabaseAdmin.from('orders')
      .select('id', { count: 'exact', head: true })
      .in('checkout_flow', ['stripe', 'stripe-hosted']).is('stripe_account_link_id', null);
    if (unassignedError) throw new Error('Could not count older Stripe orders without an account link.');

    return NextResponse.json({ accounts, unassignedLegacyOrderCount: unassignedCount || 0 }, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    console.error('[Stripe Account History] Could not load history:', error instanceof Error ? error.message : 'Unknown error');
    return NextResponse.json({ error: 'Could not load Stripe account history.' }, { status: 500 });
  }
}
