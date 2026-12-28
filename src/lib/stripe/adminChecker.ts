import 'server-only';
import { createHash } from 'node:crypto';
import Stripe from 'stripe';
import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/server';
import { getAdminSession } from '@/lib/supabase/auth-server';
import { getAdminRole } from '@/lib/supabase/admin-auth';
import { STRIPE_TRANSACTION_FILTERS, type StripeCheckerSnapshot } from '@/types/stripe-checker';
import { STRIPE_WEBHOOK_API_VERSION } from './webhook-events.mjs';
import { isStripeCheckerAdmin } from '@/lib/admin/access';

interface StoredStripeConfig { secret_key: string; mode: string }
interface CheckerQuery { params: Stripe.BalanceTransactionListParams; scope: string | null }
interface StripeReader {
  balance: { retrieve: () => Promise<Stripe.Balance> };
  accounts: { retrieve: () => Promise<Stripe.Account> };
  balanceTransactions: { list: (params: Stripe.BalanceTransactionListParams) => Promise<Stripe.ApiList<Stripe.BalanceTransaction>> };
  payouts?: { list: (params: Stripe.PayoutListParams) => Promise<Stripe.ApiList<Stripe.Payout>> };
  paymentIntents?: { list: (params: Stripe.PaymentIntentListParams) => Promise<Stripe.ApiList<Stripe.PaymentIntent>> };
  checkout?: { sessions: { list: (params: Stripe.Checkout.SessionListParams) => Promise<Stripe.ApiList<Stripe.Checkout.Session>> } };
}

export class StripeCheckerError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

function utcDate(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new StripeCheckerError('Enter a valid date.', 400);
  const timestamp = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(timestamp) || timestamp < 0 || new Date(timestamp).toISOString().slice(0, 10) !== value) {
    throw new StripeCheckerError('Enter a valid date.', 400);
  }
  return timestamp / 1000;
}

export function parseStripeCheckerQuery(search: URLSearchParams): CheckerQuery {
  const from = search.get('from') || '';
  const to = search.get('to') || '';
  const type = search.get('type') || '';
  const currency = (search.get('currency') || '').toLowerCase();
  const cursor = search.get('starting_after') || '';
  const scope = search.get('scope');
  if (type && !STRIPE_TRANSACTION_FILTERS.some(([value]) => value === type)) {
    throw new StripeCheckerError('Select a valid transaction type.', 400);
  }
  if (currency && !/^[a-z]{3}$/.test(currency)) throw new StripeCheckerError('Enter a three-letter currency code.', 400);
  if (cursor && (!/^txn_[a-zA-Z0-9_]{1,150}$/.test(cursor) || !scope || !/^[a-f0-9]{24}$/.test(scope))) {
    throw new StripeCheckerError('Invalid transaction page. Refresh the first page.', 400);
  }
  const start = from ? utcDate(from) : undefined;
  const end = to ? utcDate(to) : undefined;
  if (start !== undefined && end !== undefined && start > end) {
    throw new StripeCheckerError('The end date must be on or after the start date.', 400);
  }
  return {
    scope,
    params: {
      limit: 25,
      ...(type ? { type } : {}), ...(currency ? { currency } : {}),
      ...(cursor ? { starting_after: cursor } : {}),
      ...(start !== undefined || end !== undefined ? {
        created: { ...(start !== undefined ? { gte: start } : {}), ...(end !== undefined ? { lt: end + 86400 } : {}) },
      } : {}),
    },
  };
}

async function loadStoredStripeConfig(): Promise<StoredStripeConfig> {
  const { data, error } = await supabaseAdmin.from('payment_settings')
    .select('secret_key, mode').eq('provider', 'stripe').eq('is_active', true).maybeSingle();
  if (error) throw new StripeCheckerError('Could not read the database Stripe settings. Try again.', 503);
  if (!data?.secret_key) throw new StripeCheckerError('No active Stripe keys are saved in Payment Settings.', 409);
  return data;
}

export async function fetchStripeCheckerSnapshot(
  config: StoredStripeConfig,
  query: CheckerQuery,
  reader: StripeReader = new Stripe(config.secret_key, {
    apiVersion: STRIPE_WEBHOOK_API_VERSION as any,
    timeout: 10000,
    maxNetworkRetries: 1,
  }) as unknown as StripeReader,
): Promise<StripeCheckerSnapshot> {
  const accountScope = createHash('sha256').update(config.secret_key).digest('hex').slice(0, 24);
  if (query.params.starting_after && query.scope !== accountScope) {
    throw new StripeCheckerError('The saved Stripe keys changed. Return to the first page.', 409);
  }
  const recentCreated = query.params.created;
  const warnings: string[] = [];
  const recentPayouts = reader.payouts
    ? reader.payouts.list({ limit: 25, ...(recentCreated ? { created: recentCreated } : {}) })
    : Promise.resolve({ data: [], has_more: false } as unknown as Stripe.ApiList<Stripe.Payout>);
  const recentPaymentIntents = reader.paymentIntents
    ? reader.paymentIntents.list({ limit: 25, ...(recentCreated ? { created: recentCreated } : {}) })
    : Promise.resolve({ data: [], has_more: false } as unknown as Stripe.ApiList<Stripe.PaymentIntent>);
  const recentSessions = reader.checkout
    ? reader.checkout.sessions.list({ limit: 25, ...(recentCreated ? { created: recentCreated } : {}) }).catch(() => {
      warnings.push('Checkout Sessions could not be retrieved. Check that the saved Stripe key has read access to Checkout Sessions.');
      return { data: [], has_more: false } as unknown as Stripe.ApiList<Stripe.Checkout.Session>;
    })
    : Promise.resolve({ data: [], has_more: false } as unknown as Stripe.ApiList<Stripe.Checkout.Session>);
  const [balance, transactions, payouts, paymentIntents, account, sessions] = await Promise.all([
    reader.balance.retrieve(), reader.balanceTransactions.list(query.params),
    recentPayouts, recentPaymentIntents,
    reader.accounts.retrieve().catch(() => null),
    recentSessions,
  ]);
  const balances = new Map<string, StripeCheckerSnapshot['balances'][number]>();
  for (const [field, values] of [
    ['available', balance.available], ['pending', balance.pending], ['reserved', balance.connect_reserved || []],
  ] as const) {
    for (const value of values) {
      const row = balances.get(value.currency) || { currency: value.currency, available: 0, pending: 0, reserved: 0 };
      row[field] += value.amount;
      balances.set(value.currency, row);
    }
  }
  const mode = balance.livemode ? 'live' : 'test';
  if (config.mode !== mode) warnings.push(`Payment Settings is labeled ${config.mode}, but the saved keys are returning ${mode} data from Stripe.`);
  if (!account) warnings.push('Account details are unavailable with these keys. Balances and transactions were retrieved successfully.');
  const requestedCurrency = query.params.currency?.toLowerCase();
  const filteredPayouts = requestedCurrency
    ? payouts.data.filter(payout => payout.currency.toLowerCase() === requestedCurrency)
    : payouts.data;
  const filteredPaymentIntents = requestedCurrency
    ? paymentIntents.data.filter(payment => payment.currency.toLowerCase() === requestedCurrency)
    : paymentIntents.data;
  const filteredSessions = requestedCurrency
    ? sessions.data.filter(session => session.currency?.toLowerCase() === requestedCurrency)
    : sessions.data;
  const hostedSessions = filteredSessions.filter(session => session.metadata?.payment_reference);
  const localOrders = new Map<string, string>();
  if (hostedSessions.length) {
    const { data, error } = await supabaseAdmin.from('orders').select('id,stripe_checkout_session_id')
      .eq('checkout_flow', 'stripe-hosted').in('stripe_checkout_session_id', hostedSessions.map(session => session.id));
    if (error) warnings.push('Could not load order IDs for hosted checkout sessions.');
    for (const order of data || []) localOrders.set(order.stripe_checkout_session_id, order.id);
  }
  return {
    fetchedAt: new Date().toISOString(), accountScope, mode, configuredMode: config.mode,
    account: account ? {
      id: account.id, name: account.business_profile?.name || account.settings?.dashboard?.display_name || 'Stripe account',
      country: account.country || '', chargesEnabled: account.charges_enabled, payoutsEnabled: account.payouts_enabled,
    } : null,
    balances: [...balances.values()].sort((a, b) => a.currency.localeCompare(b.currency)),
    transactions: {
      data: transactions.data.map(transaction => ({
        id: transaction.id, created: transaction.created, availableOn: transaction.available_on,
        type: transaction.type, reportingCategory: transaction.reporting_category, description: transaction.description,
        currency: transaction.currency, amount: transaction.amount, fee: transaction.fee, net: transaction.net,
        status: transaction.status,
        source: typeof transaction.source === 'string' ? transaction.source : transaction.source?.id || null,
        exchangeRate: transaction.exchange_rate,
      })),
      hasMore: transactions.has_more,
      nextCursor: transactions.has_more ? transactions.data.at(-1)?.id || null : null,
    },
    payouts: {
      data: filteredPayouts.map(payout => ({
        id: payout.id,
        created: payout.created,
        arrivalDate: payout.arrival_date || null,
        status: payout.status,
        currency: payout.currency,
        amount: payout.amount,
        method: payout.method || null,
        type: payout.type || null,
        description: payout.description || null,
        failureCode: payout.failure_code || null,
        failureMessage: payout.failure_message || null,
      })),
      hasMore: payouts.has_more,
      nextCursor: payouts.has_more ? payouts.data.at(-1)?.id || null : null,
    },
    paymentAttempts: {
      data: filteredPaymentIntents.map(payment => ({
        id: payment.id,
        created: payment.created,
        status: payment.status,
        currency: payment.currency,
        amount: payment.amount,
        amountReceived: payment.amount_received,
        description: payment.description || null,
        lastPaymentError: payment.last_payment_error?.message || null,
        lastPaymentErrorCode: payment.last_payment_error?.code || null,
        declineCode: payment.last_payment_error?.decline_code || null,
        paymentMethodType: payment.last_payment_error?.payment_method?.type || null,
      })),
      hasMore: paymentIntents.has_more,
      nextCursor: paymentIntents.has_more ? paymentIntents.data.at(-1)?.id || null : null,
    },
    checkoutSessions: {
      data: filteredSessions.map(session => ({
        id: session.id, created: session.created, status: session.status || 'unknown',
        paymentStatus: session.payment_status, currency: session.currency, amountTotal: session.amount_total,
        orderId: session.metadata?.order_id || localOrders.get(session.id) || null,
        hasShipping: Boolean(session.collected_information?.shipping_details),
        paymentIntentId: typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id || null,
      })),
      hasMore: sessions.has_more,
      nextCursor: sessions.has_more ? sessions.data.at(-1)?.id || null : null,
    },
    warnings,
  };
}

interface CheckerDependencies {
  authorize: () => Promise<'allowed' | 'unauthorized' | 'forbidden'>;
  loadConfig: () => Promise<StoredStripeConfig>;
  fetchSnapshot: (config: StoredStripeConfig, query: CheckerQuery) => Promise<StripeCheckerSnapshot>;
}

const dependencies: CheckerDependencies = {
  async authorize() {
    const session = await getAdminSession();
    if (!session) return 'unauthorized';
    if (!isStripeCheckerAdmin(session.email)) return 'forbidden';
    const role = await getAdminRole(session.email);
    return role && ['SUPER_ADMIN', 'ADMIN', 'REGULAR_ADMIN'].includes(role) ? 'allowed' : 'forbidden';
  },
  loadConfig: loadStoredStripeConfig,
  fetchSnapshot: fetchStripeCheckerSnapshot,
};

export async function handleStripeChecker(request: NextRequest, deps: CheckerDependencies = dependencies) {
  const headers = { 'Cache-Control': 'private, no-store, max-age=0', Vary: 'Cookie, Authorization' };
  try {
    const access = await deps.authorize();
    if (access !== 'allowed') return NextResponse.json({
      error: access === 'unauthorized' ? 'Sign in to your admin account.' : 'Super Admin access is required.',
    }, { status: access === 'unauthorized' ? 401 : 403, headers });
    const query = parseStripeCheckerQuery(request.nextUrl.searchParams);
    const config = await deps.loadConfig();
    return NextResponse.json(await deps.fetchSnapshot(config, query), { headers });
  } catch (error) {
    if (error instanceof StripeCheckerError) return NextResponse.json({ error: error.message }, { status: error.status, headers });
    const stripeError = error as { type?: string; statusCode?: number };
    console.error('[Stripe Checker] Read failed:', { type: stripeError.type || 'internal', statusCode: stripeError.statusCode });
    const message = stripeError.type === 'StripeAuthenticationError'
      ? 'Stripe rejected the saved API key. Check Payment Settings.'
      : stripeError.type === 'StripePermissionError'
        ? 'The saved key needs read access to Stripe balances and balance transactions.'
        : stripeError.type === 'StripeInvalidRequestError'
          ? 'Stripe could not load this transaction page. Check the filters or return to the first page.'
          : 'Could not retrieve Stripe data. Try again shortly.';
    return NextResponse.json({ error: message }, { status: 502, headers });
  }
}
