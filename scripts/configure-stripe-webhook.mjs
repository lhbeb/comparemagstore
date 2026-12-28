import { pathToFileURL } from 'node:url';
import dotenv from 'dotenv';
import Stripe from 'stripe';
import { createClient } from '@supabase/supabase-js';
import { STRIPE_WEBHOOK_API_VERSION, STRIPE_WEBHOOK_EVENTS } from '../src/lib/stripe/webhook-events.mjs';

export const STRIPE_WEBHOOK_URL = 'https://www.takimia.com/api/webhooks/stripe';

export async function configureStripeWebhook({ stripe, config, loadStored, saveStored }) {
  const publishableMode = config.publishable_key?.startsWith('pk_live_') ? 'live'
    : config.publishable_key?.startsWith('pk_test_') ? 'test' : null;
  const secretMode = /^(?:sk|rk)_live_/.test(config.secret_key || '') ? 'live'
    : /^(?:sk|rk)_test_/.test(config.secret_key || '') ? 'test' : null;
  if (!config.is_active || !publishableMode || publishableMode !== secretMode || config.mode !== secretMode) {
    throw new Error('Active Stripe keys or environment are invalid. No webhook was changed.');
  }

  // Read the protected storage before creating anything at Stripe. Never place
  // the signing secret in a public config endpoint, terminal output, or a file.
  const stored = await loadStored();
  const endpoints = [];
  for await (const endpoint of stripe.webhookEndpoints.list({ limit: 100 })) {
    if (endpoint.url === STRIPE_WEBHOOK_URL) endpoints.push(endpoint);
  }
  if (endpoints.length > 1) throw new Error('Multiple matching webhook endpoints exist. Review them in Stripe; no endpoint was changed.');

  const existing = endpoints[0];
  if (existing) {
    const hasBoundSecret = stored?.is_active && /^whsec_[A-Za-z0-9]+$/.test(stored.secret_key || '') &&
      stored.publishable_key === config.publishable_key && stored.mode === config.mode &&
      stored.updated_by === `stripe-webhook:${existing.id}`;
    if (!hasBoundSecret) {
      throw new Error('A webhook endpoint already exists, but its signing secret is not safely stored for this account and endpoint. Recover its signing secret in Stripe before continuing; no secret was rotated.');
    }
    if (existing.api_version !== STRIPE_WEBHOOK_API_VERSION) {
      throw new Error('The existing webhook uses another API version. Review its version in Stripe; no endpoint was changed.');
    }
    const complete = STRIPE_WEBHOOK_EVENTS.every(event => existing.enabled_events.includes(event));
    if (!complete || existing.status !== 'enabled') {
      await stripe.webhookEndpoints.update(existing.id, {
        enabled_events: [...STRIPE_WEBHOOK_EVENTS], disabled: false,
      });
    }
    return { status: complete && existing.status === 'enabled' ? 'already_configured' : 'updated', endpointId: existing.id };
  }

  const endpoint = await stripe.webhookEndpoints.create({
    url: STRIPE_WEBHOOK_URL,
    api_version: STRIPE_WEBHOOK_API_VERSION,
    enabled_events: [...STRIPE_WEBHOOK_EVENTS],
    description: 'Takimia verified order payment and checkout events',
  });
  if (!/^whsec_[A-Za-z0-9]+$/.test(endpoint.secret || '')) {
    throw new Error('Stripe did not return a signing secret. Check the newly created endpoint in Stripe.');
  }
  await saveStored({
    provider: 'stripe-webhook',
    publishable_key: config.publishable_key,
    secret_key: endpoint.secret,
    mode: config.mode,
    is_active: true,
    updated_by: `stripe-webhook:${endpoint.id}`,
  }, stored?.id);
  return { status: 'created', endpointId: endpoint.id };
}

async function main() {
  dotenv.config({ path: '.env.local', quiet: true });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) throw new Error('Missing server-side Supabase configuration.');
  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: config, error } = await db.from('payment_settings')
    .select('publishable_key, secret_key, mode, is_active').eq('provider', 'stripe').eq('is_active', true).single();
  if (error || !config) throw new Error('Could not read the active Stripe configuration.');
  const stripe = new Stripe(config.secret_key, { apiVersion: STRIPE_WEBHOOK_API_VERSION, timeout: 15000, maxNetworkRetries: 1 });
  const result = await configureStripeWebhook({
    stripe, config,
    async loadStored() {
      const { data, error: readError } = await db.from('payment_settings')
        .select('id, publishable_key, secret_key, mode, is_active, updated_by').eq('provider', 'stripe-webhook').maybeSingle();
      if (readError) throw new Error('Could not read protected webhook configuration. No endpoint was created.');
      return data;
    },
    async saveStored(row, existingId) {
      const { error: writeError } = existingId
        ? await db.from('payment_settings').update(row).eq('id', existingId)
        : await db.from('payment_settings').insert(row);
      if (writeError) throw new Error('Webhook endpoint was created, but saving its signing configuration failed. Inspect the endpoint in Stripe before retrying.');
    },
  });
  console.log(JSON.stringify(result));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    // Stripe errors can include sensitive request context; only print our own
    // safe operational errors, or the provider's error category.
    console.error(error?.type ? `Stripe webhook setup failed (${error.type}).` : error.message);
    process.exitCode = 1;
  });
}
