import { NextRequest, NextResponse } from 'next/server';
import { getAdminJwtSecret } from '@/lib/admin/sessionSecret';
import { supabaseAdmin } from '@/lib/supabase/server';
import { invalidateSquareConfigCache, squareApiBaseUrl, type SquareMode } from '@/lib/square/config';
import { linkSquareAccountKey } from '@/lib/square/accountHistory';
import { MAKE_BROWSER_RETURN_URL } from '@/lib/make/browserReturn';

async function authorize(request: NextRequest) {
  const { shouldBypassAuth } = await import('@/lib/supabase/auth');
  if (shouldBypassAuth()) return { email: 'dev@localhost' };
  const token = request.cookies.get('admin_token')?.value || request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return null;
  try {
    const { jwtVerify } = await import('jose');
    const { payload } = await jwtVerify(token, new TextEncoder().encode(getAdminJwtSecret()));
    if (!payload.isActive || !['SUPER_ADMIN', 'REGULAR_ADMIN', 'ADMIN'].includes(String(payload.role || '').toUpperCase())) return null;
    return { email: String(payload.email || 'admin') };
  } catch { return null; }
}

const mask = (value: string) => value ? `${value.slice(0, 5)}${'*'.repeat(Math.max(8, value.length - 9))}${value.slice(-4)}` : '';
const SQUARE_API_VERSION = '2026-11-18';

async function removeStoreWebhookSubscriptions(mode: SquareMode, accessToken: string) {
  const baseUrl = squareApiBaseUrl(mode);
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    'Square-Version': SQUARE_API_VERSION,
    'Content-Type': 'application/json',
  };

  let subscriptions: Array<Record<string, unknown>> = [];
  let cursor = '';
  for (let page = 0; page < 5; page++) {
    const response = await fetch(`${baseUrl}/v2/webhooks/subscriptions?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, {
      headers, cache: 'no-store', signal: AbortSignal.timeout(10000),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error('Square could not list webhook subscriptions. Use the Square app personal access token for this environment.');
    }
    subscriptions = subscriptions.concat(Array.isArray(result.subscriptions) ? result.subscriptions : []);
    cursor = String(result.cursor || '');
    if (!cursor) break;
  }

  const ownedSubscriptions = subscriptions.filter(item =>
    item.name === `CompareMag payment notifications (${mode})` ||
    (String(item.name || '').startsWith('CompareMag payment notifications') && String(item.notification_url || '').includes('/api/webhooks/square'))
  );
  for (const subscription of ownedSubscriptions) {
    const id = String(subscription.id || '');
    if (!id) continue;
    const response = await fetch(`${baseUrl}/v2/webhooks/subscriptions/${encodeURIComponent(id)}`, {
      method: 'DELETE', headers, cache: 'no-store', signal: AbortSignal.timeout(10000),
    });
    if (!response.ok && response.status !== 404) {
      throw new Error(`Square could not remove an old ${mode} notification subscription. Checkout settings were not changed.`);
    }
  }
}

export async function GET(request: NextRequest) {
  const auth = await authorize(request);
  if (!auth) return NextResponse.json({ error: 'Unauthorized: Admin access required.' }, { status: 401 });
  const [{ data: control, error: controlError }, { data: rows, error: rowsError }] = await Promise.all([
    supabaseAdmin.from('square_checkout_settings').select('enabled,mode,make_webhook_url,updated_at,updated_by').eq('id', true).maybeSingle(),
    supabaseAdmin.from('square_credentials').select('mode,application_id,access_token,location_id,updated_at,updated_by'),
  ]);
  if (controlError || rowsError) return NextResponse.json({ error: 'Square settings migration has not been applied.' }, { status: 503 });
  return NextResponse.json({
    enabled: Boolean(control?.enabled),
    mode: control?.mode === 'production' ? 'production' : 'sandbox',
    makeWebhookUrl: control?.make_webhook_url || process.env.SQUARE_MAKE_WEBHOOK_URL || '',
    credentials: Object.fromEntries((rows || []).map(row => [row.mode, {
      applicationId: row.application_id,
      accessTokenMasked: mask(row.access_token || ''),
      locationId: row.location_id,
      webhookConfigured: false,
      updatedAt: row.updated_at,
      updatedBy: row.updated_by,
    }])),
  }, { headers: { 'Cache-Control': 'private, no-store' } });
}

export async function POST(request: NextRequest) {
  const auth = await authorize(request);
  if (!auth) return NextResponse.json({ error: 'Unauthorized: Admin access required.' }, { status: 401 });
  try {
    const body = await request.json();
    const mode: SquareMode = body.mode === 'production' ? 'production' : 'sandbox';
    const enabled = Boolean(body.enabled);
    const makeWebhookUrl = String(body.makeWebhookUrl || process.env.SQUARE_MAKE_WEBHOOK_URL || '').trim();
    const submittedAppId = String(body.applicationId || '').trim();
    const submittedToken = String(body.accessToken || '').trim();
    const submittedLocation = String(body.locationId || '').trim();
    if (makeWebhookUrl) {
      let parsed: URL;
      try { parsed = new URL(makeWebhookUrl); } catch { return NextResponse.json({ error: 'Enter a valid Make webhook URL.' }, { status: 400 }); }
      if (parsed.protocol !== 'https:' || !parsed.hostname.endsWith('.make.com')) return NextResponse.json({ error: 'The Square scenario webhook must use HTTPS on a Make domain.' }, { status: 400 });
    }
    const { data: previous, error: readError } = await supabaseAdmin.from('square_credentials')
      .select('*').eq('mode', mode).maybeSingle();
    if (readError) throw new Error('Could not read existing Square credentials.');
    const envMode = process.env.SQUARE_MODE === 'production' ? 'production' : 'sandbox';
    const credentials = {
      application_id: submittedAppId || previous?.application_id || (envMode === mode ? process.env.SQUARE_APPLICATION_ID : '') || '',
      access_token: submittedToken && !submittedToken.includes('*') ? submittedToken : previous?.access_token || (envMode === mode ? process.env.SQUARE_ACCESS_TOKEN : '') || '',
      location_id: submittedLocation || previous?.location_id || (envMode === mode ? process.env.SQUARE_LOCATION_ID : '') || '',
      webhook_signature_key: '',
      webhook_url: MAKE_BROWSER_RETURN_URL,
    };
    let accountLinkId = previous?.square_account_link_id || null;

    if (enabled && (!credentials.application_id || !credentials.access_token || !credentials.location_id || !makeWebhookUrl)) {
      return NextResponse.json({ error: 'To enable Square, provide Application ID, Access Token and Location ID, and make sure the dedicated Make scenario is connected.' }, { status: 400 });
    }
    if (credentials.access_token) {
      const response = await fetch(`${squareApiBaseUrl(mode)}/v2/locations/${encodeURIComponent(credentials.location_id)}`, {
        headers: { Authorization: `Bearer ${credentials.access_token}`, 'Square-Version': '2026-11-18' },
        cache: 'no-store',
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.location?.id !== credentials.location_id) {
        return NextResponse.json({ error: `Square rejected the ${mode} credentials or Location ID.` }, { status: 400 });
      }
      const merchantId = String(result.location.merchant_id || '').trim();
      if (!merchantId) return NextResponse.json({ error: 'Square did not return a merchant ID for this location, so account history cannot be linked.' }, { status: 502 });

      const { data: savedCredentialRows, error: savedCredentialError } = await supabaseAdmin.from('square_credentials')
        .select('mode,access_token');
      if (savedCredentialError) throw new Error('Could not load saved Square environments to remove old notification subscriptions.');
      const accessTokens = new Map<SquareMode, string>();
      for (const saved of savedCredentialRows || []) accessTokens.set(saved.mode as SquareMode, String(saved.access_token || ''));
      accessTokens.set(mode, credentials.access_token);
      for (const environment of ['sandbox', 'production'] as const) {
        const environmentToken = accessTokens.get(environment);
        if (environmentToken) await removeStoreWebhookSubscriptions(environment, environmentToken);
      }
      const account = await linkSquareAccountKey({
        applicationId: credentials.application_id,
        accessToken: credentials.access_token,
        webhookSignatureKey: '',
        locationId: credentials.location_id,
        webhookUrl: credentials.webhook_url,
        mode,
        merchantId,
        accountLabel: String(result.location.business_name || '').trim() || undefined,
        linkedBy: auth.email,
      });
      accountLinkId = account.id;
    }

    if (credentials.access_token) {
      const { error } = await supabaseAdmin.from('square_credentials').upsert({
        mode, ...credentials, square_account_link_id: accountLinkId, updated_by: auth.email, updated_at: new Date().toISOString(),
      }, { onConflict: 'mode' });
      if (error) throw new Error('Could not save Square credentials. Apply the Square checkout database migration first.');
    }
    const { error: controlError } = await supabaseAdmin.from('square_checkout_settings').upsert({
      id: true, enabled, mode, make_webhook_url: makeWebhookUrl || null,
      updated_by: auth.email, updated_at: new Date().toISOString(),
    }, { onConflict: 'id' });
    if (controlError) throw new Error('Could not save Square checkout controls. Apply the Square checkout database migration first.');
    invalidateSquareConfigCache();
    return NextResponse.json({ success: true, message: enabled ? `Square ${mode} checkout is enabled. Make returns customers to CompareMag, which verifies each payment directly with Square.` : `Square ${mode} credentials are saved; checkout remains disabled.` });
  } catch (error) {
    console.error('[Square Settings] Save failed:', error instanceof Error ? error.message : 'Unknown error');
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not save Square settings.' }, { status: 500 });
  }
}
