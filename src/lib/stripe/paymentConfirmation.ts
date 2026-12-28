import 'server-only';
import type Stripe from 'stripe';
import { supabaseAdmin } from '@/lib/supabase/server';
import { sendStripePaymentSuccessNotification } from '@/lib/email/sender';
import { getRegionCode, type ShippingData } from '@/lib/shipping';
import { hostedPaymentReference } from './hostedReference';

export const STRIPE_ORDER_FLOWS = ['stripe', 'stripe-hosted'];
const UNPAID_ORDER_STATUSES = ['pending_payment', 'pending', 'payment_failed', 'expired'];
const FINAL_PAYMENT_STATUSES = ['refunded', 'partially_refunded', 'disputed', 'dispute_lost', 'dispute_won'];

function hasConfirmedPayment(order: StripeOrder): boolean {
  return Boolean(order.paid_at) || order.status === 'paid' ||
    ['shipped', 'delivered', 'fulfilled', 'completed', 'refunded'].includes(order.status) ||
    ['succeeded', ...FINAL_PAYMENT_STATUSES].includes(order.stripe_payment_status);
}

export interface StripeOrder {
  id: string;
  checkout_flow: string;
  product_slug: string;
  product_price: number | string;
  status: string;
  stripe_payment_intent_id?: string | null;
  stripe_checkout_session_id?: string | null;
  full_order_data?: unknown;
  paid_at?: string | null;
  email_sent?: boolean;
  [key: string]: any;
}

// MEDIUM-6: Retry logic with exponential backoff for Supabase operations
async function withRetry<T>(fn: () => Promise<T>, maxRetries = 3): Promise<T> {
  let lastError: Error | null = null;
  
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      
      // Check if error is transient
      const errorMessage = lastError.message.toLowerCase();
      const isTransient = errorMessage.includes('timeout') || 
                          errorMessage.includes('503') ||
                          errorMessage.includes('econnrefused') ||
                          errorMessage.includes('enotfound') ||
                          errorMessage.includes('network');
      
      // If not transient or this was the last attempt, throw
      if (!isTransient || attempt === maxRetries) {
        throw lastError;
      }
      
      // Exponential backoff: 1s, 2s, 4s
      const backoffMs = Math.pow(2, attempt) * 1000;
      await new Promise(resolve => setTimeout(resolve, backoffMs));
    }
  }
  
  throw lastError || new Error('Retry failed');
}


export function parseOrderData(value: unknown): Record<string, any> {
  if (value && typeof value === 'object') return value as Record<string, any>;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === 'object') return parsed;
    } catch { /* Older orders may contain malformed snapshots. */ }
  }
  return {};
}

export function matchesSavedStripeAddress(order: StripeOrder, shipping: ShippingData): boolean {
  const saved = parseOrderData(parseOrderData(order.full_order_data).shippingData);
  const clean = (value: unknown) => String(value || '').trim();
  const countryCode = clean(shipping.countryCode || order.shipping_country_code || saved.countryCode || 'US').toUpperCase();

  const isStateMatch = (a: unknown, b: unknown) => {
    const sA = clean(a);
    const sB = clean(b);
    if (!sA || !sB) return false;
    if (sA.toLowerCase() === sB.toLowerCase()) return true;
    const rA = getRegionCode(countryCode, sA);
    const rB = getRegionCode(countryCode, sB);
    return Boolean(rA && rB && rA.toUpperCase() === rB.toUpperCase());
  };

  const isZipMatch = (a: unknown, b: unknown) => {
    const zA = clean(a);
    const zB = clean(b);
    if (!zA || !zB) return false;
    if (zA.toLowerCase() === zB.toLowerCase()) return true;
    return zA.slice(0, 5) === zB.slice(0, 5);
  };

  const nameMatch = clean(order.customer_name).toLowerCase() === clean(shipping.fullName).toLowerCase();
  const streetMatch = clean(order.shipping_address).toLowerCase() === clean(shipping.streetAddress).toLowerCase();
  const cityMatch = clean(order.shipping_city).toLowerCase() === clean(shipping.city).toLowerCase();
  const emailMatch = clean(order.customer_email).toLowerCase() === clean(shipping.email).toLowerCase();
  const aptMatch = clean(order.shipping_address_line_2 || saved.addressLine2).toLowerCase() === clean(shipping.addressLine2).toLowerCase();
  const countryMatch = clean(order.shipping_country_code || saved.countryCode || 'US').toUpperCase() === countryCode;

  return nameMatch && streetMatch && cityMatch && isStateMatch(order.shipping_state, shipping.state) &&
    isZipMatch(order.shipping_zip, shipping.zipCode) && aptMatch && emailMatch && countryMatch;
}

function intentId(session: Stripe.Checkout.Session): string | undefined {
  return typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id;
}

export type PaymentCheck = { status: 'paid' | 'pending' } | { status: 'mismatch'; reason: string };

export function validateStripePayment(
  order: StripeOrder,
  payment: Stripe.PaymentIntent,
  session?: Stripe.Checkout.Session,
): PaymentCheck {
  if (!STRIPE_ORDER_FLOWS.includes(order.checkout_flow)) {
    return { status: 'mismatch', reason: 'Order is assigned to another payment provider' };
  }
  const reference = hostedPaymentReference(order.id);
  if ([payment.metadata?.payment_reference, session?.metadata?.payment_reference].some(
    value => value && (order.checkout_flow !== 'stripe-hosted' || value !== reference),
  ) || (session?.metadata?.payment_reference && session.client_reference_id !== reference)) {
    return { status: 'mismatch', reason: 'Stripe payment reference does not match the saved order' };
  }
  if (payment.metadata?.order_id && payment.metadata.order_id !== order.id) {
    return { status: 'mismatch', reason: 'Stripe order reference does not match' };
  }
  if (payment.metadata?.product_slug && payment.metadata.product_slug !== order.product_slug) {
    return { status: 'mismatch', reason: 'Stripe product reference does not match' };
  }
  if (payment.metadata?.checkout_flow && payment.metadata.checkout_flow !== order.checkout_flow) {
    return { status: 'mismatch', reason: 'Stripe checkout flow does not match' };
  }
  if (session && (intentId(session) !== payment.id ||
    (session.metadata?.order_id && session.metadata.order_id !== order.id) ||
    (session.metadata?.product_slug && session.metadata.product_slug !== order.product_slug))) {
    return { status: 'mismatch', reason: 'Stripe Checkout Session does not match the payment and order' };
  }

  const metadataMatch = payment.metadata?.order_id === order.id &&
    payment.metadata?.product_slug === order.product_slug &&
    payment.metadata?.checkout_flow === order.checkout_flow;
  const sessionMatch = session && intentId(session) === payment.id &&
    (session.metadata?.order_id === order.id || session.client_reference_id === order.id ||
      (session.metadata?.payment_reference === reference && order.stripe_checkout_session_id === session.id)) &&
    (!session.metadata?.product_slug || session.metadata.product_slug === order.product_slug) &&
    (order.stripe_checkout_session_id === session.id || session.metadata?.product_slug === order.product_slug);
  if (order.stripe_payment_intent_id !== payment.id && !metadataMatch && !sessionMatch) {
    return { status: 'mismatch', reason: 'Payment is not linked to this saved order' };
  }
  if (hasConfirmedPayment(order) && order.stripe_payment_intent_id && order.stripe_payment_intent_id !== payment.id) {
    return { status: 'mismatch', reason: 'A different payment already paid this order; review for a duplicate charge' };
  }

  const product = parseOrderData(parseOrderData(order.full_order_data).product);
  const amount = Math.round(Number(order.product_price) * 100);
  const currency = String(product.currency || 'USD').toLowerCase();
  if (!Number.isSafeInteger(amount) || amount <= 0 || payment.amount !== amount || payment.currency !== currency) {
    return { status: 'mismatch', reason: 'Stripe amount or currency does not match the saved order total' };
  }
  if (payment.status !== 'succeeded') return { status: 'pending' };
  if (payment.amount_received !== amount) {
    return { status: 'mismatch', reason: 'Stripe has not received the complete order total' };
  }
  return { status: 'paid' };
}

interface ConfirmationEffects {
  markPaid: (order: StripeOrder, payment: Stripe.PaymentIntent, session?: Stripe.Checkout.Session) => Promise<StripeOrder>;
  sendInitialEmail?: (order: StripeOrder) => Promise<{ success: boolean; error?: string }>;
  notifyPaid: typeof sendStripePaymentSuccessNotification;
}

export async function persistVerifiedStripePayment(
  order: StripeOrder, payment: Stripe.PaymentIntent, session?: Stripe.Checkout.Session,
  database = supabaseAdmin,
): Promise<StripeOrder> {
  let current = order;
  for (let attempt = 0; attempt < 3; attempt++) {
    const check = validateStripePayment(current, payment, session);
    if (check.status !== 'paid') throw new Error(check.status === 'mismatch' ? check.reason : 'Payment is not complete');
    let query = database.from('orders').update({
        // A delayed success event must not undo fulfillment, cancellation, refunds or disputes.
        status: !current.status || UNPAID_ORDER_STATUSES.includes(current.status) ? 'paid' : current.status,
        is_converted: true,
        stripe_payment_intent_id: payment.id,
        ...(session ? { stripe_checkout_session_id: session.id } : {}),
        stripe_payment_status: FINAL_PAYMENT_STATUSES.includes(current.stripe_payment_status)
          ? current.stripe_payment_status : 'succeeded',
        paid_at: current.paid_at || new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }).eq('id', current.id).in('checkout_flow', STRIPE_ORDER_FLOWS);
    // Compare-and-set all lifecycle fields read above. If another event or admin
    // updates them, reread and validate before applying this payment.
    for (const field of ['status', 'stripe_payment_intent_id', 'stripe_payment_status', 'paid_at', 'stripe_checkout_session_id']) {
      query = current[field] == null ? query.is(field, null) : query.eq(field, current[field]);
    }
    const { data } = await withRetry(async () => {
      const result = await query.select('*').maybeSingle();
      if (result.error) throw new Error(`Could not persist the verified Stripe payment: ${result.error.message}`);
      return result;
    });
    if (data) return data as StripeOrder;
    const { data: latest, error } = await database.from('orders').select('*')
      .eq('id', current.id).in('checkout_flow', STRIPE_ORDER_FLOWS).maybeSingle();
    if (error || !latest) throw new Error('Could not reread the saved Stripe order');
    current = latest as StripeOrder;
  }
  throw new Error('Stripe order changed during confirmation; retry required');
}

const defaultEffects: ConfirmationEffects = {
  markPaid: persistVerifiedStripePayment,
  notifyPaid: sendStripePaymentSuccessNotification,
};

export async function confirmStripePayment(
  order: StripeOrder,
  payment: Stripe.PaymentIntent,
  session?: Stripe.Checkout.Session,
  effects: ConfirmationEffects = defaultEffects,
  options: { notify?: boolean } = {},
) {
  const check = validateStripePayment(order, payment, session);
  if (check.status !== 'paid') return { ...check, order, notificationSent: false };

  const paidOrder = hasConfirmedPayment(order) && order.stripe_payment_intent_id === payment.id && order.is_converted
    ? order : await effects.markPaid(order, payment, session);
  if (options.notify === false) {
    return { status: 'paid' as const, order: paidOrder, notificationSent: paidOrder.stripe_payment_notification_status === 'sent' };
  }
  // Payment confirmation is independently claimed and retried. A missing or
  // delayed address email must never suppress the successful-payment notice.
  const notification = await effects.notifyPaid(paidOrder, {
    paymentIntentId: payment.id,
    amount: payment.amount_received,
    currency: payment.currency,
    paidAt: paidOrder.paid_at || new Date().toISOString(),
  });
  if (!notification.success) console.error('[Stripe Confirmation] Payment email needs retry:', paidOrder.id);
  return {
    status: 'paid' as const, order: paidOrder,
    notificationSent: notification.success && (!notification.skipped || paidOrder.stripe_payment_notification_status === 'sent'),
  };
}

export async function getStripeOrder(orderId: string): Promise<StripeOrder | null> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId)) return null;
  const { data, error } = await supabaseAdmin.from('orders').select('*')
    .eq('id', orderId).in('checkout_flow', STRIPE_ORDER_FLOWS).maybeSingle();
  if (error) throw new Error('Could not read the saved Stripe order');
  return data as StripeOrder | null;
}

export async function findStripeOrderForPayment(stripe: Stripe, payment: Stripe.PaymentIntent) {
  if (payment.metadata?.order_id) {
    const order = await getStripeOrder(payment.metadata.order_id);
    if (order) return { order, session: undefined as Stripe.Checkout.Session | undefined };
  }
  const { data, error } = await supabaseAdmin.from('orders').select('*')
    .eq('stripe_payment_intent_id', payment.id).in('checkout_flow', STRIPE_ORDER_FLOWS).limit(1).maybeSingle();
  if (error) throw new Error('Could not look up the Stripe payment reference');
  if (data) return { order: data as StripeOrder, session: undefined as Stripe.Checkout.Session | undefined };

  // Older Checkout Sessions did not copy order metadata onto their PaymentIntent.
  for await (const session of stripe.checkout.sessions.list({ payment_intent: payment.id, limit: 100 })) {
    const order = await getStripeOrderForSession(session);
    if (order) return { order, session };
  }
  return null;
}

export async function getStripeOrderForSession(session: Stripe.Checkout.Session): Promise<StripeOrder | null> {
  const reference = session.metadata?.payment_reference;
  if (!reference) return getStripeOrder(session.metadata?.order_id || session.client_reference_id || '');
  const { data, error } = await supabaseAdmin.from('orders').select('*')
    .eq('stripe_checkout_session_id', session.id).eq('checkout_flow', 'stripe-hosted').maybeSingle();
  if (error) throw new Error('Could not look up the hosted Checkout Session');
  if (!data || reference !== session.client_reference_id || reference !== hostedPaymentReference(data.id)) return null;
  return data as StripeOrder;
}

export async function recordStripeUnpaidEvent(
  orderId: string,
  status: 'expired' | 'payment_failed',
  reference: { sessionId?: string; paymentIntentId?: string },
  database = supabaseAdmin,
) {
  if (!reference.sessionId && !reference.paymentIntentId) throw new Error('Stripe lifecycle event has no payment reference');
  let query = database.from('orders').update({
    status,
    ...(status === 'payment_failed' ? { stripe_payment_status: 'failed' } : {}),
    updated_at: new Date().toISOString(),
  }).eq('id', orderId).in('checkout_flow', STRIPE_ORDER_FLOWS)
    .in('status', UNPAID_ORDER_STATUSES).is('paid_at', null)
    .or('stripe_payment_status.is.null,stripe_payment_status.not.in.(succeeded,refunded,partially_refunded,disputed,dispute_lost,dispute_won)');
  if (reference.sessionId) query = query.eq('stripe_checkout_session_id', reference.sessionId);
  if (reference.paymentIntentId) query = query.eq('stripe_payment_intent_id', reference.paymentIntentId);
  const { data, error } = await query.select('id').maybeSingle();
  if (error) throw new Error('Could not persist Stripe checkout lifecycle event');
  // No matching row means a newer attempt or confirmed payment already won.
  return Boolean(data);
}

export async function inspectSavedStripeOrder(stripe: Stripe, order: StripeOrder, notify = true) {
  if (order.stripe_checkout_session_id) {
    const session = await stripe.checkout.sessions.retrieve(order.stripe_checkout_session_id);
    const id = intentId(session);
    if (!id) return { status: 'pending' as const, order, notificationSent: false };
    const payment = await stripe.paymentIntents.retrieve(id);
    return confirmStripePayment(order, payment, session, undefined, { notify });
  }
  if (!order.stripe_payment_intent_id) return { status: 'pending' as const, order, notificationSent: false };
  const payment = await stripe.paymentIntents.retrieve(order.stripe_payment_intent_id);
  return confirmStripePayment(order, payment, undefined, undefined, { notify });
}
