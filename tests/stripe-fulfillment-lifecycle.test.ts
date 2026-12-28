import assert from 'node:assert/strict';
import { test } from 'node:test';
import type Stripe from 'stripe';
import { confirmStripePayment, persistVerifiedStripePayment, recordStripeUnpaidEvent, validateStripePayment, type StripeOrder } from '../src/lib/stripe/paymentConfirmation';
import { claimStripeWebhookEvent, finishStripeWebhookEvent } from '../src/lib/stripe/webhookEvents';
import { confirmStripeWebhookPayment } from '../src/lib/stripe/webhookConfirmation';

const order: StripeOrder = {
  id: '11111111-1111-4111-a111-111111111111', product_slug: 'fixture', product_price: 20,
  status: 'pending_payment', checkout_flow: 'stripe', stripe_checkout_session_id: 'cs_current',
  stripe_payment_intent_id: 'pi_current', stripe_payment_status: null, paid_at: null,
  full_order_data: { product: { currency: 'USD' } }, email_sent: false,
};
const payment = {
  id: 'pi_current', status: 'succeeded', amount: 2000, amount_received: 2000, currency: 'usd',
  metadata: { order_id: order.id, product_slug: order.product_slug, checkout_flow: 'stripe' },
} as Stripe.PaymentIntent;

// Executes the query predicates against a mutable row, including a concurrent
// change before an update, to exercise the actual compare-and-set operations.
function databaseFixture(initial = order, beforeWrite?: () => Partial<StripeOrder>) {
  let row = { ...initial };
  let writes = 0;
  const database = {
    from() {
      let updates: Partial<StripeOrder> | undefined;
      const predicates: Array<(row: StripeOrder) => boolean> = [];
      const query = {
        update(value: Partial<StripeOrder>) { updates = value; return query; },
        select() { return query; },
        eq(field: string, value: unknown) { predicates.push(r => r[field] === value); return query; },
        is(field: string, value: null) { predicates.push(r => r[field] == value); return query; },
        in(field: string, values: unknown[]) { predicates.push(r => values.includes(r[field])); return query; },
        or(expression: string) {
          assert.equal(expression, 'stripe_payment_status.is.null,stripe_payment_status.not.in.(succeeded,refunded,partially_refunded,disputed,dispute_lost,dispute_won)');
          predicates.push(r => !['succeeded', 'refunded', 'partially_refunded', 'disputed', 'dispute_lost', 'dispute_won'].includes(r.stripe_payment_status));
          return query;
        },
        async maybeSingle() {
          if (updates && beforeWrite) { row = { ...row, ...beforeWrite() }; beforeWrite = undefined; }
          if (!predicates.every(p => p(row))) return { data: null, error: null };
          if (updates) { writes++; row = { ...row, ...updates }; }
          return { data: { ...row }, error: null };
        },
      };
      return query;
    },
  } as unknown as Parameters<typeof persistVerifiedStripePayment>[3];
  return { database, get row() { return row; }, get writes() { return writes; } };
}

test('old failure and expiry events cannot overwrite the current checkout attempt', async () => {
  const fixture = databaseFixture();
  assert.equal(await recordStripeUnpaidEvent(order.id, 'expired', { sessionId: 'cs_old' }, fixture.database), false);
  assert.equal(await recordStripeUnpaidEvent(order.id, 'payment_failed', { paymentIntentId: 'pi_old' }, fixture.database), false);
  assert.equal(fixture.row.status, 'pending_payment');
  assert.equal(fixture.writes, 0);
  assert.equal(await recordStripeUnpaidEvent(order.id, 'payment_failed', { sessionId: 'cs_current' }, fixture.database), true);
  assert.equal(fixture.row.status, 'payment_failed');
});

test('late failure and expiry events preserve paid and fulfilled orders', async () => {
  for (const status of ['paid', 'shipped', 'delivered', 'fulfilled', 'completed', 'refunded']) {
    const fixture = databaseFixture({ ...order, status, paid_at: '2026-10-24T10:00:00Z' });
    assert.equal(await recordStripeUnpaidEvent(order.id, 'expired', { sessionId: 'cs_current' }, fixture.database), false);
    assert.equal(await recordStripeUnpaidEvent(order.id, 'payment_failed', { paymentIntentId: 'pi_current' }, fixture.database), false);
    assert.equal(fixture.row.status, status);
  }
});

test('a concurrent payment confirmation prevents an expiry downgrade atomically', async () => {
  const fixture = databaseFixture(order, () => ({ status: 'paid', paid_at: '2026-10-24T10:00:00Z' }));
  assert.equal(await recordStripeUnpaidEvent(order.id, 'expired', { sessionId: 'cs_current' }, fixture.database), false);
  assert.equal(fixture.row.status, 'paid');
});

test('concurrent fulfillment and refunds are preserved when confirmation rereads the order', async () => {
  const fixture = databaseFixture(order, () => ({ status: 'shipped', stripe_payment_status: 'refunded', paid_at: '2026-10-24T10:00:00Z' }));
  const saved = await persistVerifiedStripePayment(order, payment, undefined, fixture.database);
  assert.equal(saved.status, 'shipped');
  assert.equal(saved.stripe_payment_status, 'refunded');
  assert.equal(saved.paid_at, '2026-10-24T10:00:00Z');
});

test('a concurrent different successful payment cannot replace the first payment', async () => {
  const fixture = databaseFixture(order, () => ({ status: 'paid', stripe_payment_intent_id: 'pi_first', paid_at: '2026-10-24T10:00:00Z' }));
  await assert.rejects(persistVerifiedStripePayment(order, payment, undefined, fixture.database), /different payment/);
  assert.equal(fixture.row.stripe_payment_intent_id, 'pi_first');
  for (const status of ['shipped', 'delivered', 'fulfilled', 'refunded']) {
    assert.equal(validateStripePayment({ ...order, status, stripe_payment_intent_id: 'pi_first' }, payment).status, 'mismatch');
  }
});

test('successful payment notification is attempted immediately even without the original email', async () => {
  const calls: string[] = [];
  const result = await confirmStripePayment(order, payment, undefined, {
    markPaid: async value => ({ ...value, status: 'paid' }),
    sendInitialEmail: async () => { throw new Error('Initial email must not gate success'); },
    notifyPaid: async () => { calls.push('payment-confirmed'); return { success: true }; },
  });
  assert.equal(result.notificationSent, true);
  assert.deepEqual(calls, ['payment-confirmed']);
});

function ledgerFixture(claim: unknown, status = 'processed', error: unknown = null) {
  const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: { status }, error }) };
  return { rpc: async () => ({ data: claim, error }), from: () => query } as unknown as Parameters<typeof claimStripeWebhookEvent>[2];
}

test('only durably processed webhook duplicates are acknowledged', async () => {
  assert.equal(await claimStripeWebhookEvent('evt_fixture', 'payment_intent.succeeded', ledgerFixture(true)), true);
  assert.equal(await claimStripeWebhookEvent('evt_fixture', 'payment_intent.succeeded', ledgerFixture(false)), false);
  await assert.rejects(claimStripeWebhookEvent('evt_fixture', 'payment_intent.succeeded', ledgerFixture(false, 'processing')), /retry delivery/);
  await assert.rejects(claimStripeWebhookEvent('evt_fixture', 'payment_intent.succeeded', ledgerFixture(false, 'failed')), /retry delivery/);
});

test('ledger failures propagate so Stripe retries instead of losing deliveries', async () => {
  const unavailable = ledgerFixture(null, 'processed', { message: 'database unavailable' });
  await assert.rejects(claimStripeWebhookEvent('evt_fixture', 'payment_intent.succeeded', unavailable), /Could not claim/);
  await assert.rejects(finishStripeWebhookEvent('evt_fixture', 'processed', undefined, unavailable), /Could not finish/);
});

test('failed payment notification leaves webhook delivery retryable after payment is saved', async () => {
  const stripe = { paymentIntents: { retrieve: async () => payment } } as unknown as Stripe;
  await assert.rejects(confirmStripeWebhookPayment(stripe, payment.id, undefined, {
    getOrder: async () => order,
    findOrder: async () => null,
    confirm: async () => ({ status: 'paid' as const, order: { ...order, status: 'paid' }, notificationSent: false }),
  }), /notification needs retry/);
});

test('missing referenced orders are retried instead of acknowledging a lost payment', async () => {
  const stripe = { paymentIntents: { retrieve: async () => payment } } as unknown as Stripe;
  await assert.rejects(confirmStripeWebhookPayment(stripe, payment.id, undefined, {
    getOrder: async () => null,
    findOrder: async () => null,
    confirm: async () => { throw new Error('No order to confirm'); },
  }), /not yet available/);
});
