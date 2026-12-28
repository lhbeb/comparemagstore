import { NextRequest, NextResponse } from 'next/server';
import { getOrdersCount } from '@/lib/supabase/orders';
import { getAdminSession } from '@/lib/supabase/auth-server';
import { isStripeOperator } from '@/lib/admin/access';

// GET - Return only the total order count (bypasses 1000-row PostgREST limit)
export async function GET(request: NextRequest) {
  try {
    const session = await getAdminSession();
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const count = await getOrdersCount(isStripeOperator(session.email) ? { checkoutFlows: ['stripe', 'stripe-hosted'] } : {});
    return NextResponse.json({ count });
  } catch (error) {
    console.error('Error fetching orders count:', error);
    return NextResponse.json({ error: 'Failed to retrieve orders count' }, { status: 500 });
  }
}
