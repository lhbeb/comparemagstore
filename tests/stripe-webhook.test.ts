import assert from 'node:assert/strict';
import { test } from 'node:test';
import type Stripe from 'stripe';
import { getStripeWebhookSecret, selectStripeWebhookSecret, type StoredStripeWebhookConfig } from '../src/lib/stripe/webhookConfig';
import { confirmStripeWebhookPayment } from '../src/lib/stripe/webhookConfirmation';
import { confirmStripePayment, type StripeOrder } from '../src/lib/stripe/paymentConfirmation';
import { STRIPE_WEBHOOK_API_VERSION, STRIPE_WEBHOOK_EVENTS } from '../src/lib/stripe/webhook-events.mjs';
import { configureStripeWebhook, STRIPE_WEBHOOK_URL } from '../scripts/configure-stripe-webhook.mjs';

const config = { publishableKey: 'pk_live_fixture', mode: 'live' as const, isActive: true };
const stored: StoredStripeWebhookConfig = { secret_key: 'whsec_storedFixture', publishable_key: config.publishableKey, mode: 'live', is_active: true };

test('stored webhook secrets are trusted only for the active Stripe key and environment', () => {
  assert.equal(selectStripeWebhookSecret(config, stored, 'whsec_environmentFixture'), stored.secret_key);
  for (const change of [
    { publishable_key: 'pk_live_other' }, { mode: 'test' }, { is_active: false }, { secret_key: 'sk_live_notSigningSecret' },
  ]) {
    assert.equal(selectStripeWebhookSecret(config, { ...stored, ...change }), null);
    assert.equal(selectStripeWebhookSecret(config, { ...stored, ...change }, 'whsec_environmentFixture'), 'whsec_environmentFixture');
  }
  assert.equal(selectStripeWebhookSecret({ ...config, isActive: false }, stored, 'whsec_environmentFixture'), null);
  assert.equal(selectStripeWebhookSecret(config, null, 'malformed'), null);
});

test('a database config outage retains a valid environment secret and otherwise fails closed', async () => {
  const unavailable = async () => { throw new Error('offline'); };
  assert.equal(await getStripeWebhookSecret(config, unavailable, 'whsec_environmentFixture'), 'whsec_environmentFixture');
  assert.equal(await getStripeWebhookSecret(config, unavailable, ''), null);
});

const order: StripeOrder = {
  id: '11111111-1111-4111-a111-111111111111', checkout_flow: 'stripe', product_slug: 'test-product',
  product_price: 12, status: 'pending_payment', stripe_checkout_session_id: 'cs_fixture', email_sent: true,
  full_order_data: { product: { currency: 'USD' } },
};
const payment = { id: 'pi_fixture', status: 'succeeded', amount: 1200, amount_received: 1200, currency: 'usd', metadata: {} } as Stripe.PaymentIntent;
const session = { id: 'cs_fixture', payment_intent: payment.id, metadata: { order_id: order.id, product_slug: order.product_slug } } as unknown as Stripe.Checkout.Session;

test('a PaymentIntent event finds its saved Checkout Session order before authoritative confirmation', async () => {
  const calls: string[] = [];
  const stripe = { paymentIntents: { async retrieve(id: string) { calls.push(id); return payment; } } } as unknown as Stripe;
  const result = await confirmStripeWebhookPayment(stripe, payment.id, undefined, {
    getOrder: async () => { throw new Error('No direct metadata order lookup expected'); },
    findOrder: async () => ({ order, session }),
    confirm: (saved, intent, linked) => confirmStripePayment(saved, intent, linked, {
      markPaid: async saved => { calls.push('paid'); return { ...saved, status: 'paid' }; },
      sendInitialEmail: async () => ({ success: true }),
      notifyPaid: async () => { calls.push('notify'); return { success: true }; },
    }),
  });
  assert.equal(result?.status, 'paid');
  assert.deepEqual(calls, ['pi_fixture', 'paid', 'notify']);
});

test('session fallback never bypasses amount verification', async () => {
  let paid = false;
  const stripe = { paymentIntents: { async retrieve() { return { ...payment, amount: 1 }; } } } as unknown as Stripe;
  await assert.rejects(confirmStripeWebhookPayment(stripe, payment.id, undefined, {
    getOrder: async () => null,
    findOrder: async () => ({ order, session }),
    confirm: (saved, intent, linked) => confirmStripePayment(saved, intent, linked, {
      markPaid: async saved => { paid = true; return saved; },
      sendInitialEmail: async () => ({ success: true }), notifyPaid: async () => ({ success: true }),
    }),
  }), /amount or currency/);
  assert.equal(paid, false);
});

function setupFixture(existing: any[] = [], saved: any = null) {
  const calls: any[] = [];
  let row = saved;
  const input = {
    config: { publishable_key: config.publishableKey, secret_key: 'rk_live_fixture', mode: 'live', is_active: true },
    stripe: { webhookEndpoints: {
      list: () => ({ async *[Symbol.asyncIterator]() { yield* existing; } }),
      create: async (params: any) => { calls.push(['create', params]); return { id: 'we_fixture', secret: 'whsec_createdFixture' }; },
      update: async (...args: any[]) => { calls.push(['update', ...args]); },
    } },
    loadStored: async () => row,
    saveStored: async (value: any) => { calls.push(['save']); row = value; },
  };
  return { input, calls, get row() { return row; } };
}

test('webhook setup creates only the supported signed events and stores the secret without output', async () => {
  const fixture = setupFixture();
  const result = await configureStripeWebhook(fixture.input);
  assert.deepEqual(result, { status: 'created', endpointId: 'we_fixture' });
  assert.deepEqual(fixture.calls[0][1].enabled_events, [...STRIPE_WEBHOOK_EVENTS]);
  assert.equal(fixture.calls[0][1].url, STRIPE_WEBHOOK_URL);
  assert.equal(fixture.calls[0][1].api_version, STRIPE_WEBHOOK_API_VERSION);
  assert.equal(fixture.row.secret_key, 'whsec_createdFixture');
  assert.equal(fixture.row.updated_by, 'stripe-webhook:we_fixture');
  assert.equal(JSON.stringify(result).includes('whsec_'), false);
});

test('webhook setup is idempotent and does not rotate an existing unrecoverable signing secret', async () => {
  const endpoint = { id: 'we_fixture', url: STRIPE_WEBHOOK_URL, status: 'enabled', api_version: STRIPE_WEBHOOK_API_VERSION, enabled_events: [...STRIPE_WEBHOOK_EVENTS] };
  const fixture = setupFixture([endpoint], { ...stored, updated_by: 'stripe-webhook:we_fixture' });
  assert.equal((await configureStripeWebhook(fixture.input)).status, 'already_configured');
  assert.deepEqual(fixture.calls, []);
  for (const row of [null, { ...stored, updated_by: 'stripe-webhook:we_other' }, { ...stored, publishable_key: 'pk_live_other' }]) {
    const blocked = setupFixture([endpoint], row);
    await assert.rejects(configureStripeWebhook(blocked.input), /signing secret is not safely stored/);
    assert.deepEqual(blocked.calls, []);
  }
});
