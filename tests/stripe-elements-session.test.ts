import assert from 'node:assert/strict';
import { test } from 'node:test';
import type Stripe from 'stripe';
import type { Product } from '../src/types/product';
import type { StripeOrder } from '../src/lib/stripe/paymentConfirmation';
import { ElementsSessionError, prepareElementsSession } from '../src/lib/stripe/elementsSession';
import { POST as createCheckout } from '../src/app/api/create-stripe-checkout/route';
import { NextRequest } from 'next/server';

const checkoutId = '11111111-1111-4111-a111-111111111111';
const orderId = '22222222-2222-4222-a222-222222222222';
const shipping = { fullName: 'Test Buyer', email: 'buyer@example.invalid', streetAddress: '123 Test Street',
  addressLine2: '', city: 'Phoenix', state: 'Arizona', zipCode: '85001', countryCode: 'US', country: 'United States' };
const product = { id: 'product_test', slug: 'test-product', title: 'Test Product', price: 123.45,
  currency: 'USD', inStock: true, checkoutFlow: 'stripe' } as Product;
const order: StripeOrder = {
  id: orderId, product_slug: product.slug, product_price: 123.45, checkout_flow: 'stripe', status: 'pending_payment',
  customer_name: shipping.fullName, customer_email: shipping.email, shipping_address: shipping.streetAddress,
  shipping_city: shipping.city, shipping_state: shipping.state, shipping_zip: shipping.zipCode,
  shipping_country_code: 'US', full_order_data: { product: { currency: 'USD' }, shippingData: shipping },
};
const input = { productSlug: product.slug, checkoutId };
const boundInput = { ...input, sessionId: 'cs_test', clientSecret: 'cs_test_secret_fixture', orderId, shippingData: shipping };

test('the checkout endpoint rejects the old embedded contract instead of returning an incompatible secret', async () => {
  const response = await createCheckout(new NextRequest('http://localhost/api/create-stripe-checkout', {
    method: 'POST', body: JSON.stringify({ orderId, product, shippingData: shipping }),
  }));
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /reload checkout/);
});

function fixture(changes: Partial<Stripe.Checkout.Session> = {}, saved: StripeOrder | null = order) {
  const calls: Array<{ method: string; params?: any; key?: string; orderId?: string }> = [];
  let session = { id: 'cs_test', client_secret: 'cs_test_secret_fixture', ui_mode: 'elements', status: 'open',
    payment_status: 'unpaid', amount_total: 12345, currency: 'usd', payment_intent: null,
    expires_at: Math.floor(Date.now() / 1000) + 1860,
    metadata: { checkout_id: checkoutId, product_slug: product.slug, checkout_flow: 'stripe' }, ...changes } as Stripe.Checkout.Session;
  const stripe = {
    checkout: { sessions: {
      async create(params: any, options: Stripe.RequestOptions) { calls.push({ method: 'create', params, key: options.idempotencyKey }); return session; },
      async retrieve() { calls.push({ method: 'retrieve' }); return session; },
      async update(id: string, params: any) {
        calls.push({ method: 'update', params });
        session = { ...session, metadata: { ...session.metadata, ...params.metadata } };
        return session;
      },
    } },
    paymentIntents: { async retrieve() { calls.push({ method: 'intent' }); return { status: 'processing' }; } },
  } as unknown as Stripe;
  const effects = {
    async getProduct() { return product; },
    async getOrder() { calls.push({ method: 'order' }); return saved; },
    async linkOrder(id: string, linked: Stripe.Checkout.Session) {
      calls.push({ method: 'link', orderId: id, params: { id: linked.id, expiresAt: linked.expires_at } });
      return true;
    },
  };
  return { stripe, effects, calls, session };
}

test('native Payment Element sessions expire in one hour without an external job', async () => {
  const { stripe, effects, calls } = fixture();
  const before = Math.floor(Date.now() / 1000);
  const result = await prepareElementsSession(stripe, input, 'https://www.comparemag.com', effects);
  assert.equal(result.sessionId, 'cs_test');
  const created = calls[0];
  assert.equal(created.method, 'create');
  assert.equal(created.params.ui_mode, 'elements');
  assert.equal(created.params.mode, 'payment');
  assert.ok(created.params.expires_at >= before + 3600 && created.params.expires_at <= Math.floor(Date.now() / 1000) + 3600);
  assert.equal(created.params.line_items[0].price_data.unit_amount, 12345);
  assert.equal(created.params.line_items[0].price_data.currency, 'usd');
  assert.equal(created.params.permissions.update_shipping_details, 'server_only');
  assert.deepEqual(created.params.shipping_address_collection.allowed_countries, ['US']);
  assert.equal(created.params.return_url, 'https://www.comparemag.com/thankyou?session_id={CHECKOUT_SESSION_ID}&payment_method=stripe');
  assert.equal(created.key, `comparemag:elements:${checkoutId}`);
  assert.deepEqual(calls.map(call => call.method), ['create']);
});

test('resuming a session does not create a replacement or extend the expiry', async () => {
  const { stripe, effects, calls, session } = fixture();
  const result = await prepareElementsSession(stripe, { ...input, sessionId: session.id, clientSecret: session.client_secret! }, 'https://www.comparemag.com', effects);
  assert.equal(result.expiresAt, session.expires_at);
  assert.deepEqual(calls.map(call => call.method), ['retrieve']);
});

test('expired sessions stay expired and cannot be revived by an address save', async () => {
  for (const changes of [{ status: 'expired' as const }, { expires_at: Math.floor(Date.now() / 1000) - 1 }]) {
    const { stripe, effects, calls } = fixture(changes);
    await assert.rejects(() => prepareElementsSession(stripe, boundInput, 'https://www.comparemag.com', effects),
      (error: unknown) => error instanceof ElementsSessionError && error.status === 409 && error.code === 'session_expired');
    assert.deepEqual(calls.map(call => call.method), ['retrieve']);
  }
});

test('a session cannot be taken over with its public ID alone or a mismatched token', async () => {
  for (const changes of [
    { clientSecret: 'wrong-secret' },
    { checkoutId: '33333333-3333-4333-a333-333333333333' },
  ]) {
    const { stripe, effects, calls } = fixture();
    await assert.rejects(() => prepareElementsSession(stripe, { ...input, sessionId: 'cs_test', clientSecret: 'cs_test_secret_fixture', ...changes }, 'https://www.comparemag.com', effects),
      (error: unknown) => error instanceof ElementsSessionError && error.status === 403);
    assert.deepEqual(calls.map(call => call.method), ['retrieve']);
  }
  const { stripe, effects, calls } = fixture();
  await assert.rejects(() => prepareElementsSession(stripe, { ...input, sessionId: 'cs_test' }, 'https://www.comparemag.com', effects),
    (error: unknown) => error instanceof ElementsSessionError && error.status === 400);
  assert.deepEqual(calls.map(call => call.method), []);
});

test('saving delivery details links the DB order before updating Stripe, preserving the original expiry', async () => {
  const { stripe, effects, calls, session } = fixture();
  const result = await prepareElementsSession(stripe, boundInput, 'https://www.comparemag.com', effects);
  assert.deepEqual(calls.map(call => call.method), ['retrieve', 'order', 'link', 'update']);
  assert.equal(calls[2].orderId, orderId);
  assert.equal(calls[2].params.expiresAt, session.expires_at);
  assert.equal(calls[3].params.metadata, undefined);
  assert.deepEqual(calls[3].params.collected_information.shipping_details, {
    name: shipping.fullName,
    address: { line1: shipping.streetAddress, line2: '', city: shipping.city, state: 'AZ',
      postal_code: shipping.zipCode, country: 'US' },
  });
  assert.equal(result.expiresAt, session.expires_at);
});

test('on-demand creation with orderId and shippingData creates session and links order atomically without prior sessionId', async () => {
  const { stripe, effects, calls, session } = fixture();
  const onDemandInput = { ...input, orderId, shippingData: shipping };
  const result = await prepareElementsSession(stripe, onDemandInput, 'https://www.comparemag.com', effects);
  assert.deepEqual(calls.map(call => call.method), ['order', 'create', 'link', 'update']);
  assert.equal(calls[1].method, 'create');
  assert.equal(calls[2].orderId, orderId);
  assert.equal(calls[3].params.metadata, undefined);
  assert.equal(result.sessionId, session.id);
});

test('unsaved or changed addresses, paid orders, BMC orders and changed prices cannot enable payment', async () => {
  const cases = [
    { saved: null, body: boundInput },
    { saved: { ...order, status: 'paid' }, body: boundInput },
    { saved: { ...order, checkout_flow: 'buymeacoffee' }, body: boundInput },
    { saved: { ...order, product_price: 12 }, body: boundInput },
    { saved: order, body: { ...boundInput, shippingData: { ...shipping, streetAddress: 'Another Address' } } },
    { saved: order, body: { ...boundInput, shippingData: { ...shipping, countryCode: 'CA' } } },
  ];
  for (const { saved, body } of cases) {
    const { stripe, effects, calls } = fixture({}, saved);
    await assert.rejects(() => prepareElementsSession(stripe, body, 'https://www.comparemag.com', effects), ElementsSessionError);
    assert.equal(calls.some(call => call.method === 'link' || call.method === 'update'), false);
  }
});

test('Stripe is not updated if persisting the saved order link fails', async () => {
  const { stripe, effects, calls } = fixture();
  effects.linkOrder = async () => false;
  await assert.rejects(() => prepareElementsSession(stripe, boundInput, 'https://www.comparemag.com', effects),
    (error: unknown) => error instanceof ElementsSessionError && error.status === 503);
  assert.equal(calls.some(call => call.method === 'update'), false);
});

test('processing payments and completed sessions cannot be reassigned or restarted', async () => {
  for (const changes of [{ payment_intent: 'pi_test' }, { status: 'complete' as const }, { payment_status: 'paid' as const }]) {
    const { stripe, effects, calls } = fixture(changes);
    await assert.rejects(() => prepareElementsSession(stripe, boundInput, 'https://www.comparemag.com', effects), ElementsSessionError);
    assert.equal(calls.some(call => call.method === 'link' || call.method === 'update' || call.method === 'create'), false);
  }
});

test('retrying an initial request keeps both the Stripe idempotency key and expiry stable', async t => {
  const { stripe, effects, calls } = fixture();
  const now = Date.now();
  const stableInput = { ...input, expiresAt: Math.floor(now / 1000) + 1860 };
  await prepareElementsSession(stripe, stableInput, 'https://www.comparemag.com', effects);
  t.mock.method(Date, 'now', () => now + 10000);
  await prepareElementsSession(stripe, stableInput, 'https://www.comparemag.com', effects);
  assert.equal(calls[0].key, calls[1].key);
  assert.deepEqual(calls[0].params, calls[1].params);
});

test('an initial request with too little remaining lifetime restarts before calling Stripe', async () => {
  const { stripe, effects, calls } = fixture();
  await assert.rejects(() => prepareElementsSession(stripe, {
    ...input, expiresAt: Math.floor(Date.now() / 1000) + 1700,
  }, 'https://www.comparemag.com', effects),
  (error: unknown) => error instanceof ElementsSessionError && error.code === 'session_expired');
  assert.equal(calls.length, 0);
});

test('recovers transparently when Stripe throws a live idempotency_error collision', async () => {
  const { stripe, effects, calls, session } = fixture();
  let firstCall = true;
  (stripe.checkout.sessions as any).create = async (params: any, options: Stripe.RequestOptions) => {
    calls.push({ method: 'create', params, key: options.idempotencyKey });
    if (firstCall) {
      firstCall = false;
      const stripeErr: any = new Error('Keys for idempotent requests can only be used with the same parameters they were first used with.');
      stripeErr.type = 'StripeAPIError';
      stripeErr.rawType = 'idempotency_error';
      stripeErr.raw = { type: 'idempotency_error' };
      throw stripeErr;
    }
    return session;
  };

  const result = await prepareElementsSession(stripe, input, 'https://www.comparemag.com', effects);
  assert.equal(result.sessionId, 'cs_test');
  assert.equal(calls.filter(c => c.method === 'create').length, 2);
  assert.equal(calls[0].key, 'comparemag:elements:' + checkoutId);
  assert.match(calls[1].key!, /^comparemag:elements:.*:r\d+$/);
});
