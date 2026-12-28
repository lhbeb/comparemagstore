import { NextRequest, NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import Stripe from 'stripe';
import { getOrderById } from '@/lib/supabase/orders';
import { getProductBySlug } from '@/lib/supabase/products';
import { getStripeConfig } from '@/lib/supabase/payment-settings';
import { getActiveStripeAccountLinkId } from '@/lib/stripe/accountHistory';
import { normalizeShippingData } from '@/lib/shipping';
import { matchesSavedStripeAddress } from '@/lib/stripe/paymentConfirmation';
import { HOSTED_SHIPPING_COUNTRIES, savedHostedDelivery } from '@/lib/stripe/hostedCheckout';
import { hostedCheckoutForm, usesCompareMagMakeCheckout } from '@/lib/make/sandboxCheckout';
import { hostedCheckoutDescription, hostedPaymentReference, hostedReturnUrls, COMPAREMAG_BROWSER_WEBHOOK } from '@/lib/stripe/hostedReference';
import { getSession } from '@/lib/session';
import { supabaseAdmin } from '@/lib/supabase/server';
import { resolveBaseUrl } from '@/lib/url';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Keep retries of one pending checkout byte-for-byte stable for Stripe idempotency. */
async function getStableHostedCheckoutExpiry(orderId: string, expectedSessionId: string | null, orderCreatedAt?: string | null): Promise<number> {
  const now = Math.floor(Date.now() / 1000);
  const isUsable = (value: string | null | undefined): number | null => {
    if (!value) return null;
    const seconds = Math.floor(new Date(value).getTime() / 1000);
    return Number.isFinite(seconds) && seconds >= now + 30 * 60 && seconds <= now + 24 * 60 * 60 ? seconds : null;
  };
  const orderCreatedTimestamp = orderCreatedAt ? new Date(orderCreatedAt).getTime() : Number.NaN;
  const orderBasedExpiry = Number.isFinite(orderCreatedTimestamp)
    ? isUsable(new Date(orderCreatedTimestamp + 24 * 60 * 60 * 1000).toISOString())
    : null;
  if (orderBasedExpiry) return orderBasedExpiry;
  const read = async () => {
    const { data, error } = await supabaseAdmin.from('orders')
      .select('checkout_expires_at,stripe_checkout_session_id,paid_at')
      .eq('id', orderId).maybeSingle();
    if (error || !data || data.paid_at || data.stripe_checkout_session_id !== expectedSessionId) {
      throw new Error('Checkout attempt changed before Stripe session creation.');
    }
    return data;
  };

  const current = await read();
  const existingExpiry = isUsable(current.checkout_expires_at);
  if (existingExpiry) return existingExpiry;

  const nextExpiry = now + 24 * 60 * 60;
  let update = supabaseAdmin.from('orders').update({
    checkout_expires_at: new Date(nextExpiry * 1000).toISOString(),
    updated_at: new Date().toISOString(),
  }).eq('id', orderId).is('paid_at', null);
  update = expectedSessionId
    ? update.eq('stripe_checkout_session_id', expectedSessionId)
    : update.is('stripe_checkout_session_id', null);
  update = current.checkout_expires_at
    ? update.eq('checkout_expires_at', current.checkout_expires_at)
    : update.is('checkout_expires_at', null);
  const { data, error } = await update.select('checkout_expires_at').maybeSingle();
  if (error) throw new Error('Could not reserve a stable Stripe checkout expiry.');
  const savedExpiry = isUsable(data?.checkout_expires_at);
  if (savedExpiry) return savedExpiry;

  const latest = await read();
  const concurrentExpiry = isUsable(latest.checkout_expires_at);
  if (concurrentExpiry) return concurrentExpiry;
  throw new Error('Could not reserve a stable Stripe checkout expiry.');
}

/** Turn a Stripe error into a message the buyer can act on. `field` tells the page what to highlight. */
function describeStripeError(error: unknown): { status: number; error: string; field?: 'email' | 'address' | 'name' } {
  const stripeError = error as { type?: string; param?: string; code?: string };
  const param = String(stripeError?.param || '');
  const code = String(stripeError?.code || '');
  if (stripeError?.type === 'StripeInvalidRequestError') {
    if (param.includes('customer_email') || code === 'email_invalid') {
      return { status: 400, field: 'email', error: 'Please check your email address. It looks incomplete or mistyped.' };
    }
    if (param.includes('shipping[name]')) {
      return { status: 400, field: 'name', error: 'Please check the full name in your delivery details.' };
    }
    if (param.includes('shipping') || param.includes('address')) {
      return { status: 400, field: 'address', error: 'Please check your delivery address (street, city, state, ZIP and country).' };
    }
  }
  if (stripeError?.type === 'StripeConnectionError' || stripeError?.type === 'StripeAPIError' || stripeError?.type === 'StripeRateLimitError') {
    return { status: 503, error: 'The secure payment page didn’t open. Your details are saved, please tap Continue to Payment again.' };
  }
  return { status: 500, error: 'We couldn’t open the secure payment page. Please try again, or email contact@comparemag.com and we’ll help you finish your order.' };
}

async function createSessionThroughMake(ticket: string) {
  const response = await fetch(COMPAREMAG_BROWSER_WEBHOOK, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ action: 'checkout', ticket }).toString(),
    cache: 'no-store',
  });
  const text = await response.text();
  let payload: Record<string, unknown> = {};
  try { payload = JSON.parse(text) as Record<string, unknown>; } catch { /* handled below */ }
  if (!response.ok || typeof payload.url !== 'string' || typeof payload.id !== 'string') {
    throw new Error('Make did not return a valid Stripe Checkout Session.');
  }
  return {
    url: payload.url,
    sessionId: payload.id,
    clientSecret: typeof payload.client_secret === 'string' ? payload.client_secret : undefined,
    expiresAt: typeof payload.expires_at === 'number' ? payload.expires_at : undefined,
  };
}

export async function POST(request: NextRequest) {
  try {
    const stripeConfig = await getStripeConfig();
    if (!stripeConfig.isActive || !stripeConfig.secretKey) {
      return NextResponse.json({ error: 'Secure payment is temporarily unavailable. Please try again later.' }, { status: 503 });
    }
    const stripeAccountLinkId = await getActiveStripeAccountLinkId(stripeConfig.secretKey, stripeConfig.mode);
    if (!stripeAccountLinkId) return NextResponse.json({ error: 'Secure payment is temporarily unavailable. Please try again later.' }, { status: 503 });
    const { orderId, product, shippingData } = await request.json();
    if (!orderId || !product?.slug || !shippingData) {
      return NextResponse.json({ error: 'Missing required data: orderId, product or shippingData' }, { status: 400 });
    }
    if (typeof shippingData.fullName !== 'string' || !shippingData.fullName.trim()) {
      return NextResponse.json({ error: 'Please enter your full name.' }, { status: 400 });
    }
    shippingData.fullName = shippingData.fullName.trim();
    shippingData.email = typeof shippingData.email === 'string' ? shippingData.email.trim() : '';
    if (!EMAIL_PATTERN.test(shippingData.email)) {
      return NextResponse.json({ error: 'Please check your email address. It looks incomplete or mistyped.', field: 'email' }, { status: 400 });
    }
    if (!['streetAddress', 'city', 'zipCode'].every((field) => typeof shippingData[field] === 'string' && shippingData[field].trim())) {
      return NextResponse.json({ error: 'Please complete your delivery address (street, city and ZIP code).', field: 'address' }, { status: 400 });
    }

    const dbProduct = await getProductBySlug(product.slug);
    if (!dbProduct) return NextResponse.json({ error: 'This product is no longer available for purchase.' }, { status: 404 });
    if (dbProduct.inStock === false) return NextResponse.json({ error: 'Sorry, this item is currently sold out.' }, { status: 409 });
    const order = await getOrderById(orderId);
    if (!order || order.product_slug !== dbProduct.slug || order.checkout_flow !== 'stripe-hosted' || dbProduct.checkoutFlow !== 'stripe-hosted') {
      return NextResponse.json({ error: 'Order does not match this product. Please start checkout again.' }, { status: 400 });
    }
    if (order.paid_at || !['pending_payment', 'pending', 'expired', 'payment_failed'].includes(order.status)) {
      return NextResponse.json({ error: 'This order is no longer awaiting payment.' }, { status: 409 });
    }
    if (order.stripe_account_link_id && order.stripe_account_link_id !== stripeAccountLinkId) {
      return NextResponse.json({ error: 'This pending order belongs to a different Stripe account. Start a new order to continue.' }, { status: 409 });
    }
    if (!savedHostedDelivery(order.full_order_data) || !matchesSavedStripeAddress(order, normalizeShippingData(shippingData))) {
      return NextResponse.json({ error: 'Save your current delivery details before continuing.', field: 'address' }, { status: 409 });
    }
    const origin = process.env.NODE_ENV === 'development' ? request.nextUrl.origin : resolveBaseUrl();
    // Use the active Make scenario for CompareMag in either Stripe mode. Make
    // retrieves the active key and immutable form from the private database,
    // creates the Stripe session, and returns it to this server.
    const usesMakeCheckout = usesCompareMagMakeCheckout(origin, stripeConfig);
    if (usesMakeCheckout && (await getSession())?.orderId !== orderId) {
      return NextResponse.json({ error: 'Save your delivery details again to resume checkout.' }, { status: 403 });
    }
    const previousSessionId = order.stripe_checkout_session_id;
    const previousSessionMode = previousSessionId?.startsWith('cs_live_') ? 'live'
      : previousSessionId?.startsWith('cs_test_') ? 'test' : null;
    const previousSessionModeMismatch = Boolean(previousSessionMode && previousSessionMode !== stripeConfig.mode);
    const sessionIdToReplace = previousSessionModeMismatch ? null : previousSessionId;
    if (previousSessionModeMismatch && previousSessionId) {
      const { data: clearedSession, error: clearError } = await supabaseAdmin
        .from('orders')
        .update({ stripe_checkout_session_id: null, checkout_expires_at: null, updated_at: new Date().toISOString() })
        .eq('id', orderId)
        .eq('checkout_flow', 'stripe-hosted')
        .eq('stripe_checkout_session_id', previousSessionId)
        .is('paid_at', null)
        .select('id')
        .maybeSingle();
      if (clearError || !clearedSession) {
        return NextResponse.json({ error: 'This payment attempt changed modes. Please refresh your delivery details and try again.' }, { status: 409 });
      }
    }
    if (previousSessionId && !previousSessionModeMismatch) {
      const stripe = new Stripe(stripeConfig.secretKey, { apiVersion: '2026-09-30.endive' });
      const previous = await stripe.checkout.sessions.retrieve(previousSessionId);
      if (previous.status === 'open' && previous.url && previous.livemode === (stripeConfig.mode === 'live')
          && [orderId, hostedPaymentReference(orderId)].includes(previous.client_reference_id)) {
        if (!order.stripe_account_link_id) {
          const { data: linkedOrder, error: linkError } = await supabaseAdmin.from('orders').update({
            stripe_account_link_id: stripeAccountLinkId,
            updated_at: new Date().toISOString(),
          }).eq('id', orderId).eq('stripe_checkout_session_id', previousSessionId).is('paid_at', null)
            .is('stripe_account_link_id', null).select('id').maybeSingle();
          if (linkError) return NextResponse.json({ error: 'Could not verify the Stripe account for this payment attempt.' }, { status: 503 });
          if (!linkedOrder) {
            const refreshedOrder = await getOrderById(orderId);
            if (refreshedOrder?.stripe_account_link_id !== stripeAccountLinkId) {
              return NextResponse.json({ error: 'The Stripe account changed while resuming this payment. Start a new order.' }, { status: 409 });
            }
          }
        }
        return NextResponse.json({ url: previous.url, sessionId: previous.id, clientSecret: previous.client_secret, expiresAt: previous.expires_at }, { headers: { 'Cache-Control': 'no-store' } });
      }
      if (previous.status === 'expired' && previous.payment_status === 'unpaid') {
        return NextResponse.json({ code: 'session_expired', error: 'Your payment session expired. Your delivery details are saved. Continue to Payment to start again.' }, { status: 409 });
      }
      if (previous.status === 'complete') {
        return NextResponse.json({ error: 'Your payment has already been submitted.' }, { status: 409 });
      }
    }

    if (usesMakeCheckout) {
      const { form, cents, currency } = hostedCheckoutForm({
        id: orderId,
        product_price: order.product_price,
        full_order_data: order.full_order_data,
        created_at: order.created_at,
      }, dbProduct);
      const { data: ticket, error } = await supabaseAdmin.rpc('stage_comparemag_make_checkout', {
        p_order_id: orderId, p_stripe_form: form, p_amount_cents: cents, p_currency: currency,
      });
      if (error || typeof ticket !== 'string' || !/^[a-f0-9]{64}$/.test(ticket)) {
        console.error('[Make checkout] Could not issue a hosted checkout ticket', error?.code);
        return NextResponse.json({ error: 'Please refresh your delivery details and try checkout again.' }, { status: 409 });
      }
      const session = await createSessionThroughMake(ticket);
      const expectedSessionPrefix = stripeConfig.mode === 'live' ? 'cs_live_' : 'cs_test_';
      if (!session.sessionId.startsWith(expectedSessionPrefix)) {
        throw new Error('Make returned a Stripe Checkout Session in the wrong mode.');
      }
      return NextResponse.json(session, { headers: { 'Cache-Control': 'private, no-store' } });
    }
    const stripe = new Stripe(stripeConfig.secretKey, { apiVersion: '2026-09-30.endive', timeout: 10000, maxNetworkRetries: 1 });
    const delivery = savedHostedDelivery(order.full_order_data);
    if (!delivery) return NextResponse.json({ error: 'Save your current delivery details before continuing.', field: 'address' }, { status: 409 });
    const paymentReference = hostedPaymentReference(orderId);
    const description = hostedCheckoutDescription(order.customer_name, order.created_at, paymentReference);
    const expiresAt = await getStableHostedCheckoutExpiry(orderId, sessionIdToReplace, order.created_at);
    const metadata = {
      payment_reference: paymentReference,
      order_id: orderId,
    };
    const sessionParams: Stripe.Checkout.SessionCreateParams = {
      mode: 'payment',
      ui_mode: 'hosted',
      branding_settings: { display_name: process.env.STRIPE_CHECKOUT_DISPLAY_NAME?.trim() || 'INVOICE' },
      customer_creation: 'always',
      customer_email: delivery.email,
      billing_address_collection: 'required',
      shipping_address_collection: { allowed_countries: HOSTED_SHIPPING_COUNTRIES },
      client_reference_id: paymentReference,
      line_items: [{
        price_data: {
          currency: (dbProduct.currency || 'USD').toLowerCase(),
          unit_amount: Math.round(Number(order.product_price) * 100),
          product_data: { name: description },
        },
        quantity: 1,
      }],
      ...hostedReturnUrls(origin),
      payment_intent_data: { description, metadata, shipping: delivery.shipping },
      metadata,
      expires_at: expiresAt,
    };
    const paramsHash = createHash('sha256').update(JSON.stringify(sessionParams)).digest('hex');
    const session = await stripe.checkout.sessions.create(sessionParams, {
      idempotencyKey: `hosted-checkout:${orderId}:${stripeConfig.mode}:${sessionIdToReplace || 'initial'}:${paramsHash}`,
    });
    if (!session.url || session.livemode !== (stripeConfig.mode === 'live')) {
      throw new Error('Stripe returned a Checkout Session in the wrong mode or without a URL.');
    }

    let linkQuery = supabaseAdmin.from('orders').update({
      stripe_checkout_session_id: session.id,
      stripe_account_link_id: stripeAccountLinkId,
      status: 'pending_payment',
      checkout_expires_at: new Date(session.expires_at * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    }).eq('id', orderId).eq('checkout_flow', 'stripe-hosted').is('paid_at', null);
    linkQuery = sessionIdToReplace
      ? linkQuery.eq('stripe_checkout_session_id', sessionIdToReplace)
      : linkQuery.is('stripe_checkout_session_id', null);
    const { data: linkedOrder, error: linkError } = await linkQuery.select('id').maybeSingle();
    if (linkError) throw linkError;
    if (!linkedOrder) {
      const { data: latestOrder } = await supabaseAdmin.from('orders')
        .select('stripe_checkout_session_id,paid_at')
        .eq('id', orderId).eq('checkout_flow', 'stripe-hosted').maybeSingle();
      if (latestOrder?.paid_at) return NextResponse.json({ error: 'Your payment has already been submitted.' }, { status: 409 });
      if (!latestOrder?.stripe_checkout_session_id) throw new Error('Could not link the Stripe Checkout Session to the order.');
      const latest = await stripe.checkout.sessions.retrieve(latestOrder.stripe_checkout_session_id);
      if (latest.status !== 'open' || !latest.url || latest.livemode !== (stripeConfig.mode === 'live')) {
        throw new Error('The active Stripe Checkout Session could not be recovered.');
      }
      return NextResponse.json({ url: latest.url, sessionId: latest.id, expiresAt: latest.expires_at }, { headers: { 'Cache-Control': 'private, no-store' } });
    }
    return NextResponse.json({ url: session.url, sessionId: session.id, expiresAt: session.expires_at }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error: unknown) {
    console.error('[Stripe Hosted Error]', error);
    const { status, ...body } = describeStripeError(error);
    return NextResponse.json(body, { status });
  }
}
