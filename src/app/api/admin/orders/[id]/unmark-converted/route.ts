import { getAdminJwtSecret } from '@/lib/admin/sessionSecret';
import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/server';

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

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const startTime = Date.now();
  try {
    const { id } = await params;

    // Verify user is SUPER_ADMIN
    const adminRole = request.cookies.get('admin_role')?.value;
    const adminEmail = request.cookies.get('admin_email')?.value?.toLowerCase();
    const token = request.cookies.get('admin_token')?.value;

    let isAuthorizedSuperAdmin = adminRole === 'SUPER_ADMIN' || adminEmail === 'elmahboubimehdi@gmail.com' || adminEmail === 'matrix01mehdi@gmail.com';

    if (!isAuthorizedSuperAdmin && token) {
      try {
        const { jwtVerify } = await import('jose');
        const JWT_SECRET = getAdminJwtSecret();
        const { payload } = await jwtVerify(token, new TextEncoder().encode(JWT_SECRET));
        const decodedEmail = (payload as any).email?.toLowerCase();
        const decodedRole = (payload as any).role;
        if (decodedRole === 'SUPER_ADMIN' || decodedEmail === 'elmahboubimehdi@gmail.com' || decodedEmail === 'matrix01mehdi@gmail.com') {
          isAuthorizedSuperAdmin = true;
        }
      } catch {}
    }

    if (!isAuthorizedSuperAdmin) {
      return NextResponse.json(
        { error: 'Access denied. Only Super Admins can undo order conversion.' },
        { status: 403 }
      );
    }

    if (!id) {
      return NextResponse.json({ error: 'Order ID is required' }, { status: 400 });
    }

    // Perform the update — set is_converted back to false
    const { data, error } = await supabaseAdmin
      .from('orders')
      .select('id, checkout_flow, full_order_data')
      .eq('id', id)
      .single();

    if (error || !data) {
      return NextResponse.json(
        { error: 'Order not found', details: error?.message },
        { status: 404 }
      );
    }

    if (data.checkout_flow !== 'buymeacoffee') {
      return NextResponse.json(
        { error: 'Manual payment marking is only available for Buy Me a Coffee orders.' },
        { status: 409 }
      );
    }

    const fullOrderData = parseRecord(data.full_order_data);
    const nextFullOrderData = { ...fullOrderData };
    delete nextFullOrderData.buymeacoffeePayment;

    const { data: updatedOrder, error: updateError } = await supabaseAdmin
      .from('orders')
      .update({
        is_converted: false,
        status: 'pending_payment',
        paid_at: null,
        full_order_data: nextFullOrderData,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select();

    if (updateError) {
      console.error('❌ [UNMARK-CONVERTED] Supabase update error:', updateError);
      return NextResponse.json(
        { error: 'Failed to undo conversion', details: updateError.message },
        { status: 500 }
      );
    }

    if (!updatedOrder || updatedOrder.length === 0) {
      return NextResponse.json(
        { error: 'Order not found or update blocked' },
        { status: 404 }
      );
    }

    const duration = Date.now() - startTime;
    console.log(`✅ [UNMARK-CONVERTED] Order ${id} unmarked in ${duration}ms`);

    return NextResponse.json({ success: true, order: updatedOrder[0] });
  } catch (error) {
    return NextResponse.json(
      { error: 'Internal server error', details: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}
