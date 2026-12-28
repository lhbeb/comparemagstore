import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { getProductBySlug } from '@/lib/supabase/products';
import { getStripeConfig } from '@/lib/supabase/payment-settings';
import { formatCompareMagGmcId } from '@/lib/conditions';
import { confirmStripePayment, getStripeOrderForSession } from '@/lib/stripe/paymentConfirmation';
import { supabaseAdmin } from '@/lib/supabase/server';
import { checkDurableRateLimit } from '@/lib/rateLimit';
import { saveHostedCheckoutDetails } from '@/lib/stripe/hostedCheckout';

export async function POST(request: NextRequest) {
  try {
    // MEDIUM-5: Rate limiting (10 requests per minute per IP)
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 
               request.headers.get('x-real-ip') || 
               'unknown';
    const rateCheck = await checkDurableRateLimit(`verify-payment:${ip}`, 10, 60000);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: 'Rate limit exceeded' },
        { 
          status: 429,
          headers: { 'Retry-After': String(rateCheck.retryAfter || 60) }
        }
      );
    }
    
    const stripeConfig = await getStripeConfig();
    if (!stripeConfig.isActive || !stripeConfig.secretKey) {
      return NextResponse.json({ error: 'Secure payment is temporarily unavailable.' }, { status: 503 });
    }
    let stripe = new Stripe(stripeConfig.secretKey, { apiVersion: '2026-09-30.endive', timeout: 10000, maxNetworkRetries: 1 });
    const { sessionId } = await request.json();
    if (!sessionId) return NextResponse.json({ error: 'Missing session ID' }, { status: 400 });

    const session: Stripe.Checkout.Session = await stripe.checkout.sessions.retrieve(sessionId);
    if (session.payment_status !== 'paid') {
      return NextResponse.json({ status: 'pending', message: 'Payment not completed or still processing' });
    }

    if (session.metadata?.payment_reference || session.metadata?.checkout_flow === 'stripe-hosted') await saveHostedCheckoutDetails(session);

    let order = await getStripeOrderForSession(session);
    if (!order && !session.metadata?.payment_reference) {
      const { data: matchedOrder } = await supabaseAdmin
        .from('orders')
        .select('*')
        .eq('stripe_checkout_session_id', session.id)
        .in('checkout_flow', ['stripe', 'stripe-hosted'])
        .maybeSingle();
      if (matchedOrder) {
        order = matchedOrder;
      }
    }
    if (!order) return NextResponse.json({ error: 'Order not found for this payment session' }, { status: 404 });
    if (!['stripe', 'stripe-hosted'].includes(order.checkout_flow)) {
      return NextResponse.json({ error: 'Payment session does not match this order' }, { status: 400 });
    }

    let productGmcId: string | null = null;
    try {
      const product = await getProductBySlug(order.product_slug);
      if (product) productGmcId = formatCompareMagGmcId(product);
    } catch (error) {
      console.warn('[Payment Verification] Could not resolve Merchant Center product ID:', error);
    }

    const paymentIntentId = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id;
    if (!paymentIntentId) return NextResponse.json({ status: 'pending' });
    const payment = await stripe.paymentIntents.retrieve(paymentIntentId);
    const confirmation = await confirmStripePayment(order, payment, session);
    if (confirmation.status === 'mismatch') return NextResponse.json({ error: confirmation.reason }, { status: 400 });
    if (confirmation.status !== 'paid') return NextResponse.json({ status: 'pending' });
    order = confirmation.order;

    return NextResponse.json({
      status: 'paid',
      orderId: order.id,
      productSlug: order.product_slug,
      productGmcId,
      productTitle: order.product_title || null,
      sessionId: session.id,
      amount: session.amount_total,
      currency: session.currency,
      customerEmail: session.customer_details?.email || session.customer_email || null,
    }, { headers: { 'Cache-Control': 'no-store, max-age=0' } });
  } catch (error: any) {
    console.error('[Payment Verification] Error:', error);
    return NextResponse.json({ error: 'Unable to verify payment. Please contact support if you completed a payment.' }, { status: 500 });
  }
}
