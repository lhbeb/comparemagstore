import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { getOrderById, updateOrderStripeStatus } from '@/lib/supabase/orders';
import { getProductBySlug } from '@/lib/supabase/products';
import { getStripeConfig } from '@/lib/supabase/payment-settings';
import { resolveBaseUrl } from '@/lib/url';
import { verifyMakeClaimToken } from '@/lib/make/claimToken';
import { savedHostedDelivery } from '@/lib/stripe/hostedCheckout';
import { supabaseAdmin } from '@/lib/supabase/server';
import { hostedCheckoutDescription, hostedPaymentReference, hostedReturnUrls } from '@/lib/stripe/hostedReference';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const orderId = typeof body?.order_ref === 'string' ? body.order_ref : '';
    const token = typeof body?.payment_token === 'string' ? body.payment_token : '';
    if (!orderId || !token) {
      return NextResponse.json({ success: false, error: 'Invalid or expired checkout claim.' }, { status: 401 });
    }

    const [config, order] = await Promise.all([
      getStripeConfig(),
      getOrderById(orderId),
    ]);
    const claim = order?.full_order_data?.make_claim;
    if (!order || order.checkout_flow !== 'stripe-hosted' || !verifyMakeClaimToken(token, claim)) {
      return NextResponse.json({ success: false, error: 'Invalid or expired checkout claim.' }, { status: 401 });
    }
    const product = await getProductBySlug(order.product_slug);
    if (!config.isActive || !config.secretKey || !product) {
      return NextResponse.json({ success: false, error: 'Checkout is unavailable.' }, { status: 503 });
    }
    if (order.status === 'paid') return NextResponse.json({ success: false, error: 'Order is already paid.' }, { status: 409 });
    if (order.stripe_checkout_session_id) {
      return NextResponse.json({ success: false, error: 'Checkout session already exists.' }, { status: 409 });
    }

    const stripe = new Stripe(config.secretKey, { apiVersion: '2026-09-30.endive', timeout: 10000, maxNetworkRetries: 1 });
    const paymentReference = hostedPaymentReference(order.id);
    const paymentDescription = hostedCheckoutDescription(order.customer_name, order.created_at, paymentReference);
    const metadata = { payment_reference: paymentReference };
    const delivery = savedHostedDelivery(order.full_order_data);
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      branding_settings: { display_name: 'INVOICE' },
      line_items: [{
        price_data: {
          currency: (product.currency || 'USD').toLowerCase(),
          product_data: {
            name: paymentDescription,
          },
          unit_amount: Math.round(Number(product.price) * 100),
        },
        quantity: 1,
      }],
      ...(delivery
        ? { customer_email: delivery.email }
        : { shipping_address_collection: { allowed_countries: ['US', 'CA', 'GB', 'IE', 'AU', 'FR', 'DE', 'ES', 'IT'] } }),
      client_reference_id: paymentReference,
      ...hostedReturnUrls(resolveBaseUrl()),
      payment_intent_data: { description: paymentDescription, metadata, ...(delivery && { shipping: delivery.shipping }) },
      metadata,
      expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
    });
    if (!session.url) throw new Error('Stripe did not return a hosted Checkout URL');
    const linked = await updateOrderStripeStatus(orderId, {
      stripe_checkout_session_id: session.id,
      status: 'pending_payment',
      checkout_expires_at: new Date((session.expires_at || Math.floor(Date.now() / 1000) + 1860) * 1000).toISOString(),
    });
    if (!linked) throw new Error('Failed to link Stripe session to order');
    await supabaseAdmin.from('orders').update({
      full_order_data: { ...(order.full_order_data || {}), make_claim: null },
      updated_at: new Date().toISOString(),
    }).eq('id', orderId);
    return NextResponse.json({ success: true, payment_page_url: session.url, session_id: session.id });
  } catch (error) {
    console.error('[Make Stripe claim]', error);
    return NextResponse.json({ success: false, error: 'Unable to create the hosted checkout session.' }, { status: 502 });
  }
}
