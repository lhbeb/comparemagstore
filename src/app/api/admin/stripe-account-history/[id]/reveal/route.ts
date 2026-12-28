import { NextRequest, NextResponse } from 'next/server';
import { getStripeKeyHistoryAdmin } from '@/lib/admin/stripeKeyHistoryAuth';
import { decryptStripeSecret } from '@/lib/stripe/accountHistory';
import { supabaseAdmin } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await getStripeKeyHistoryAdmin(request);
    if (!auth) return NextResponse.json({ error: 'Super Admin access required.' }, { status: 403 });
    const { id } = await params;
    const { data, error } = await supabaseAdmin.from('stripe_account_links')
      .select('secret_key_ciphertext,secret_key_iv,secret_key_tag')
      .eq('id', id).maybeSingle();
    if (error || !data) return NextResponse.json({ error: 'Stripe account key record not found.' }, { status: 404 });
    const secretKey = decryptStripeSecret(data);
    const { error: auditError } = await supabaseAdmin.from('stripe_account_links').update({
      last_revealed_at: new Date().toISOString(),
      last_revealed_by: auth.email,
    }).eq('id', id);
    if (auditError) throw new Error('Could not audit the Stripe key reveal.');
    return NextResponse.json({ secretKey }, { headers: { 'Cache-Control': 'private, no-store, max-age=0' } });
  } catch (error) {
    console.error('[Stripe Account History] Key reveal failed:', error instanceof Error ? error.message : 'Unknown error');
    return NextResponse.json({ error: 'Could not reveal this Stripe key.' }, { status: 500 });
  }
}
