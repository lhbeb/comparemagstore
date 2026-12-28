import 'server-only';
import { createHash } from 'node:crypto';
import type Stripe from 'stripe';
import { getOrderById } from '@/lib/supabase/orders';
import { getProductBySlug } from '@/lib/supabase/products';
import { supabaseAdmin } from '@/lib/supabase/server';
import { getRegionCode, isPostalCodeValid, normalizeShippingData } from '@/lib/shipping';
import { matchesSavedStripeAddress, parseOrderData, type StripeOrder } from './paymentConfirmation';
import type { Product } from '@/types/product';

export class ElementsSessionError extends Error {
  constructor(message: string, public status = 400, public code?: string) { super(message); }
}

function integrationIdentifier(checkoutId: string) {
  const suffix = createHash('sha256').update(checkoutId).digest('hex').slice(0, 8).replace(/[0-9]/g, digit => String.fromCharCode(97 + Number(digit)));
  return `comparemag_embedded_${suffix}`;
}

interface SessionInput {
  productSlug?: string;
  checkoutId?: string;
  sessionId?: string;
  clientSecret?: string;
  orderId?: string;
  stripeAccountLinkId?: string;
  shippingData?: unknown;
  expiresAt?: number;
}

// Save the complete create request before contacting Stripe. Deployments,
// retries and concurrent Vercel instances must reuse exactly these parameters.
export interface ElementsAttempt {
  version: 1;
  checkoutId: string;
  key: string;
  createdAt: number;
  previousSessionId: string | null;
  params: Stripe.Checkout.SessionCreateParams;
}

interface SessionEffects {
  getProduct: (slug: string) => Promise<Product | null>;
  getOrder: (id: string) => Promise<StripeOrder | null>;
  reserveAttempt: (order: StripeOrder, attempt: ElementsAttempt) => Promise<StripeOrder | null>;
  linkOrder: (id: string, session: Stripe.Checkout.Session, previousSessionId: string | null) => Promise<boolean>;
  // True when another saved order already holds this Stripe session.
  sessionLinkedElsewhere?: (sessionId: string, orderId: string) => Promise<boolean>;
}

// The checkout page mounts the Payment Element as soon as it opens, before the
// buyer saves a delivery address. That session carries no order until the
// address is saved; it is then claimed by exactly one order. It cannot be paid
// before the claim: Stripe requires the server-set shipping address, and the
// page keeps the Pay button locked until the address is verified.
const PRELOAD_MARKER = 'preloaded';

function isUnclaimedPreload(candidate: Stripe.Checkout.Session, checkoutId: string | undefined, productSlug: string) {
  return candidate.metadata?.[PRELOAD_MARKER] === 'true' && !candidate.metadata?.order_id && !candidate.client_reference_id &&
    candidate.metadata?.checkout_id === checkoutId && candidate.metadata?.product_slug === productSlug &&
    candidate.metadata?.checkout_flow === 'stripe' && ['elements', 'custom'].includes(candidate.ui_mode || '');
}

function sessionParams(product: Product, amount: number, currency: string, origin: string, checkoutId: string, metadata: Record<string, string>) {
  const params: ElementsAttempt['params'] = {
    ui_mode: 'elements', mode: 'payment',
    line_items: [{ price_data: { currency, unit_amount: amount, product_data: { name: product.title } }, quantity: 1 }],
    return_url: `${origin}/thankyou?session_id={CHECKOUT_SESSION_ID}&payment_method=stripe`,
    shipping_address_collection: { allowed_countries: ['US'] },
    permissions: { update_shipping_details: 'server_only' },
    payment_intent_data: { metadata }, metadata,
    integration_identifier: integrationIdentifier(checkoutId),
  };
  return params;
}

function isUnknownParameter(error: unknown, name: RegExp) {
  const failure = error as StripeFailure & { param?: string };
  const invalid = failure.code === 'parameter_unknown' || ['StripeInvalidRequestError', 'invalid_request_error'].includes(failure.type || '') ||
    failure.rawType === 'invalid_request_error' || failure.raw?.type === 'invalid_request_error';
  return invalid && (name.test(failure.param || '') || name.test(failure.message || ''));
}

async function createPreloadSession(stripe: Stripe, params: ElementsAttempt['params'], key: string) {
  const create = async (body: Stripe.Checkout.SessionCreateParams, idempotencyKey: string) => {
    try { return await stripe.checkout.sessions.create(body, { idempotencyKey }); }
    catch (error) {
      if ((error as StripeFailure).code === 'idempotency_key_in_use') {
        throw new ElementsSessionError('Secure payment is still initializing. Please try again shortly.', 409, 'session_initializing');
      }
      throw error;
    }
  };
  try { return await create(params, key); }
  catch (error) {
    if (!isUnknownParameter(error, /integration_identifier/i)) throw error;
    const { integration_identifier: _ignored, ...compatible } = params;
    return create(compatible, `${key}:compatible`);
  }
}

// Creates the order-less session used to show the payment form on page load.
export async function preparePreloadedSession(stripe: Stripe, input: SessionInput, origin: string, getProduct = getProductBySlug) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!input.productSlug || !input.checkoutId || !uuid.test(input.checkoutId)) {
    throw new ElementsSessionError('This checkout has been updated. Please reload checkout.');
  }
  const product = await getProduct(input.productSlug);
  if (!product || product.inStock === false) throw new ElementsSessionError('This product is no longer available.', 409);
  if (product.checkoutFlow !== 'stripe') throw new ElementsSessionError('This product is not configured for embedded Stripe checkout.');
  const amount = Math.round(Number(product.price) * 100);
  const currency = (product.currency || 'USD').toLowerCase();
  if (!Number.isSafeInteger(amount) || amount < 50) throw new ElementsSessionError('Card payment is unavailable for this product.');
  const metadata = { checkout_id: input.checkoutId, product_slug: product.slug, checkout_flow: 'stripe', [PRELOAD_MARKER]: 'true' };
  const session = await createPreloadSession(stripe, sessionParams(product, amount, currency, origin, input.checkoutId, metadata),
    `comparemag:elements:preload:${input.checkoutId}`);
  if (!session.client_secret) throw new ElementsSessionError('The secure payment form could not load. Please try again.', 503);
  return { clientSecret: session.client_secret, checkoutId: input.checkoutId, sessionId: session.id, expiresAt: session.expires_at };
}

const payableStatuses = ['pending_payment', 'payment_failed', 'expired'];
const defaultEffects: SessionEffects = {
  getProduct: getProductBySlug,
  getOrder: getOrderById as (id: string) => Promise<StripeOrder | null>,
  async reserveAttempt(order, attempt) {
    let query = supabaseAdmin.from('orders').update({
      full_order_data: { ...parseOrderData(order.full_order_data), stripe_elements_attempt: attempt },
      updated_at: new Date().toISOString(),
    }).eq('id', order.id).eq('checkout_flow', 'stripe').in('status', payableStatuses).is('paid_at', null);
    query = order.full_order_data == null
      ? query.is('full_order_data', null)
      : query.eq('full_order_data', JSON.stringify(order.full_order_data));
    query = order.stripe_checkout_session_id
      ? query.eq('stripe_checkout_session_id', order.stripe_checkout_session_id)
      : query.is('stripe_checkout_session_id', null);
    const { data, error } = await query.select('*').maybeSingle();
    if (error) throw new ElementsSessionError('Could not save secure checkout. Please try again.', 503);
    // A competing request may have reserved first. Read its snapshot.
    return data || getOrderById(order.id);
  },
  async linkOrder(orderId, session, previousSessionId) {
    let query = supabaseAdmin.from('orders').update({
      stripe_checkout_session_id: session.id,
      status: 'pending_payment',
      checkout_expires_at: new Date(session.expires_at * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    }).eq('id', orderId).eq('checkout_flow', 'stripe').in('status', payableStatuses).is('paid_at', null);
    query = previousSessionId
      ? query.eq('stripe_checkout_session_id', previousSessionId)
      : query.is('stripe_checkout_session_id', null);
    const { data, error } = await query.select('id').maybeSingle();
    if (error) return false;
    if (data) return true;
    const current = await getOrderById(orderId);
    return Boolean(current && !current.paid_at && payableStatuses.includes(current.status) && current.stripe_checkout_session_id === session.id);
  },
  async sessionLinkedElsewhere(sessionId, orderId) {
    const { data, error } = await supabaseAdmin.from('orders').select('id')
      .eq('stripe_checkout_session_id', sessionId).neq('id', orderId).limit(1);
    if (error) throw new ElementsSessionError('Could not check the secure payment form. Please try again.', 503);
    return Boolean(data?.length);
  },
};

function savedAttempt(order: StripeOrder): ElementsAttempt | undefined {
  const attempt = parseOrderData(order.full_order_data).stripe_elements_attempt as ElementsAttempt | undefined;
  return attempt?.version === 1 && attempt.params && typeof attempt.key === 'string' ? attempt : undefined;
}

type StripeFailure = { code?: string; type?: string; rawType?: string; message?: string; raw?: { type?: string } };
function isIdempotencyConflict(error: StripeFailure) {
  return error.type === 'StripeIdempotencyError' || error.type === 'idempotency_error' ||
    error.rawType === 'idempotency_error' || error.raw?.type === 'idempotency_error' || error.code === 'idempotency_error';
}

// Only old requests created before durable snapshots should reach this path.
// Checkout Sessions has a list API, not a search API. An uncertain result must
// never be retried with a new key: the old session may already accept payment.
async function recoverLegacySession(stripe: Stripe, order: StripeOrder, checkoutId: string) {
  const created = Math.floor(new Date(order.created_at || 0).getTime() / 1000);
  let startingAfter: string | undefined;
  const matches: Stripe.Checkout.Session[] = [];
  for (let page = 0; page < 5; page++) {
    const result = await stripe.checkout.sessions.list({
      limit: 100,
      ...(created > 0 ? { created: { gte: created - 60 } } : {}),
      ...(startingAfter ? { starting_after: startingAfter } : {}),
    });
    matches.push(...result.data.filter(candidate => candidate.metadata?.order_id === order.id &&
      candidate.metadata?.checkout_id === checkoutId && candidate.metadata?.product_slug === order.product_slug &&
      candidate.metadata?.checkout_flow === 'stripe'));
    if (!result.has_more) {
      if (matches.length > 1) throw new ElementsSessionError('We are checking an earlier payment attempt. Please contact support before trying again.', 409, 'payment_review');
      return matches[0];
    }
    startingAfter = result.data.at(-1)?.id;
    if (!startingAfter) break;
  }
  throw new ElementsSessionError('Your earlier payment attempt is being checked. Please try again shortly.', 503, 'session_recovery_pending');
}

export async function prepareElementsSession(stripe: Stripe, input: SessionInput, origin: string, effects: SessionEffects = defaultEffects) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!input.productSlug || !input.checkoutId || !uuid.test(input.checkoutId) || !input.orderId || !uuid.test(input.orderId)) {
    throw new ElementsSessionError('Save your delivery details before starting secure payment.');
  }
  if (input.sessionId && !input.clientSecret) throw new ElementsSessionError('Invalid saved checkout. Please reload checkout.');
  const product = await effects.getProduct(input.productSlug);
  if (!product || product.inStock === false) throw new ElementsSessionError('This product is no longer available.', 409);
  if (product.checkoutFlow !== 'stripe') throw new ElementsSessionError('This product is not configured for embedded Stripe checkout.');
  const amount = Math.round(Number(product.price) * 100);
  const currency = (product.currency || 'USD').toLowerCase();
  if (!Number.isSafeInteger(amount) || amount < 50) throw new ElementsSessionError('Card payment is unavailable for this product.');
  const shipping = normalizeShippingData(input.shippingData || {});
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(shipping.email) || !shipping.fullName?.trim() ||
    !shipping.streetAddress?.trim() || !shipping.city?.trim() || !shipping.state?.trim() ||
    shipping.countryCode !== 'US' || !isPostalCodeValid(shipping.zipCode, 'US')) {
    throw new ElementsSessionError('Save a valid United States delivery address before paying.');
  }
  const validateOrder = (order: StripeOrder | null): StripeOrder => {
    if (!order || order.checkout_flow !== 'stripe' || order.product_slug !== product.slug) {
      throw new ElementsSessionError('Save the delivery address for this product before paying.', 409);
    }
    if (order.paid_at || !payableStatuses.includes(order.status)) {
      throw new ElementsSessionError('This order is already paid or no longer payable. Do not pay again.', 409, 'order_not_payable');
    }
    const savedCurrency = String(parseOrderData(parseOrderData(order.full_order_data).product).currency || 'USD').toLowerCase();
    if (Math.round(Number(order.product_price) * 100) !== amount || savedCurrency !== currency) {
      throw new ElementsSessionError('The price changed. Reload checkout and save your address again.', 409);
    }
    if (!matchesSavedStripeAddress(order, shipping)) throw new ElementsSessionError('Save the updated delivery address before paying.', 409);
    return order;
  };
  let order = validateOrder(await effects.getOrder(input.orderId));
  if (input.stripeAccountLinkId) {
    if (order.stripe_account_link_id && order.stripe_account_link_id !== input.stripeAccountLinkId) {
      throw new ElementsSessionError('This pending order belongs to a different Stripe account. Start a new order to continue.', 409);
    }
    if (!order.stripe_account_link_id) {
      const { data, error } = await supabaseAdmin.from('orders').update({
        stripe_account_link_id: input.stripeAccountLinkId,
        updated_at: new Date().toISOString(),
      }).eq('id', order.id).eq('checkout_flow', 'stripe').is('paid_at', null)
        .is('stripe_account_link_id', null).select('*').maybeSingle();
      if (error) throw new ElementsSessionError('Could not associate the Stripe account with this order.', 503);
      order = validateOrder(data || await effects.getOrder(order.id));
      if (order.stripe_account_link_id !== input.stripeAccountLinkId) {
        throw new ElementsSessionError('The Stripe account changed while preparing checkout. Reload and try again.', 409);
      }
    }
  }
  let attempt = savedAttempt(order);
  let session: Stripe.Checkout.Session | undefined;
  let resumed = false;
  let previousSessionId = order.stripe_checkout_session_id || null;
  let previousExpired = false;

  const validateSessionBinding = (candidate: Stripe.Checkout.Session) => {
    if (candidate.metadata?.order_id !== order.id || candidate.metadata?.product_slug !== product.slug ||
      candidate.metadata?.checkout_flow !== 'stripe' || !['elements', 'custom'].includes(candidate.ui_mode || '') ||
      (candidate.client_reference_id && candidate.client_reference_id !== order.id)) {
      throw new ElementsSessionError('This payment does not match the saved order. Please restart checkout.', 403);
    }
    if (input.sessionId === candidate.id && typeof candidate.client_secret === 'string' && candidate.client_secret !== input.clientSecret) {
      throw new ElementsSessionError('This checkout does not match your session. Please restart secure payment.', 403);
    }
  };

  // The payment form preloaded on page load is claimed for this order. Only an
  // unclaimed preloaded session holding this browser's client secret qualifies.
  const claimPreload = async (candidate: Stripe.Checkout.Session) => {
    if (typeof candidate.client_secret !== 'string' || candidate.client_secret !== input.clientSecret) {
      throw new ElementsSessionError('This checkout does not match your session. Please restart secure payment.', 403);
    }
    if (candidate.status === 'expired' || candidate.expires_at <= Math.floor(Date.now() / 1000)) {
      throw new ElementsSessionError('This secure payment session has expired. Restart secure payment to continue.', 409, 'session_expired');
    }
    if (candidate.status !== 'open' || candidate.payment_status === 'paid' || candidate.payment_intent) {
      throw new ElementsSessionError('This secure payment form was already used. Reload checkout to continue.', 409);
    }
    if (candidate.amount_total !== amount || candidate.currency !== currency) {
      throw new ElementsSessionError('The price changed. Reload checkout before paying.', 409);
    }
    const linkedElsewhere = effects.sessionLinkedElsewhere || defaultEffects.sessionLinkedElsewhere!;
    if (await linkedElsewhere(candidate.id, order.id)) {
      throw new ElementsSessionError('This secure payment form belongs to another order. Reload checkout to continue.', 409);
    }
    const intentMetadata = { checkout_id: candidate.metadata!.checkout_id, product_slug: product.slug, checkout_flow: 'stripe', order_id: order.id };
    const metadata = { ...candidate.metadata, order_id: order.id };
    try {
      return await stripe.checkout.sessions.update(candidate.id,
        { metadata, payment_intent_data: { metadata: intentMetadata } } as Stripe.Checkout.SessionUpdateParams);
    } catch (error) {
      // Order lookups also work from the Session reference alone.
      if (!isUnknownParameter(error, /payment_intent_data/i)) throw error;
      return stripe.checkout.sessions.update(candidate.id, { metadata });
    }
  };

  let browserSession: Stripe.Checkout.Session | undefined;
  let ignoreBrowserSession = false;
  if (input.sessionId && input.sessionId !== previousSessionId) {
    try {
      browserSession = await stripe.checkout.sessions.retrieve(input.sessionId);
    } catch (error) {
      // A preloaded form made under a rotated Stripe key no longer exists for
      // this account. Without a saved link, fall back to a new session.
      if ((error as StripeFailure).code !== 'resource_missing' || previousSessionId) throw error;
      ignoreBrowserSession = true;
    }
  }
  const preload = browserSession && isUnclaimedPreload(browserSession, input.checkoutId, product.slug) ? browserSession : undefined;

  if (preload && previousSessionId) {
    // A reload: the order already has a session. It wins while it is open; the
    // preloaded form replaces it only after it expired.
    const linked = await stripe.checkout.sessions.retrieve(previousSessionId);
    validateSessionBinding(linked);
    session = linked.status === 'expired' ? await claimPreload(preload) : linked;
    resumed = true;
  } else if (preload) {
    session = await claimPreload(preload);
    resumed = true;
  } else if (previousSessionId || (input.sessionId && !ignoreBrowserSession)) {
    // A saved link survives a lost response/browser reload and wins over a new
    // browser checkout ID. A live session is never replaced by a retry.
    if (previousSessionId && input.sessionId && previousSessionId !== input.sessionId) {
      throw new ElementsSessionError('This checkout was updated in another tab. Reload checkout to continue.', 409);
    }
    const existing = browserSession || await stripe.checkout.sessions.retrieve(previousSessionId || input.sessionId!);
    validateSessionBinding(existing);
    if (existing.status === 'expired') {
      previousExpired = true;
      const pendingReplacement = attempt?.previousSessionId === existing.id && attempt.checkoutId !== existing.metadata?.checkout_id;
      if (!pendingReplacement && (input.sessionId || input.checkoutId === existing.metadata?.checkout_id)) {
        throw new ElementsSessionError('This secure payment session has expired. Restart secure payment to continue.', 409, 'session_expired');
      }
    } else {
      session = existing;
      resumed = true;
    }
  }

  if (!session) {
    for (let tries = 0; tries < 3; tries++) {
      const needsNewAttempt = !attempt || (previousExpired && attempt.previousSessionId !== previousSessionId);
      if (!needsNewAttempt) break;
      const metadata = { checkout_id: input.checkoutId, product_slug: product.slug, checkout_flow: 'stripe', order_id: order.id };
      const proposed: ElementsAttempt = {
        version: 1, checkoutId: input.checkoutId, key: `comparemag:elements:${input.checkoutId}`,
        createdAt: Math.floor(Date.now() / 1000), previousSessionId,
        // Stripe's native expiry avoids absolute timestamps becoming invalid
        // during retries. The returned expiry still controls the client UI.
        params: { ...sessionParams(product, amount, currency, origin, input.checkoutId, metadata), client_reference_id: order.id },
      };
      order = validateOrder(await effects.reserveAttempt(order, proposed));
      if (order.stripe_checkout_session_id !== previousSessionId && order.stripe_checkout_session_id) {
        session = await stripe.checkout.sessions.retrieve(order.stripe_checkout_session_id);
        validateSessionBinding(session);
        previousSessionId = order.stripe_checkout_session_id;
        resumed = true;
        break;
      }
      attempt = savedAttempt(order);
    }
    if (!session) {
      if (!attempt) throw new ElementsSessionError('Could not reserve secure checkout. Please try again.', 503);
      const stableAttempt = attempt;
      const create = async (params: Stripe.Checkout.SessionCreateParams, key: string) => {
        try { return await stripe.checkout.sessions.create(params, { idempotencyKey: key }); }
        catch (error) {
          const failure = error as StripeFailure;
          if (failure.code === 'idempotency_key_in_use') {
            throw new ElementsSessionError('Secure payment is still initializing. Please try again shortly.', 409, 'session_initializing');
          }
          if (!isIdempotencyConflict(failure)) throw error;
          const recovered = await recoverLegacySession(stripe, order, stableAttempt.checkoutId);
          if (!recovered) throw new ElementsSessionError('We could not confirm the earlier checkout. Please contact support before trying again.', 503, 'session_recovery_pending');
          resumed = true;
          return recovered;
        }
      };
      // After Stripe's >=24h idempotency retention, replay could create a second
      // session. Recover first, never rotate a key after an ambiguous failure.
      if (Date.now() / 1000 - stableAttempt.createdAt >= 23 * 60 * 60) {
        session = await recoverLegacySession(stripe, order, stableAttempt.checkoutId);
        if (!session) throw new ElementsSessionError('This payment attempt needs to be checked before restarting. Please contact support.', 503, 'session_recovery_pending');
        resumed = true;
      } else {
        try { session = await create(stableAttempt.params, stableAttempt.key); }
        catch (error) {
          const failure = error as StripeFailure;
          const invalid = failure.code === 'parameter_unknown' || ['StripeInvalidRequestError', 'invalid_request_error'].includes(failure.type || '') ||
            failure.rawType === 'invalid_request_error' || failure.raw?.type === 'invalid_request_error';
          if (!invalid || !/integration_identifier/i.test(failure.message || '')) throw error;
          const { integration_identifier: _ignored, ...compatible } = stableAttempt.params;
          session = await create(compatible, `${stableAttempt.key}:compatible`);
        }
      }
    }
  }

  validateSessionBinding(session);
  if (session.status === 'expired' || session.expires_at <= Math.floor(Date.now() / 1000)) {
    await effects.linkOrder(order.id, session, previousSessionId);
    throw new ElementsSessionError('This secure payment session has expired. Restart secure payment to continue.', 409, 'session_expired');
  }
  if (session.status !== 'open' || session.payment_status === 'paid') {
    throw new ElementsSessionError('This checkout has already been completed. Do not pay again.', 409, 'payment_completed');
  }
  if (session.amount_total !== amount || session.currency !== currency) throw new ElementsSessionError('The price changed. Reload checkout before paying.', 409);
  if (resumed && session.payment_intent) {
    const id = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent.id;
    const intent = await stripe.paymentIntents.retrieve(id);
    if (!['requires_payment_method', 'requires_confirmation', 'requires_action'].includes(intent.status)) {
      throw new ElementsSessionError('Payment is already underway. Check your confirmation before paying again.', 409, 'payment_processing');
    }
  }
  if (!await effects.linkOrder(order.id, session, previousSessionId)) throw new ElementsSessionError('Could not link your saved order. Please try again.', 503);
  const originalSecret = session.client_secret || (input.sessionId === session.id ? input.clientSecret : undefined);
  const updated = await stripe.checkout.sessions.update(session.id, {
    collected_information: { shipping_details: { name: shipping.fullName, address: {
      line1: shipping.streetAddress, line2: shipping.addressLine2 || '', city: shipping.city,
      state: getRegionCode(shipping.countryCode, shipping.state), postal_code: shipping.zipCode, country: shipping.countryCode,
    } } },
  });
  const clientSecret = updated.client_secret || originalSecret;
  if (!clientSecret) throw new ElementsSessionError('The secure payment form could not be restored. Please contact support.', 503);
  return { clientSecret, checkoutId: session.metadata!.checkout_id, sessionId: session.id, expiresAt: session.expires_at };
}
