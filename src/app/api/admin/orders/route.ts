import { NextRequest, NextResponse } from 'next/server';
import { getAllOrders } from '@/lib/supabase/orders';
import { getAdminSession } from '@/lib/supabase/auth-server';
import { isStripeOperator } from '@/lib/admin/access';

// GET - List all orders
export async function GET(request: NextRequest) {
  try {
    const session = await getAdminSession();
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const orders = await getAllOrders(isStripeOperator(session.email) ? { checkoutFlows: ['stripe', 'stripe-hosted'] } : {});
    return NextResponse.json(orders);
  } catch (error) {
    console.error('Error fetching orders:', error);
    return NextResponse.json(
      { error: 'Failed to retrieve orders' },
      { status: 500 }
    );
  }
}

