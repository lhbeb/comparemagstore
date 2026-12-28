import 'server-only';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';
import { supabaseAdmin } from '@/lib/supabase/server';
import type { SquareMode } from '@/lib/square/config';

function encryptionKey() {
  const masterKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
  if (!masterKey) throw new Error('Supabase service key is unavailable for Square key history encryption.');
  return createHash('sha256').update('comparemag:square-account-history:v1:').update(masterKey).digest();
}

function fingerprint(token: string) {
  return createHmac('sha256', encryptionKey()).update(token).digest('hex');
}

export function maskSquareToken(token: string) {
  return `${token.slice(0, 5)}${'*'.repeat(Math.max(8, token.length - 9))}${token.slice(-4)}`;
}

function encryptToken(token: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return {
    access_token_ciphertext: ciphertext.toString('base64'),
    access_token_iv: iv.toString('base64'),
    access_token_tag: cipher.getAuthTag().toString('base64'),
  };
}

function encryptWebhookSignature(signature: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(signature, 'utf8'), cipher.final()]);
  return {
    webhook_signature_ciphertext: ciphertext.toString('base64'),
    webhook_signature_iv: iv.toString('base64'),
    webhook_signature_tag: cipher.getAuthTag().toString('base64'),
  };
}

export function decryptSquareWebhookSignature(record: { webhook_signature_ciphertext: string; webhook_signature_iv: string; webhook_signature_tag: string }) {
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(record.webhook_signature_iv, 'base64'));
  decipher.setAuthTag(Buffer.from(record.webhook_signature_tag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(record.webhook_signature_ciphertext, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

export function decryptSquareToken(record: { access_token_ciphertext: string; access_token_iv: string; access_token_tag: string }) {
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(record.access_token_iv, 'base64'));
  decipher.setAuthTag(Buffer.from(record.access_token_tag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(record.access_token_ciphertext, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

export async function linkSquareAccountKey(input: {
  applicationId: string;
  accessToken: string;
  webhookSignatureKey: string;
  locationId: string;
  webhookUrl: string;
  mode: SquareMode;
  merchantId: string;
  accountLabel?: string;
  linkedBy?: string;
}) {
  const keyFingerprint = fingerprint(input.accessToken);
  const { data: existing, error: lookupError } = await supabaseAdmin.from('square_account_links')
    .select('id,merchant_id,linked_count')
    .eq('mode', input.mode).eq('key_fingerprint', keyFingerprint).maybeSingle();
  if (lookupError) throw new Error(`Could not read Square account history: ${lookupError.message}`);

  const accountLabel = input.accountLabel?.trim() || `Square ${input.merchantId}`;
  if (existing) {
    if (existing.merchant_id !== input.merchantId) throw new Error('The saved Square token resolved to a different merchant than its history record.');
    const { error } = await supabaseAdmin.from('square_account_links').update({
      account_label: accountLabel,
      application_id: input.applicationId,
      location_id: input.locationId,
      webhook_url: input.webhookUrl,
      access_token_masked: maskSquareToken(input.accessToken),
      ...encryptWebhookSignature(input.webhookSignatureKey),
      linked_by: input.linkedBy || null,
      last_linked_at: new Date().toISOString(),
      linked_count: Number(existing.linked_count || 1) + 1,
    }).eq('id', existing.id);
    if (error) throw new Error(`Could not update Square account history: ${error.message}`);
    return { id: existing.id as string, merchantId: input.merchantId, accountLabel };
  }

  const { data, error } = await supabaseAdmin.from('square_account_links').insert({
    merchant_id: input.merchantId,
    account_label: accountLabel,
    mode: input.mode,
    application_id: input.applicationId,
    location_id: input.locationId,
    webhook_url: input.webhookUrl,
    ...encryptToken(input.accessToken),
    ...encryptWebhookSignature(input.webhookSignatureKey),
    access_token_masked: maskSquareToken(input.accessToken),
    key_fingerprint: keyFingerprint,
    linked_by: input.linkedBy || null,
  }).select('id').single();
  if (error || !data) throw new Error(`Could not create Square account history: ${error?.message || 'no record returned'}`);
  return { id: data.id as string, merchantId: input.merchantId, accountLabel };
}
