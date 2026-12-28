import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NextRequest } from 'next/server';
import type Stripe from 'stripe';
import { fetchStripeCheckerSnapshot, handleStripeChecker, parseStripeCheckerQuery } from '../src/lib/stripe/adminChecker';
import { formatStripeMoney } from '../src/lib/stripe/checker-format';

const config = { secret_key: 'sk_test_checker_fixture_not_a_real_key', mode: 'test' };
const account = {
  id: 'acct_fixture', business_profile: { name: 'Fixture account' }, country: 'US',
  charges_enabled: true, payouts_enabled: false,
} as Stripe.Account;
const transaction = {
  id: 'txn_fixture', object: 'balance_transaction', amount: 10000, fee: 320, net: 9680,
  currency: 'usd', created: 1792627200, available_on: 1792800000, type: 'charge',
  status: 'pending', reporting_category: 'charge', description: 'Test payment',
  source: 'ch_fixture', exchange_rate: null,
} as Stripe.BalanceTransaction;
const payout = {
  id: 'po_fixture', object: 'payout', amount: 5000, currency: 'usd', created: 1792627200,
  arrival_date: 1792800000, status: 'failed', method: 'standard', type: 'bank',
  description: 'Failed payout', failure_code: 'account_closed', failure_message: 'Account closed',
} as unknown as Stripe.Payout;
const paymentIntent = {
  id: 'pi_fixture', object: 'payment_intent', amount: 12000, amount_received: 0,
  currency: 'usd', created: 1792627200, status: 'requires_payment_method',
  description: 'Unpaid checkout', last_payment_error: {
    message: 'The payment failed.', code: 'payment_intent_payment_attempt_failed',
    decline_code: 'affirm_checkout_canceled', payment_method: { type: 'affirm' },
  },
} as Stripe.PaymentIntent;
const checkoutSession = {
  id: 'cs_fixture', created: 1792627200, status: 'open', payment_status: 'unpaid',
  currency: 'usd', amount_total: 12000, metadata: { order_id: 'order_fixture' },
  payment_intent: null, collected_information: { shipping_details: { name: 'Private name' } },
  client_secret: 'cs_fixture_secret_PRIVATE', customer_details: { email: 'private@example.invalid' },
} as unknown as Stripe.Checkout.Session;

function reader(options: { accountError?: boolean; more?: boolean; sessionError?: boolean; expectedCreated?: Stripe.RangeQueryParam } = {}) {
  const calls: string[] = [];
  return {
    calls,
    balance: { async retrieve() {
      calls.push('balance.retrieve');
      return {
        object: 'balance', livemode: true,
        available: [{ currency: 'usd', amount: 12345 }, { currency: 'eur', amount: -100 }],
        pending: [{ currency: 'usd', amount: 2000 }, { currency: 'jpy', amount: 250 }],
        connect_reserved: [{ currency: 'eur', amount: 900 }],
      } as Stripe.Balance;
    } },
    accounts: { async retrieve() {
      calls.push('accounts.retrieve');
      if (options.accountError) throw new Error('Restricted account read');
      return account;
    } },
    balanceTransactions: { async list(params: Stripe.BalanceTransactionListParams) {
      calls.push('balanceTransactions.list');
      assert.equal(params.limit, 25);
      return { data: [transaction], has_more: options.more || false } as Stripe.ApiList<Stripe.BalanceTransaction>;
    } },
    payouts: { async list(params: Stripe.PayoutListParams) {
      calls.push('payouts.list');
      assert.equal(params.limit, 25);
      return { data: [payout], has_more: options.more || false } as Stripe.ApiList<Stripe.Payout>;
    } },
    paymentIntents: { async list(params: Stripe.PaymentIntentListParams) {
      calls.push('paymentIntents.list');
      assert.equal(params.limit, 25);
      return { data: [paymentIntent], has_more: options.more || false } as Stripe.ApiList<Stripe.PaymentIntent>;
    } },
    checkout: { sessions: { async list(params: Stripe.Checkout.SessionListParams) {
      calls.push('checkout.sessions.list');
      assert.equal(params.limit, 25);
      assert.deepEqual(params.created, options.expectedCreated);
      if (options.sessionError) throw Object.assign(new Error('Do not expose provider detail'), { type: 'StripePermissionError' });
      return { data: [checkoutSession], has_more: options.more || false } as Stripe.ApiList<Stripe.Checkout.Session>;
    } } },
  };
}

test('balance currencies stay separate, negative balances and reserves are preserved', async () => {
  const api = reader({ more: true });
  const result = await fetchStripeCheckerSnapshot(config, parseStripeCheckerQuery(new URLSearchParams()), api);
  assert.deepEqual(result.balances, [
    { currency: 'eur', available: -100, pending: 0, reserved: 900 },
    { currency: 'jpy', available: 0, pending: 250, reserved: 0 },
    { currency: 'usd', available: 12345, pending: 2000, reserved: 0 },
  ]);
  assert.equal(result.mode, 'live');
  assert.match(result.warnings[0], /labeled test.*live data/);
  assert.equal(result.transactions.nextCursor, transaction.id);
  assert.equal(result.transactions.data[0].net, 9680);
  assert.equal(result.payouts.data[0].status, 'failed');
  assert.equal(result.payouts.data[0].failureCode, 'account_closed');
  assert.equal(result.paymentAttempts.data[0].status, 'requires_payment_method');
  assert.equal(result.paymentAttempts.data[0].lastPaymentError, 'The payment failed.');
  assert.equal(result.paymentAttempts.data[0].declineCode, 'affirm_checkout_canceled');
  assert.equal(result.paymentAttempts.data[0].paymentMethodType, 'affirm');
  assert.equal(result.checkoutSessions.data[0].paymentStatus, 'unpaid');
  assert.equal(result.checkoutSessions.data[0].hasShipping, true);
  assert.equal(result.checkoutSessions.nextCursor, checkoutSession.id);
  assert.equal(result.account?.id, 'acct_fixture');
  assert.equal(JSON.stringify(result).includes(config.secret_key), false);
  assert.deepEqual(api.calls.sort(), ['accounts.retrieve', 'balance.retrieve', 'balanceTransactions.list', 'checkout.sessions.list', 'paymentIntents.list', 'payouts.list']);
  for (const secret of ['cs_fixture_secret_PRIVATE', 'Private name', 'private@example.invalid']) assert.equal(JSON.stringify(result).includes(secret), false);
});

test('Checkout Sessions use the same UTC date range and currency filter', async () => {
  const query = parseStripeCheckerQuery(new URLSearchParams('from=2026-10-20&to=2026-10-21&currency=EUR'));
  const result = await fetchStripeCheckerSnapshot(config, query, reader({ expectedCreated: query.params.created as Stripe.RangeQueryParam }));
  assert.equal(result.checkoutSessions.data.length, 0);
});

test('missing Checkout Sessions permission leaves balances available with a safe warning', async () => {
  const result = await fetchStripeCheckerSnapshot(config, parseStripeCheckerQuery(new URLSearchParams()), reader({ sessionError: true }));
  assert.ok(result.balances.length);
  assert.equal(result.checkoutSessions.data.length, 0);
  assert.ok(result.warnings.some(warning => warning.includes('read access to Checkout Sessions')));
  assert.equal(JSON.stringify(result).includes('Do not expose provider detail'), false);
});

test('restricted account metadata does not hide accessible balance data', async () => {
  const result = await fetchStripeCheckerSnapshot(config, parseStripeCheckerQuery(new URLSearchParams()), reader({ accountError: true }));
  assert.equal(result.account, null);
  assert.equal(result.transactions.hasMore, false);
  assert.equal(result.transactions.nextCursor, null);
  assert.match(result.warnings.at(-1)!, /Account details are unavailable/);
});

test('currency units include zero-decimal, three-decimal, and Stripe special cases', () => {
  assert.equal(formatStripeMoney(12345, 'usd'), '$123.45');
  assert.equal(formatStripeMoney(-12345, 'eur'), '-€123.45');
  assert.equal(formatStripeMoney(250, 'jpy'), '¥250');
  assert.match(formatStripeMoney(12345, 'kwd'), /12\.345/);
  assert.match(formatStripeMoney(500, 'isk'), /5\.00/);
  assert.match(formatStripeMoney(500, 'ugx'), /5\.00/);
});

test('date filtering includes the whole end date in UTC and accepts combined filters', () => {
  const { params } = parseStripeCheckerQuery(new URLSearchParams('from=2026-10-20&to=2026-10-21&type=refund&currency=EUR'));
  assert.deepEqual(params, {
    limit: 25, type: 'refund', currency: 'eur',
    created: { gte: Date.parse('2026-10-20T00:00:00Z') / 1000, lt: Date.parse('2026-10-22T00:00:00Z') / 1000 },
  });
});

test('invalid filters and unscoped pagination are rejected', () => {
  for (const query of [
    'from=2026-02-30', 'from=not-a-date', 'from=2026-10-22&to=2026-10-21',
    'type=not-a-type', 'currency=USDD', 'starting_after=txn_fixture',
    'starting_after=invalid&scope=aaaaaaaaaaaaaaaaaaaaaaaa',
  ]) assert.throws(() => parseStripeCheckerQuery(new URLSearchParams(query)), query);
});

test('rotating the saved keys cannot reuse another account cursor', async () => {
  const api = reader();
  const query = parseStripeCheckerQuery(new URLSearchParams('starting_after=txn_fixture&scope=aaaaaaaaaaaaaaaaaaaaaaaa'));
  await assert.rejects(fetchStripeCheckerSnapshot(config, query, api), /saved Stripe keys changed/);
  assert.deepEqual(api.calls, []);
});

test('unauthenticated and non-super-admin requests never load the saved keys', async () => {
  for (const access of ['unauthorized', 'forbidden'] as const) {
    const response = await handleStripeChecker(new NextRequest('http://localhost/api/admin/stripe-checker'), {
      authorize: async () => access,
      loadConfig: async () => { throw new Error('Must not load keys'); },
      fetchSnapshot: async () => { throw new Error('Must not call Stripe'); },
    });
    assert.equal(response.status, access === 'unauthorized' ? 401 : 403);
    assert.match(response.headers.get('cache-control')!, /private, no-store/);
  }
});

test('authorized checker requests return safe data with caching disabled', async () => {
  const response = await handleStripeChecker(new NextRequest('http://localhost/api/admin/stripe-checker'), {
    authorize: async () => 'allowed', loadConfig: async () => config,
    fetchSnapshot: (saved, query) => fetchStripeCheckerSnapshot(saved, query, reader()),
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control')!, /no-store/);
  const json = await response.text();
  assert.equal(json.includes(config.secret_key), false);
  assert.equal(json.includes('secret_key'), false);
  assert.equal(JSON.parse(json).mode, 'live');
});

test('provider errors do not expose raw messages or credentials', async () => {
  const response = await handleStripeChecker(new NextRequest('http://localhost/api/admin/stripe-checker'), {
    authorize: async () => 'allowed', loadConfig: async () => config,
    fetchSnapshot: async () => { throw Object.assign(new Error(`Bad key ${config.secret_key}`), { type: 'StripeAuthenticationError' }); },
  });
  assert.equal(response.status, 502);
  assert.equal((await response.text()).includes(config.secret_key), false);
});
