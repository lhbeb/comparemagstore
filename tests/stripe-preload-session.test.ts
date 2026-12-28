import assert from 'node:assert/strict';
import { test } from 'node:test';
import type Stripe from 'stripe';
import type { Product } from '../src/types/product';
import type { StripeOrder } from '../src/lib/stripe/paymentConfirmation';
import { ElementsSessionError, prepareElementsSession, preparePreloadedSession } from '../src/lib/stripe/elementsSession';

const checkoutId = '33333333-3333-4333-a333-333333333333';
const orderId = '44444444-4444-4444-a444-444444444444';
const shipping = { fullName: 'Test Buyer', email: 'buyer@example.invalid', streetAddress: '123 Test Street',
  addressLine2: '', city: 'Phoenix', state: 'Arizona', zipCode: '85001', countryCode: 'US', country: 'United States' };
const product = { id: 'product_test', slug: 'test-product', title: 'Test Product', price: 123.45,
  currency: 'USD', inStock: true, checkoutFlow: 'stripe' } as Product;
const baseOrder: StripeOrder = {
  id: orderId, product_slug: product.slug, product_price: 123.45, checkout_flow: 'stripe', status: 'pending_payment',
  customer_name: shipping.fullName, customer_email: shipping.email, shipping_address: shipping.streetAddress,
  shipping_city: shipping.city, shipping_state: shipping.state, shipping_zip: shipping.zipCode,
  shipping_country_code: 'US', full_order_data: { product: { currency: 'USD' }, shippingData: shipping },
};
const preloadMetadata = { checkout_id: checkoutId, product_slug: product.slug, checkout_flow: 'stripe', preloaded: 'true' };

function session(id: string, changes: Partial<Stripe.Checkout.Session> = {}) {
  return { id, client_secret: `${id}_secret`, ui_mode: 'elements', status: 'open', payment_status: 'unpaid',
    amount_total: 12345, currency: 'usd', payment_intent: null, client_reference_id: null,
    expires_at: Math.floor(Date.now() / 1000) + 3600, metadata: { ...preloadMetadata }, ...changes } as Stripe.Checkout.Session;
}

function fixture(sessions: Stripe.Checkout.Session[], order: StripeOrder = baseOrder, options: { linkedElsewhere?: boolean; rejectIntentData?: boolean } = {}) {
  const store = new Map(sessions.map(s => [s.id, s]));
  const calls: Array<{ method: string; id?: string; params?: any; key?: string }> = [];
  const stripe = {
    checkout: { sessions: {
      async create(params: any, requestOptions: Stripe.RequestOptions) {
        calls.push({ method: 'create', params, key: requestOptions.idempotencyKey });
        const created = session('cs_created', { metadata: params.metadata });
        store.set(created.id, created);
        return created;
      },
      async retrieve(id: string) { calls.push({ method: 'retrieve', id }); return store.get(id)!; },
      async update(id: string, params: any) {
        calls.push({ method: 'update', id, params });
        if (options.rejectIntentData && params.payment_intent_data) {
          throw Object.assign(new Error('Received unknown parameter: payment_intent_data'), { type: 'StripeInvalidRequestError', code: 'parameter_unknown', param: 'payment_intent_data' });
        }
        const current = store.get(id)!;
        const next = { ...current, metadata: params.metadata || current.metadata,
          collected_information: params.collected_information || current.collected_information } as Stripe.Checkout.Session;
        store.set(id, next);
        return next;
      },
    } },
    paymentIntents: { async retrieve() { return { status: 'requires_payment_method' }; } },
  } as unknown as Stripe;
  const effects = {
    async getProduct() { return product; },
    async getOrder() { return order; },
    async reserveAttempt(): Promise<StripeOrder | null> { throw new Error('a preloaded form must not create a second session'); },
    async linkOrder(id: string, linked: Stripe.Checkout.Session, previous: string | null) {
      calls.push({ method: 'link', id, params: { sessionId: linked.id, previous } });
      return true;
    },
    async sessionLinkedElsewhere() { return Boolean(options.linkedElsewhere); },
  };
  return { stripe, effects, calls, store };
}

const bind = (sessionId: string, clientSecret = `${sessionId}_secret`) =>
  ({ productSlug: product.slug, checkoutId, orderId, sessionId, clientSecret, shippingData: shipping });

test('page load creates an order-less payment session that cannot carry an order yet', async () => {
  const { stripe, calls } = fixture([]);
  const result = await preparePreloadedSession(stripe, { productSlug: product.slug, checkoutId }, 'https://shop.test', async () => product);
  const create = calls.find(c => c.method === 'create')!;
  assert.equal(create.key, `comparemag:elements:preload:${checkoutId}`);
  assert.equal(create.params.metadata.order_id, undefined);
  assert.equal(create.params.client_reference_id, undefined);
  assert.equal(create.params.metadata.preloaded, 'true');
  assert.deepEqual(create.params.shipping_address_collection, { allowed_countries: ['US'] });
  assert.equal(create.params.permissions.update_shipping_details, 'server_only');
  assert.equal(create.params.line_items[0].price_data.unit_amount, 12345);
  assert.equal(result.clientSecret, 'cs_created_secret');
  assert.equal(result.checkoutId, checkoutId);
});

test('page load refuses products that are sold out or not on the embedded Stripe flow', async () => {
  const { stripe } = fixture([]);
  await assert.rejects(preparePreloadedSession(stripe, { productSlug: product.slug, checkoutId }, 'https://shop.test',
    async () => ({ ...product, inStock: false })), ElementsSessionError);
  await assert.rejects(preparePreloadedSession(stripe, { productSlug: product.slug, checkoutId }, 'https://shop.test',
    async () => ({ ...product, checkoutFlow: 'stripe-hosted' } as Product)), ElementsSessionError);
});

test('saving the address claims the preloaded form for the order without creating another session', async () => {
  const { stripe, effects, calls, store } = fixture([session('cs_pre')]);
  const result = await prepareElementsSession(stripe, bind('cs_pre'), 'https://shop.test', effects);
  assert.equal(result.sessionId, 'cs_pre');
  assert.equal(result.clientSecret, 'cs_pre_secret');
  assert.equal(calls.filter(c => c.method === 'create').length, 0);
  const claim = calls.find(c => c.method === 'update' && c.params.metadata)!;
  assert.equal(claim.params.metadata.order_id, orderId);
  assert.equal(claim.params.payment_intent_data.metadata.order_id, orderId);
  assert.deepEqual(calls.find(c => c.method === 'link')!.params, { sessionId: 'cs_pre', previous: null });
  assert.equal(store.get('cs_pre')!.collected_information?.shipping_details?.address?.postal_code, '85001');
});

test('a preloaded form cannot be claimed without its client secret or by a second order', async () => {
  const wrong = fixture([session('cs_pre')]);
  await assert.rejects(prepareElementsSession(wrong.stripe, bind('cs_pre', 'cs_other_secret'), 'https://shop.test', wrong.effects),
    (error: ElementsSessionError) => error.status === 403);
  assert.equal(wrong.calls.filter(c => c.method === 'update').length, 0);

  const taken = fixture([session('cs_pre')], baseOrder, { linkedElsewhere: true });
  await assert.rejects(prepareElementsSession(taken.stripe, bind('cs_pre'), 'https://shop.test', taken.effects),
    (error: ElementsSessionError) => error.status === 409);
  assert.equal(taken.calls.filter(c => c.method === 'update').length, 0);
});

test('a preloaded form with a stale price or an expired session is not claimed', async () => {
  const stale = fixture([session('cs_pre', { amount_total: 9999 })]);
  await assert.rejects(prepareElementsSession(stale.stripe, bind('cs_pre'), 'https://shop.test', stale.effects), /price changed/);
  assert.equal(stale.calls.filter(c => c.method === 'update').length, 0);

  const expired = fixture([session('cs_pre', { status: 'expired' })]);
  await assert.rejects(prepareElementsSession(expired.stripe, bind('cs_pre'), 'https://shop.test', expired.effects),
    (error: ElementsSessionError) => error.code === 'session_expired');
});

test('after a reload, an order that already has an open session keeps it instead of the new preloaded form', async () => {
  const linked = session('cs_linked', { metadata: { checkout_id: checkoutId, product_slug: product.slug, checkout_flow: 'stripe', order_id: orderId } });
  const { stripe, effects, calls } = fixture([linked, session('cs_pre')], { ...baseOrder, stripe_checkout_session_id: 'cs_linked' });
  const result = await prepareElementsSession(stripe, bind('cs_pre'), 'https://shop.test', effects);
  assert.equal(result.sessionId, 'cs_linked');
  assert.equal(calls.filter(c => c.method === 'update' && c.id === 'cs_pre').length, 0);
});

test('after a reload, an expired order session is replaced by the preloaded form', async () => {
  const linked = session('cs_linked', { status: 'expired', metadata: { checkout_id: checkoutId, product_slug: product.slug, checkout_flow: 'stripe', order_id: orderId } });
  const { stripe, effects, calls } = fixture([linked, session('cs_pre')], { ...baseOrder, stripe_checkout_session_id: 'cs_linked' });
  const result = await prepareElementsSession(stripe, bind('cs_pre'), 'https://shop.test', effects);
  assert.equal(result.sessionId, 'cs_pre');
  assert.deepEqual(calls.find(c => c.method === 'link')!.params, { sessionId: 'cs_pre', previous: 'cs_linked' });
});

test('if Stripe rejects payment_intent_data on update, the session reference alone is linked', async () => {
  const { stripe, effects, store } = fixture([session('cs_pre')], baseOrder, { rejectIntentData: true });
  const result = await prepareElementsSession(stripe, bind('cs_pre'), 'https://shop.test', effects);
  assert.equal(result.sessionId, 'cs_pre');
  assert.equal(store.get('cs_pre')!.metadata?.order_id, orderId);
});
