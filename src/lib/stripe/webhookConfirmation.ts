import 'server-only';
import type Stripe from 'stripe';
import { confirmStripePayment, findStripeOrderForPayment, getStripeOrder, getStripeOrderForSession } from './paymentConfirmation';
import { sendMetaServerPurchase } from '@/lib/meta-pixel-server';
import { saveHostedCheckoutDetailsForPayment } from './hostedCheckout';

const defaultEffects = { confirm: confirmStripePayment, findOrder: findStripeOrderForPayment, getOrder: getStripeOrder };

export async function confirmStripeWebhookPayment(
  stripe: Stripe,
  paymentIntentId: string,
  session?: Stripe.Checkout.Session,
  effects = defaultEffects,
) {
  const payment = await stripe.paymentIntents.retrieve(paymentIntentId);
  // Stripe Hosted: copy the delivery details typed on checkout.stripe.com onto the order
  // before it is marked paid, so the paid notification carries the address.
  if ((payment.metadata?.payment_reference || payment.metadata?.checkout_flow === 'stripe-hosted') && payment.status === 'succeeded') {
    session = await saveHostedCheckoutDetailsForPayment(stripe, payment, session);
  }
  const orderId = payment.metadata?.order_id || session?.metadata?.order_id || session?.client_reference_id;
  let order = session?.metadata?.payment_reference ? await getStripeOrderForSession(session) : orderId ? await effects.getOrder(orderId) : null;
  let linkedSession = session;
  if (!order) {
    // Sessions create their PaymentIntent at confirmation. The order reference
    // can therefore exist only on the Session when this event arrives first.
    const found = await effects.findOrder(stripe, payment);
    order = found?.order || null;
    linkedSession = linkedSession || found?.session;
  }
  if (!order) {
    if (orderId || payment.metadata?.payment_reference || payment.metadata?.checkout_flow === 'stripe') {
      throw new Error('The Stripe payment references an order that is not yet available; retry required');
    }
    console.warn('[Stripe Webhook] Payment has no saved CompareMag order:', payment.id);
    return null;
  }
  const result = await effects.confirm(order, payment, linkedSession);
  if (result.status === 'mismatch') {
    throw new Error(`Stripe payment rejected for order ${order.id}: ${result.reason}`);
  }
  if (result.status === 'paid') {
    // Server-side Meta Purchase: still counts when the buyer never reaches
    // /thankyou or blocks the pixel. event_id = order id, the same id the
    // browser pixel uses, so Meta deduplicates the two.
    // Tracking must never fail or delay payment confirmation.
    try {
      await sendMetaServerPurchase({
        orderId: result.order.id,
        value: Number(payment.amount_received || 0) / 100,
        currency: String(payment.currency || 'usd').toUpperCase(),
        contentIds: [result.order.product_slug],
        contentName: result.order.product_title || undefined,
        email: result.order.customer_email || undefined,
      });
    } catch (error) {
      console.error('[Meta CAPI] Server Purchase failed:', error);
    }
  }
  if (result.status === 'paid' && !result.notificationSent) {
    throw new Error(`Order ${order.id} is paid but its admin notification needs retry`);
  }
  return result;
}
