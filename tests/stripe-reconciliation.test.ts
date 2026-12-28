import assert from 'node:assert/strict';
import { test } from 'node:test';
import type Stripe from 'stripe';
import { confirmStripePayment, matchesSavedStripeAddress, validateStripePayment, type StripeOrder } from '../src/lib/stripe/paymentConfirmation';
import { nextStripeCheckAt, scanStripeHistory } from '../src/lib/stripe/reconciliation';
import { hostedCheckoutDescription, hostedPaymentReference, hostedReturnUrls } from '../src/lib/stripe/hostedReference';
import { NextRequest } from 'next/server';
import { GET as cronRequest } from '../src/app/api/cron/reconcile-stripe-payments/route';

const order: StripeOrder = {
  id: '11111111-1111-4111-a111-111111111111', checkout_flow: 'stripe', product_slug: 'test-product',
  product_price: 123.45, status: 'pending_payment', stripe_payment_intent_id: 'pi_test',
  full_order_data: { product: { currency: 'USD' } }, email_sent: true,
};
const payment = (changes: Partial<Stripe.PaymentIntent> = {}) => ({
  id: 'pi_test', status: 'succeeded', amount: 12345, amount_received: 12345, currency: 'usd',
  metadata: { order_id: order.id, product_slug: order.product_slug, checkout_flow: 'stripe' },
  ...changes,
}) as Stripe.PaymentIntent;

test('only a complete matching Stripe payment confirms the saved order', () => {
  assert.equal(validateStripePayment(order, payment()).status, 'paid');
  for (const status of ['requires_payment_method', 'requires_confirmation', 'requires_action', 'processing', 'requires_capture', 'canceled'] as const) {
    assert.equal(validateStripePayment(order, payment({ status })).status, 'pending', status);
  }
  for (const changes of [{ amount: 12344 }, { amount_received: 12344 }, { currency: 'eur' }]) {
    assert.equal(validateStripePayment(order, payment(changes)).status, 'mismatch');
  }
});

test('wrong order, product, flow, or missing payment reference cannot confirm an order', () => {
  for (const metadata of [
    { order_id: 'different-order' }, { product_slug: 'different-product' }, { checkout_flow: 'buymeacoffee' },
  ] as Stripe.Metadata[]) assert.equal(validateStripePayment(order, payment({ metadata })).status, 'mismatch');
  assert.equal(validateStripePayment({ ...order, stripe_payment_intent_id: null }, payment({ metadata: {} })).status, 'mismatch');
  assert.equal(validateStripePayment({ ...order, checkout_flow: 'buymeacoffee' }, payment()).status, 'mismatch');
});

test('server-side metadata recovers a payment whose local link was not persisted', () => {
  assert.equal(validateStripePayment({ ...order, stripe_payment_intent_id: null }, payment()).status, 'paid');
});

test('a different successful payment cannot replace an already paid order', () => {
  assert.equal(validateStripePayment({ ...order, status: 'paid', stripe_payment_intent_id: 'pi_first' }, payment()).status, 'mismatch');
});

test('legacy hosted Checkout payments can be matched through their saved session', () => {
  const session = { id: 'cs_test', payment_intent: 'pi_test', metadata: { order_id: order.id, product_slug: order.product_slug } } as unknown as Stripe.Checkout.Session;
  assert.equal(validateStripePayment({ ...order, checkout_flow: 'stripe-hosted', stripe_payment_intent_id: null, stripe_checkout_session_id: 'cs_test' }, payment({ metadata: {} }), session).status, 'paid');
  assert.equal(validateStripePayment(order, payment({ metadata: {} }), { ...session, payment_intent: 'pi_wrong' }).status, 'mismatch');
  assert.equal(validateStripePayment({ ...order, stripe_payment_intent_id: null }, payment({ metadata: {} }), { ...session, payment_intent: 'pi_wrong' }).status, 'mismatch');
});

test('hosted checkout uses the plugin description with a cleaned name and the local order date', () => {
  const createdAt = '2026-09-04T01:30:00Z';
  assert.equal(hostedCheckoutDescription('  Ana   <b>María</b>  ', createdAt), 'Service for Ana María - 03/Sep');
  for (const name of [null, '', '   ', 'buyer@example.com']) {
    assert.equal(hostedCheckoutDescription(name, createdAt), 'Service for Customer - 03/Sep');
  }
});

test('hosted references require the matching saved session, payment, amount and currency', () => {
  const saved = { ...order, checkout_flow: 'stripe-hosted', stripe_checkout_session_id: 'cs_test', stripe_payment_intent_id: null };
  const reference = hostedPaymentReference(saved.id);
  const metadata = { payment_reference: reference };
  const session = { id: 'cs_test', payment_intent: 'pi_test', client_reference_id: reference, metadata } as Stripe.Checkout.Session;
  assert.equal(validateStripePayment(saved, payment({ metadata }), session).status, 'paid');
  assert.equal(validateStripePayment(saved, payment({ metadata })).status, 'mismatch');
  for (const change of [{ id: 'cs_other' }, { client_reference_id: 'PAY-other' }, { payment_intent: 'pi_other' }]) {
    assert.equal(validateStripePayment(saved, payment({ metadata }), { ...session, ...change }).status, 'mismatch');
  }
  for (const change of [{ amount: 1 }, { currency: 'eur' }, { metadata: { payment_reference: 'PAY-other' } }]) {
    assert.equal(validateStripePayment(saved, payment({ metadata, ...change }), session).status, 'mismatch');
  }
});

test('CompareMag uses public Make returns, while a different store keeps its own destination', () => {
  for (const origin of ['https://comparemag.com', 'https://www.comparemag.com', 'https://other.example']) {
    const { success_url, cancel_url } = hostedReturnUrls(origin);
    const expected = origin.endsWith('comparemag.com') ? 'hook.us2.make.com' : 'other.example';
    assert.equal(new URL(success_url).hostname, expected);
    assert.equal(new URL(cancel_url).hostname, expected);
    assert.ok(success_url.includes('{CHECKOUT_SESSION_ID}'));
  }
});

function effects(log: string[], options: { initialSuccess?: boolean; notificationSuccess?: boolean } = {}) {
  return {
    async markPaid(saved: StripeOrder) { log.push('paid'); return { ...saved, status: 'paid' }; },
    async sendInitialEmail() { log.push('initial-email'); return { success: options.initialSuccess !== false }; },
    async notifyPaid() { log.push('payment-email'); return { success: options.notificationSuccess !== false }; },
  };
}

test('a native Checkout Session confirms the order and separate paid email without a webhook secret', async () => {
  const original = process.env.STRIPE_WEBHOOK_SECRET;
  delete process.env.STRIPE_WEBHOOK_SECRET;
  try {
    const log: string[] = [];
    const session = { id: 'cs_native', payment_intent: 'pi_test',
      metadata: { order_id: order.id, product_slug: order.product_slug, checkout_flow: 'stripe' } } as unknown as Stripe.Checkout.Session;
    const result = await confirmStripePayment(
      { ...order, stripe_payment_intent_id: null, stripe_checkout_session_id: session.id },
      payment({ metadata: { product_slug: order.product_slug, checkout_flow: 'stripe' } }),
      session, effects(log),
    );
    assert.equal(result.status, 'paid');
    assert.deepEqual(log, ['paid', 'payment-email']);
  } finally {
    if (original === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
    else process.env.STRIPE_WEBHOOK_SECRET = original;
  }
});

test('unpaid or mismatched payments produce no database or email effects', async () => {
  const log: string[] = [];
  await confirmStripePayment(order, payment({ status: 'processing' }), undefined, effects(log));
  await confirmStripePayment(order, payment({ amount_received: 1 }), undefined, effects(log));
  assert.deepEqual(log, []);
});

test('the paid notification does not depend on the initial order email', async () => {
  const log: string[] = [];
  const result = await confirmStripePayment({ ...order, email_sent: false }, payment(), undefined, effects(log));
  assert.equal(result.status, 'paid');
  assert.equal(result.notificationSent, true);
  assert.deepEqual(log, ['paid', 'payment-email']);
});

test('history recovery persists paid orders without waiting for email delivery', async () => {
  const log: string[] = [];
  const result = await confirmStripePayment(order, payment(), undefined, effects(log), { notify: false });
  assert.equal(result.status, 'paid');
  assert.deepEqual(log, ['paid']);
});

test('email failure does not lose the paid status and is retried without a second paid transition', async () => {
  const log: string[] = [];
  const first = await confirmStripePayment(order, payment(), undefined, effects(log, { notificationSuccess: false }));
  assert.equal(first.status, 'paid');
  assert.equal(first.notificationSent, false);
  const retry = await confirmStripePayment(first.order, payment(), undefined, effects(log));
  assert.equal(retry.notificationSent, true);
  assert.deepEqual(log, ['paid', 'payment-email', 'payment-email']);
});

test('failed initial email cannot suppress the paid email', async () => {
  const log: string[] = [];
  const result = await confirmStripePayment({ ...order, email_sent: false }, payment(), undefined, effects(log, { initialSuccess: false }));
  assert.equal(result.status, 'paid');
  assert.equal(result.notificationSent, true);
  assert.deepEqual(log, ['paid', 'payment-email']);
});

test('a history failure does not advance past the payment that needs retry', async () => {
  const cursors: Array<string | null> = [];
  const visited: string[] = [];
  await assert.rejects(scanStripeHistory({ cursor: null, sweep_before: 100 }, {
    list: async () => ({ data: [payment({ id: 'pi_one' }), payment({ id: 'pi_two' })], has_more: true }),
    inspect: async p => { visited.push(p.id); if (p.id === 'pi_two') throw new Error('database unavailable'); },
    checkpoint: async p => { cursors.push(p.cursor); },
    shouldContinue: () => true, now: () => 200000,
  }));
  assert.deepEqual(visited, ['pi_one', 'pi_two']);
  assert.deepEqual(cursors, ['pi_one']);
});

test('a completed sweep starts a new sweep so an old delayed payment is reconsidered', async () => {
  const checkpoints: Array<{ cursor: string | null; sweep_before: number }> = [];
  const inspected: string[] = [];
  const operations = {
    list: async () => ({ data: [payment({ id: 'pi_delayed', status: 'processing' })], has_more: false }),
    inspect: async (p: Stripe.PaymentIntent) => { inspected.push(p.id); },
    checkpoint: async (p: { cursor: string | null; sweep_before: number }) => { checkpoints.push(p); },
    shouldContinue: () => true, now: () => 200000,
  };
  await scanStripeHistory({ cursor: null, sweep_before: 100 }, operations);
  assert.deepEqual(inspected, []);
  assert.deepEqual(checkpoints.at(-1), { cursor: null, sweep_before: 199 });
  await scanStripeHistory(checkpoints.at(-1)!, {
    ...operations, list: async () => ({ data: [payment({ id: 'pi_delayed' })], has_more: false }),
  });
  assert.deepEqual(inspected, ['pi_delayed']);
});

test('a time-budget stop leaves the cursor at the last fully checked payment', async () => {
  const cursors: Array<string | null> = [];
  let inspected = 0;
  await scanStripeHistory({ cursor: null, sweep_before: 100 }, {
    list: async () => ({ data: [payment({ id: 'pi_one' }), payment({ id: 'pi_two' })], has_more: false }),
    inspect: async () => { inspected++; },
    checkpoint: async p => { cursors.push(p.cursor); },
    shouldContinue: () => inspected === 0, now: () => 200000,
  });
  assert.deepEqual(cursors, ['pi_one']);
});

test('history recovery cannot postpone paid-order email retries indefinitely', () => {
  const now = 1700000000000;
  assert.equal(nextStripeCheckAt({ ...order, status: 'paid' }, 'paid', false, now), undefined);
  assert.equal(nextStripeCheckAt(order, 'paid', false, now), new Date(now).toISOString());
  assert.equal(nextStripeCheckAt({ ...order, status: 'paid' }, 'paid', true, now), new Date(now + 60000).toISOString());
});

test('a changed or unsaved delivery address cannot be used for payment', () => {
  const shipping = { fullName: 'Test Buyer', email: 'buyer@example.invalid', streetAddress: '123 Test St',
    city: 'Phoenix', state: 'Arizona', zipCode: '85001', countryCode: 'US', country: 'United States', addressLine2: '' };
  const saved = { ...order, customer_name: shipping.fullName, customer_email: shipping.email,
    shipping_address: shipping.streetAddress, shipping_city: shipping.city, shipping_state: shipping.state,
    shipping_zip: shipping.zipCode, shipping_country_code: 'US' };
  assert.equal(matchesSavedStripeAddress(saved, shipping), true);
  assert.equal(matchesSavedStripeAddress(saved, { ...shipping, streetAddress: '456 Changed St' }), false);
  assert.equal(matchesSavedStripeAddress({ ...saved, shipping_address: null }, shipping), false);
});

test('the reconciliation endpoint requires the secret and rejects spoofed scheduler headers', async () => {
  const original = process.env.CRON_SECRET;
  try {
    process.env.CRON_SECRET = 'test-only-reconciliation-secret';
    const response = await cronRequest(new NextRequest('http://localhost/api/cron/reconcile-stripe-payments', {
      headers: { 'x-vercel-cron': '1', authorization: 'Bearer incorrect' },
    }));
    assert.equal(response.status, 401);
    delete process.env.CRON_SECRET;
    assert.equal((await cronRequest(new NextRequest('http://localhost/api/cron/reconcile-stripe-payments'))).status, 503);
  } finally {
    if (original === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = original;
  }
});
