import 'server-only';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';
import Stripe from 'stripe';
import { supabaseAdmin } from '@/lib/supabase/server';

function encryptionKey() {
  const masterKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
  if (!masterKey) throw new Error('Supabase service key is unavailable for Stripe key history encryption.');
  return createHash('sha256').update('comparemag:stripe-account-history:v1:').update(masterKey).digest();
}

function fingerprint(secretKey: string) {
  return createHmac('sha256', encryptionKey()).update(secretKey).digest('hex');
}

export function maskStripeSecret(secretKey: string) {
  return `${secretKey.slice(0, 8)}${'*'.repeat(Math.max(4, secretKey.length - 12))}${secretKey.slice(-4)}`;
}

export function encryptStripeSecret(secretKey: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(secretKey, 'utf8'), cipher.final()]);
  return {
    secret_key_ciphertext: ciphertext.toString('base64'),
    secret_key_iv: iv.toString('base64'),
    secret_key_tag: cipher.getAuthTag().toString('base64'),
  };
}

export function decryptStripeSecret(record: { secret_key_ciphertext: string; secret_key_iv: string; secret_key_tag: string }) {
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(record.secret_key_iv, 'base64'));
  decipher.setAuthTag(Buffer.from(record.secret_key_tag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(record.secret_key_ciphertext, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

export async function linkStripeAccountKey(input: {
  publishableKey: string;
  secretKey: string;
  mode: 'test' | 'live';
  accountLabel?: string;
  linkedBy?: string;
}) {
  const stripe = new Stripe(input.secretKey, { apiVersion: '2026-09-30.endive', timeout: 10000, maxNetworkRetries: 1 });
  const account = await stripe.accounts.retrieve(null);
  const accountLabel = input.accountLabel?.trim() || account.business_profile?.name || `Stripe ${account.id}`;
  const keyFingerprint = fingerprint(input.secretKey);
  const { data: existing, error: lookupError } = await supabaseAdmin
    .from('stripe_account_links')
    .select('id,stripe_account_id,linked_count')
    .eq('mode', input.mode)
    .eq('key_fingerprint', keyFingerprint)
    .maybeSingle();
  if (lookupError) throw new Error(`Could not read Stripe account history: ${lookupError.message}`);

  if (existing) {
    if (existing.stripe_account_id !== account.id) throw new Error('The saved Stripe key resolved to a different account than its history record.');
    const { error } = await supabaseAdmin.from('stripe_account_links').update({
      account_label: accountLabel,
      publishable_key: input.publishableKey,
      secret_key_masked: maskStripeSecret(input.secretKey),
      linked_by: input.linkedBy || null,
      last_linked_at: new Date().toISOString(),
      linked_count: Number(existing.linked_count || 1) + 1,
    }).eq('id', existing.id);
    if (error) throw new Error(`Could not update Stripe account history: ${error.message}`);
    return { id: existing.id as string, stripeAccountId: account.id, accountLabel };
  }

  const { data, error } = await supabaseAdmin.from('stripe_account_links').insert({
    stripe_account_id: account.id,
    account_label: accountLabel,
    mode: input.mode,
    publishable_key: input.publishableKey,
    ...encryptStripeSecret(input.secretKey),
    secret_key_masked: maskStripeSecret(input.secretKey),
    key_fingerprint: keyFingerprint,
    linked_by: input.linkedBy || null,
  }).select('id').single();
  if (error || !data) throw new Error(`Could not create Stripe account history: ${error?.message || 'no record returned'}`);
  return { id: data.id as string, stripeAccountId: account.id, accountLabel };
}

export async function getActiveStripeAccountLinkId(secretKey: string, mode: string) {
  const { data, error } = await supabaseAdmin.from('payment_settings')
    .select('id,publishable_key,secret_key,mode,stripe_account_link_id')
    .eq('provider', 'stripe').eq('is_active', true).eq('mode', mode).eq('secret_key', secretKey)
    .maybeSingle();
  if (error) throw new Error(`Could not read the active Stripe account link: ${error.message}`);
  if (!data) return null;
  if (data.stripe_account_link_id) return data.stripe_account_link_id as string;

  // Automatically backfill the currently configured key after the additive
  // migration, so a fresh deployment does not interrupt checkout traffic.
  const link = await linkStripeAccountKey({
    publishableKey: data.publishable_key,
    secretKey: data.secret_key,
    mode: data.mode === 'test' ? 'test' : 'live',
  });
  const { data: updated, error: updateError } = await supabaseAdmin.from('payment_settings')
    .update({ stripe_account_link_id: link.id })
    .eq('id', data.id).eq('secret_key', secretKey).select('stripe_account_link_id').maybeSingle();
  if (updateError) throw new Error(`Could not link the active Stripe account: ${updateError.message}`);
  return (updated?.stripe_account_link_id || link.id) as string;
}
