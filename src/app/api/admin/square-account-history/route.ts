import { NextRequest, NextResponse } from 'next/server';
import { getStripeKeyHistoryAdmin } from '@/lib/admin/stripeKeyHistoryAuth';
import { supabaseAdmin } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const auth = await getStripeKeyHistoryAdmin(request);
    if (!auth) return NextResponse.json({ error: 'Super Admin access required.' }, { status: 403 });
    const fullHistory = request.nextUrl.searchParams.get('scope') === 'all';
    const { data: rows, error } = await supabaseAdmin.from('square_account_links')
      .select('id,merchant_id,account_label,mode,application_id,location_id,access_token_masked,linked_by,linked_at,last_linked_at,linked_count,last_revealed_at,last_revealed_by')
      .order('last_linked_at', { ascending: false }).order('id');
    if (error) throw new Error(`Could not read Square account history: ${error.message}`);

    const accounts = await Promise.all((rows || []).map(async row => {
      const readOrders = async (offset: number, limit: number) => supabaseAdmin.from('orders')
        .select('id,order_number,product_title,product_slug,product_price,status,square_payment_status,paid_at,created_at,full_order_data', { count: 'exact' })
        .eq('square_account_link_id', row.id).eq('checkout_flow', 'square-checkout')
        .order('created_at', { ascending: false }).order('id').range(offset, offset + limit - 1);
      const [firstPage, pendingResult] = await Promise.all([
        readOrders(0, 250),
        supabaseAdmin.from('orders').select('id', { count: 'exact', head: true })
          .eq('square_account_link_id', row.id).eq('checkout_flow', 'square-checkout')
          .in('status', ['pending', 'pending_payment']).is('paid_at', null),
      ]);
      if (firstPage.error || pendingResult.error) throw new Error('Could not read orders assigned to a Square account.');
      const accountOrders = firstPage.data || [];
      if (fullHistory) {
        for (let offset = accountOrders.length; offset < (firstPage.count || 0); offset += 250) {
          const page = await readOrders(offset, 250);
          if (page.error || !page.data?.length) throw new Error('Could not load all orders for a Square account.');
          accountOrders.push(...page.data);
        }
      }
      const totals: Record<string, number> = {};
      let paymentCount = 0;
      for (let offset = 0; ; offset += 250) {
        const page = await supabaseAdmin.from('orders').select('product_price,currency:full_order_data->product->>currency')
          .eq('square_account_link_id', row.id).eq('checkout_flow', 'square-checkout')
          .eq('square_payment_status', 'COMPLETED').not('paid_at', 'is', null)
          .order('id').range(offset, offset + 249);
        if (page.error) throw new Error('Could not calculate Square payment totals.');
        for (const order of page.data || []) {
          const currency = String(order.currency || 'USD').toUpperCase();
          totals[currency] = (totals[currency] || 0) + Math.round(Number(order.product_price) * 100);
        }
        paymentCount += page.data?.length || 0;
        if ((page.data || []).length < 250) break;
      }
      const orders = accountOrders.map(order => ({
        id: order.id,
        orderNumber: order.order_number,
        product: order.product_title || order.product_slug,
        amount: Number(order.product_price) || 0,
        status: order.status,
        paymentStatus: order.square_payment_status,
        paidAt: order.paid_at,
        createdAt: order.created_at,
        currency: String(order.full_order_data?.product?.currency || 'USD').toUpperCase(),
      }));
      return {
        id: row.id,
        merchantId: row.merchant_id,
        label: row.account_label,
        mode: row.mode,
        applicationId: row.application_id,
        locationId: row.location_id,
        accessTokenMasked: row.access_token_masked,
        linkedBy: row.linked_by,
        linkedAt: row.linked_at,
        lastLinkedAt: row.last_linked_at,
        linkedCount: row.linked_count,
        lastRevealedAt: row.last_revealed_at,
        lastRevealedBy: row.last_revealed_by,
        orderCount: firstPage.count || 0,
        paymentCount,
        pendingCount: pendingResult.count || 0,
        grossPaymentTotals: Object.entries(totals).map(([currency, cents]) => ({ currency, amount: cents / 100 })),
        orders,
        ordersTruncated: (firstPage.count || 0) > orders.length,
      };
    }));
    const { count: unassignedCount, error: unassignedError } = await supabaseAdmin.from('orders')
      .select('id', { count: 'exact', head: true }).eq('checkout_flow', 'square-checkout').is('square_account_link_id', null);
    if (unassignedError) throw new Error('Could not count older Square orders without an account link.');
    return NextResponse.json({ accounts, unassignedLegacyOrderCount: unassignedCount || 0 }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.error('[Square Account History] Could not load history:', error instanceof Error ? error.message : 'Unknown error');
    return NextResponse.json({ error: 'Could not load Square account history.' }, { status: 500 });
  }
}
