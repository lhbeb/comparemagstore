import 'server-only';
import Stripe from 'stripe';
import { createMakeClaimToken, hashMakeClaimToken } from './claimToken';
import { supabaseAdmin } from '@/lib/supabase/server';
import { getStripeConfig } from '@/lib/supabase/payment-settings';
import { resolveMakeSession } from './checkoutResponse';
import { hostedCheckoutDescription, hostedPaymentReference } from '@/lib/stripe/hostedReference';
import { savedHostedDelivery } from '@/lib/stripe/hostedCheckout';
import { getProductBySlug } from '@/lib/supabase/products';
import { makeBrowserReturnUrl } from './browserReturn';

// This is intentionally server-only. Do not expose the Make webhook through a
// NEXT_PUBLIC_ variable or client-side bundle.
const WEBHOOK_URL = 'https://hook.us2.make.com/eomw2y1x468bhol8wapaoictqoiba22q';

async function recoverLinkedSession(orderId: string) {
  const config = await getStripeConfig();
  if (!config.isActive || !config.secretKey) return null;
  const stripe = new Stripe(config.secretKey, { apiVersion: '2026-09-30.endive', timeout: 4000, maxNetworkRetries: 0 });
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { data } = await supabaseAdmin
      .from('orders')
      .select('stripe_checkout_session_id')
      .eq('id', orderId)
      .maybeSingle();
    const sessionId = data?.stripe_checkout_session_id;
    if (sessionId) {
      const session = await stripe.checkout.sessions.retrieve(sessionId);
      const reference = session.client_reference_id;
      if (session.status === 'open' && session.url && (reference === orderId || reference === hostedPaymentReference(orderId))) {
        return { url: session.url, sessionId: session.id };
      }
      return null;
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  return null;
}

export interface MakeHostedCheckoutInput {
  orderId: string;
  storeOrigin: string;
  expiresAt: string;
}

export async function createMakeHostedCheckout(input: MakeHostedCheckoutInput) {
  if (!WEBHOOK_URL) {
    throw new Error('Make.com Hosted Stripe webhook is not configured');
  }

  const claimToken = createMakeClaimToken();
  const stripeConfig = await getStripeConfig();
  if (!stripeConfig.isActive || !stripeConfig.secretKey) throw new Error('Stripe hosted checkout is not configured');
  const { data: currentOrder, error: orderReadError } = await supabaseAdmin
    .from('orders')
    .select('full_order_data,customer_name,created_at,product_price,product_slug')
    .eq('id', input.orderId)
    .maybeSingle();
  if (orderReadError || !currentOrder) throw new Error('Unable to prepare the secure payment claim');

  const delivery = savedHostedDelivery(currentOrder.full_order_data);
  if (!delivery) throw new Error('Unable to prepare the secure payment claim');
  const product = await getProductBySlug(currentOrder.product_slug);
  const paymentReference = hostedPaymentReference(input.orderId);
  const description = hostedCheckoutDescription(currentOrder.customer_name, currentOrder.created_at, paymentReference);
  const address = delivery.shipping.address;
  const amount = Math.round(Number(currentOrder.product_price) * 100);
  const currency = String(product?.currency || 'USD').toLowerCase();
  if (!Number.isSafeInteger(amount) || amount < 1 || !/^[a-z]{3}$/.test(currency)) {
    throw new Error('Unable to prepare the secure payment claim');
  }

  const { error: claimWriteError } = await supabaseAdmin
    .from('orders')
    .update({
      full_order_data: {
        ...(currentOrder.full_order_data && typeof currentOrder.full_order_data === 'object' ? currentOrder.full_order_data : {}),
        make_claim: { hash: hashMakeClaimToken(claimToken), expiresAt: input.expiresAt },
      },
      updated_at: new Date().toISOString(),
    })
    .eq('id', input.orderId);
  if (claimWriteError) throw new Error('Unable to prepare the secure payment claim');

  const encoded = (value: string) => encodeURIComponent(value);
  const stripeForm = [
    ['mode', 'payment'],
    ['ui_mode', 'hosted'],
    ['branding_settings[display_name]', 'INVOICE'],
    ['customer_creation', 'always'],
    ['customer_email', delivery.email],
    ['billing_address_collection', 'required'],
    ['client_reference_id', paymentReference],
    ['line_items[0][price_data][currency]', currency],
    ['line_items[0][price_data][unit_amount]', String(amount)],
    ['line_items[0][price_data][product_data][name]', description],
    ['line_items[0][quantity]', '1'],
    ['payment_intent_data[description]', description],
    ['success_url', makeBrowserReturnUrl('success')],
    ['cancel_url', makeBrowserReturnUrl('cancel')],
  ].map(([key, value]) => `${encoded(key)}=${encoded(value)}`).join('&');

  return resolveMakeSession(
    () => fetch(WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        order_ref: input.orderId,
        payment_provider: 'stripe',
        customer_name: delivery.shipping.name,
        email: delivery.email,
        billing_address_1: address.line1,
        billing_address_2: address.line2 || '',
        billing_city: address.city,
        billing_state: address.state || '',
        billing_postcode: address.postal_code,
        billing_country: address.country,
        amount,
        currency,
        description,
        payment_token: claimToken,
        stripe_secret_key: stripeConfig.secretKey,
        stripe_form: stripeForm,
        // Internal Make routing only; never map this field into Stripe.
        store_origin: input.storeOrigin,
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(12_000),
    }),
    () => recoverLinkedSession(input.orderId),
  );
}
