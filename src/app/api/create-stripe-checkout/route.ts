import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { getStripeConfig } from '@/lib/supabase/payment-settings';
import { getActiveStripeAccountLinkId } from '@/lib/stripe/accountHistory';
import { resolveBaseUrl } from '@/lib/url';
import { ElementsSessionError, prepareElementsSession, preparePreloadedSession } from '@/lib/stripe/elementsSession';
import { checkDurableRateLimit } from '@/lib/rateLimit';
import { getSession } from '@/lib/session';

export async function POST(request: NextRequest) {
  try {
    // Rate limiting per IP. Mobile carriers put many shoppers behind one shared
    // IP (CGNAT), so the limit must leave room for real buyers at peak traffic.
    // Duplicate sessions are already prevented by order-bound idempotency keys.
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 
               request.headers.get('x-real-ip') || 
               'unknown';
    const rateCheck = await checkDurableRateLimit(`create-stripe:${ip}`, 30, 60000);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: 'Too many payment initialization attempts. Please wait a moment.' },
        { 
          status: 429,
          headers: { 'Retry-After': String(rateCheck.retryAfter || 60) }
        }
      );
    }

    const body = await request.json();
    if (typeof body.productSlug !== 'string' || typeof body.checkoutId !== 'string') {
      return NextResponse.json({ error: 'This checkout has been updated. Please reload checkout.' }, { status: 400 });
    }
    
    // Cookies are global to a browser, so they cannot identify a checkout tab.
    // Order/address/Stripe-session validation remains authoritative below.
    if (body.orderId) {
      const session = await getSession();
      
      if (!session) console.warn('⚠️ [Checkout] No browser checkout cookie; validating order directly');
      
      if (session && (session.orderId !== body.orderId || session.productSlug !== body.productSlug)) {
        console.warn(`⚠️ [Checkout] Multiple checkout tabs detected for ${body.productSlug}; using order-bound validation`);
      }
      
    }
    
    const config = await getStripeConfig();
    if (!config.isActive || !config.secretKey) {
      return NextResponse.json({ error: 'Secure payment is temporarily unavailable. Please try again later.' }, { status: 503 });
    }
    const stripe = new Stripe(config.secretKey, { apiVersion: '2026-09-30.endive', timeout: 10000, maxNetworkRetries: 1 });
    const origin = process.env.NODE_ENV === 'development' ? request.nextUrl.origin : resolveBaseUrl();
    // Page-load request: mount the payment form before the delivery address is
    // saved. The session is claimed by the order when the address is saved.
    if (body.preload === true && !body.orderId) {
      const preloaded = await preparePreloadedSession(stripe, { productSlug: body.productSlug, checkoutId: body.checkoutId }, origin);
      return NextResponse.json(preloaded, { headers: { 'Cache-Control': 'no-store' } });
    }
    const stripeAccountLinkId = await getActiveStripeAccountLinkId(config.secretKey, config.mode);
    if (!stripeAccountLinkId) return NextResponse.json({ error: 'Stripe account history is not linked yet. Please retry shortly.' }, { status: 503 });
    const session = await prepareElementsSession(stripe, { ...body, stripeAccountLinkId }, origin);
    return NextResponse.json(session, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof ElementsSessionError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    console.error('[Stripe Checkout] Could not prepare the payment session', {
      type: (error as Stripe.errors.StripeError)?.type,
      code: (error as Stripe.errors.StripeError)?.code,
      message: (error as any)?.message,
      rawType: (error as any)?.rawType,
    });
    return NextResponse.json({ error: 'Secure payment could not connect. Please try again or contact support.' }, { status: 503 });
  }
}
