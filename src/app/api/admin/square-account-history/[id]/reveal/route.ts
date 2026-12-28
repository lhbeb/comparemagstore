import { NextRequest, NextResponse } from 'next/server';
import { getStripeKeyHistoryAdmin } from '@/lib/admin/stripeKeyHistoryAuth';
import { decryptSquareToken } from '@/lib/square/accountHistory';
import { supabaseAdmin } from '@/lib/supabase/server';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await getStripeKeyHistoryAdmin(request);
    if (!auth) return NextResponse.json({ error: 'Super Admin access required.' }, { status: 403 });
    const { id } = await params;
    const { data, error } = await supabaseAdmin.from('square_account_links')
      .select('access_token_ciphertext,access_token_iv,access_token_tag')
      .eq('id', id).maybeSingle();
    if (error || !data) return NextResponse.json({ error: 'Square account history record not found.' }, { status: 404 });
    const accessToken = decryptSquareToken(data);
    const { error: auditError } = await supabaseAdmin.from('square_account_links').update({
      last_revealed_at: new Date().toISOString(), last_revealed_by: auth.email,
    }).eq('id', id);
    if (auditError) throw new Error('Could not audit the Square access token reveal.');
    return NextResponse.json({ accessToken }, { headers: { 'Cache-Control': 'private, no-store, max-age=0' } });
  } catch (error) {
    console.error('[Square Account History] Token reveal failed:', error instanceof Error ? error.message : 'Unknown error');
    return NextResponse.json({ error: 'Could not reveal this Square access token.' }, { status: 500 });
  }
}
