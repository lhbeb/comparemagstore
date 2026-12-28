import { NextRequest, NextResponse } from 'next/server';
import { getOrderById } from '@/lib/supabase/orders';

export const dynamic = 'force-dynamic';

function parseRecord(value: unknown): Record<string, any> {
  if (value && typeof value === 'object') return value as Record<string, any>;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

export async function POST(request: NextRequest) {
  try {
    const { orderId } = await request.json();
    if (typeof orderId !== 'string' || !orderId.trim() || orderId.length > 100) {
      return NextResponse.json({ error: 'Invalid order reference' }, { status: 400 });
    }

    const order = await getOrderById(orderId.trim());
    if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 });

    const fullOrderData = parseRecord(order.full_order_data);
    const bmcPayment = parseRecord(fullOrderData.buymeacoffeePayment);
    const isConfirmed = order.status === 'paid' && (
      order.checkout_flow !== 'buymeacoffee' || Boolean(bmcPayment.transactionId && bmcPayment.confirmedAt)
    );

    if (!isConfirmed) {
      return NextResponse.json({ status: 'pending' }, { headers: { 'Cache-Control': 'no-store' } });
    }

    return NextResponse.json({
      status: 'paid',
      orderId: order.id,
      productSlug: order.product_slug,
      productTitle: order.product_title || '',
      amount: Math.round(Number(order.product_price) * 100),
      currency: String(fullOrderData?.product?.currency || bmcPayment.currency || 'USD').toUpperCase(),
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[Order Verification] Failed to verify order:', error instanceof Error ? error.message : 'Unknown error');
    return NextResponse.json({ error: 'Unable to verify order' }, { status: 500 });
  }
}
