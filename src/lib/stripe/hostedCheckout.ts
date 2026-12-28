import 'server-only';
import type Stripe from 'stripe';
import { supabaseAdmin } from '@/lib/supabase/server';
import { getCountryName, getRegionCode, normalizeShippingData } from '@/lib/shipping';
import { getStripeOrderForSession, parseOrderData } from './paymentConfirmation';

export function savedHostedDelivery(fullOrderData: unknown) {
  const saved = parseOrderData(parseOrderData(fullOrderData).shippingData);
  const delivery = normalizeShippingData(saved);
  if (!delivery.fullName || !delivery.email || !delivery.streetAddress || !delivery.city ||
      !delivery.zipCode || !delivery.countryCode) return null;

  return {
    email: delivery.email,
    shipping: {
      name: delivery.fullName,
      address: {
        line1: delivery.streetAddress,
        line2: delivery.addressLine2 || undefined,
        city: delivery.city,
        state: getRegionCode(delivery.countryCode, delivery.state),
        postal_code: delivery.zipCode,
        country: delivery.countryCode,
      },
    },
  };
}

// Countries the buyer can pick on checkout.stripe.com.
export const HOSTED_SHIPPING_COUNTRIES: Stripe.Checkout.SessionCreateParams.ShippingAddressCollection.AllowedCountry[] = [
  'US', 'CA', 'GB', 'IE', 'AU', 'NZ',
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IT', 'LV', 'LT', 'LU', 'MT',
  'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'NO', 'CH',
];

const REUSABLE_STATUSES = ['pending_payment', 'expired', 'payment_failed'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface HostedProduct {
  id: string;
  slug: string;
  title: string;
  price: number;
  currency?: string;
  brand?: string;
  images?: string[];
}

/** An unpaid drawer order for this product that can be sent back to Stripe instead of creating a new one. */
export async function findReusableHostedOrder(orderId: unknown, slug: string) {
  if (typeof orderId !== 'string' || !UUID.test(orderId)) return null;
  const { data, error } = await supabaseAdmin.from('orders').select('*')
    .eq('id', orderId).eq('checkout_flow', 'stripe-hosted').eq('product_slug', slug).maybeSingle();
  if (error || !data) return null;
  if (data.paid_at || !REUSABLE_STATUSES.includes(data.status) || savedHostedDelivery(data.full_order_data)) return null;
  return data as Record<string, any>;
}

export async function createHostedOrder(product: HostedProduct, extra: { siteUrl: string; googleAdsAttribution?: unknown }) {
  const { data, error } = await supabaseAdmin.from('orders').insert({
    product_slug: product.slug,
    product_title: product.title,
    product_price: Number(product.price),
    // Filled in from checkout.stripe.com once the buyer pays.
    customer_name: '',
    customer_email: '',
    shipping_address: '',
    shipping_city: '',
    shipping_state: '',
    shipping_zip: '',
    checkout_flow: 'stripe-hosted',
    payment_provider: 'stripe-hosted',
    status: 'pending_payment',
    full_order_data: {
      product: { id: product.id, slug: product.slug, title: product.title, price: product.price, currency: product.currency || 'USD', brand: product.brand, images: product.images?.slice(0, 1) || [] },
      siteUrl: extra.siteUrl,
      googleAdsAttribution: extra.googleAdsAttribution || null,
      source: 'cart-drawer',
    },
    email_sent: false,
    email_error: null,
  }).select('*').single();
  if (error || !data) throw new Error(`Could not save the Stripe Hosted order: ${error?.message || 'no row returned'}`);
  return data as Record<string, any>;
}

/** Copy what the buyer typed on checkout.stripe.com onto the saved order. Safe to call more than once. */
export async function saveHostedCheckoutDetails(session: Stripe.Checkout.Session): Promise<boolean> {
  if (!session.metadata?.payment_reference && session.metadata?.checkout_flow !== 'stripe-hosted') return false;
  const order = await getStripeOrderForSession(session);
  if (!order || order.checkout_flow !== 'stripe-hosted' || order.stripe_checkout_session_id !== session.id) return false;
  // The delivery form is authoritative even when the cardholder has a different billing address.
  if (savedHostedDelivery(order.full_order_data)) return true;
  const orderId = order.id;

  const shipping = session.collected_information?.shipping_details;
  const customer = session.customer_details;
  const address = shipping?.address || customer?.address;
  const name = shipping?.name || customer?.name || '';
  const email = customer?.email || session.customer_email || '';
  if (!email && !address) return false;

  const countryCode = address?.country || '';
  const shippingData = {
    fullName: name,
    email,
    phone: customer?.phone || '',
    streetAddress: address?.line1 || '',
    addressLine2: address?.line2 || '',
    city: address?.city || '',
    state: address?.state || '',
    zipCode: address?.postal_code || '',
    countryCode,
    country: countryCode ? getCountryName(countryCode) : '',
  };

  const fullOrderData = order.full_order_data && typeof order.full_order_data === 'object' ? order.full_order_data : {};

  const { error } = await supabaseAdmin.from('orders').update({
    customer_name: name || email,
    customer_email: email,
    customer_phone: customer?.phone || null,
    shipping_address: shippingData.streetAddress,
    shipping_address_line_2: shippingData.addressLine2 || null,
    shipping_city: shippingData.city,
    shipping_state: shippingData.state,
    shipping_zip: shippingData.zipCode,
    shipping_country: shippingData.country || null,
    shipping_country_code: countryCode || null,
    full_order_data: { ...fullOrderData, shippingData, stripeSessionId: session.id },
    updated_at: new Date().toISOString(),
  }).eq('id', orderId).eq('checkout_flow', 'stripe-hosted').eq('stripe_checkout_session_id', session.id);
  if (error) throw new Error(`Could not save Stripe Hosted delivery details: ${error.message}`);
  return true;
}

/** For events that only carry the PaymentIntent (payment_intent.succeeded): find its session, then save the details. */
export async function saveHostedCheckoutDetailsForPayment(stripe: Stripe, payment: Stripe.PaymentIntent, session?: Stripe.Checkout.Session) {
  if (!payment.metadata?.payment_reference && payment.metadata?.checkout_flow !== 'stripe-hosted') return session;
  let linked = session;
  if (!linked) {
    const sessions = await stripe.checkout.sessions.list({ payment_intent: payment.id, limit: 1 });
    linked = sessions.data[0];
  }
  if (linked) await saveHostedCheckoutDetails(linked);
  return linked;
}
