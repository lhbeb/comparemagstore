import 'server-only';
import { supabaseAdmin } from '@/lib/supabase/server';

export type SquareMode = 'sandbox' | 'production';
export interface SquareCredentials {
  mode: SquareMode;
  applicationId: string;
  accessToken: string;
  locationId: string;
  accountLinkId: string | null;
  webhookSignatureKey: string;
  webhookUrl: string;
}
export interface SquareCheckoutControl {
  enabled: boolean;
  mode: SquareMode;
  makeWebhookUrl: string;
}

const CACHE_MS = 10_000;
let controlCache: { value: SquareCheckoutControl; at: number } | null = null;
const credentialsCache = new Map<SquareMode, { value: SquareCredentials | null; at: number }>();

export function squareApiBaseUrl(mode: SquareMode) {
  return mode === 'sandbox' ? 'https://connect.squareupsandbox.com' : 'https://connect.squareup.com';
}

export async function getSquareCheckoutControl(): Promise<SquareCheckoutControl> {
  if (controlCache && Date.now() - controlCache.at < CACHE_MS) return controlCache.value;
  const { data, error } = await supabaseAdmin.from('square_checkout_settings')
    .select('enabled,mode,make_webhook_url').eq('id', true).maybeSingle();
  if (error) throw new Error(`Could not read Square checkout settings: ${error.message}`);
  const value: SquareCheckoutControl = data ? {
    enabled: Boolean(data.enabled),
    mode: data.mode === 'production' ? 'production' : 'sandbox',
    makeWebhookUrl: String(data.make_webhook_url || ''),
  } : { enabled: false, mode: 'sandbox', makeWebhookUrl: '' };
  controlCache = { value, at: Date.now() };
  return value;
}

export async function getSquareCredentials(mode: SquareMode): Promise<SquareCredentials | null> {
  const cached = credentialsCache.get(mode);
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.value;
  const { data, error } = await supabaseAdmin.from('square_credentials')
    .select('mode,application_id,access_token,location_id,webhook_signature_key,webhook_url,square_account_link_id')
    .eq('mode', mode).maybeSingle();
  if (error) throw new Error(`Could not read Square ${mode} credentials: ${error.message}`);
  let value: SquareCredentials | null = data ? {
    mode,
    applicationId: String(data.application_id || ''),
    accessToken: String(data.access_token || ''),
    locationId: String(data.location_id || ''),
    accountLinkId: data.square_account_link_id ? String(data.square_account_link_id) : null,
    webhookSignatureKey: String(data.webhook_signature_key || ''),
    webhookUrl: String(data.webhook_url || ''),
  } : null;
  // Local environment variables are a development bootstrap only. Make's private
  // worker still reads live credentials from square_credentials in the database.
  const envMode = process.env.SQUARE_MODE === 'production' ? 'production' : 'sandbox';
  if (!value && envMode === mode && process.env.SQUARE_ACCESS_TOKEN && process.env.SQUARE_APPLICATION_ID && process.env.SQUARE_LOCATION_ID) {
    value = {
      mode,
      applicationId: process.env.SQUARE_APPLICATION_ID,
      accessToken: process.env.SQUARE_ACCESS_TOKEN,
      locationId: process.env.SQUARE_LOCATION_ID,
      accountLinkId: null,
      webhookSignatureKey: process.env.SQUARE_WEBHOOK_SIGNATURE_KEY || '',
      webhookUrl: process.env.SQUARE_WEBHOOK_URL || '',
    };
  }
  credentialsCache.set(mode, { value, at: Date.now() });
  return value;
}

export function invalidateSquareConfigCache() {
  controlCache = null;
  credentialsCache.clear();
}
