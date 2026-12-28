import { NextRequest, NextResponse } from 'next/server';
import { getProductBySlug } from '@/lib/supabase/products';
import { getStripeConfig } from '@/lib/supabase/payment-settings';
import { updateOrderStripeStatus } from '@/lib/supabase/orders';
import { resolveBaseUrl } from '@/lib/url';
import { sanitizeGoogleAdsAttribution } from '@/lib/googleAdsAttribution';
import { createHostedOrder, findReusableHostedOrder } from '@/lib/stripe/hostedCheckout';
import { createMakeHostedCheckout } from '@/lib/make/hostedCheckout';

export const dynamic = 'force-dynamic';

const SESSION_MINUTES = 60;

/**
 * POST /api/stripe-hosted/quick-checkout
 * Cart drawer "Checkout" for Stripe Hosted products: saves the order and returns a
 * checkout.stripe.com URL. Stripe collects email, name and delivery address.
 * The hosted description uses the gateway's "Customer" fallback until a name is known.
 *
 * Body: { slug: string, orderId?: string, googleAdsAttribution?: object }
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const slug = typeof body.slug === 'string' ? body.slug.trim() : '';
    if (!slug) return NextResponse.json({ error: 'Your cart is empty. Please add the product again.' }, { status: 400 });

    const stripeConfig = await getStripeConfig();
    if (!stripeConfig.isActive || !stripeConfig.secretKey) {
      return NextResponse.json({ error: 'Secure payment is temporarily unavailable. Please try again in a few minutes.' }, { status: 503 });
    }
    const product = await getProductBySlug(slug);
    if (!product) return NextResponse.json({ error: 'This product is no longer available.' }, { status: 404 });
    if (product.checkoutFlow !== 'stripe-hosted') {
      return NextResponse.json({ error: 'This product uses a different checkout. Please refresh the page.' }, { status: 409 });
    }
    if (product.inStock === false) return NextResponse.json({ error: 'Sorry, this item just sold out.' }, { status: 409 });
    const unitAmount = Math.round(Number(product.price) * 100);
    if (!Number.isSafeInteger(unitAmount) || unitAmount <= 0) {
      return NextResponse.json({ error: 'This product can’t be bought right now. Please contact us.' }, { status: 409 });
    }

    const googleAdsAttribution = sanitizeGoogleAdsAttribution(body.googleAdsAttribution);

    // Same tab, same product, not paid yet (Back from Stripe, double tap, retry): reuse the order.
    let order = await findReusableHostedOrder(body.orderId, product.slug);
    if (order && Math.round(Number(order.product_price) * 100) !== unitAmount) order = null; // price changed since
    const origin = process.env.NODE_ENV === 'development' ? request.nextUrl.origin : resolveBaseUrl();
    if (!order) order = await createHostedOrder(product, { siteUrl: origin, googleAdsAttribution });

    const orderId: string = order.id;
    const expiresAt = new Date(Date.now() + SESSION_MINUTES * 60 * 1000);
    const session = await createMakeHostedCheckout({
      orderId,
      storeOrigin: origin,
      expiresAt: expiresAt.toISOString(),
    });

    const linked = await updateOrderStripeStatus(orderId, {
      stripe_checkout_session_id: session.sessionId,
      status: 'pending_payment',
      checkout_expires_at: expiresAt.toISOString(),
    });
    if (!linked) throw new Error('Failed to link the Stripe session to the order');

    return NextResponse.json({ url: session.url, orderId, sessionId: session.sessionId }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[Stripe Hosted quick checkout]', error);
    const message = error instanceof Error ? error.message : '';
    const retryable = message.includes('connect') || message.includes('temporarily') || message.includes('Make');
    return NextResponse.json({
      error: retryable
        ? 'The secure payment page didn’t open. Please tap Checkout again.'
        : 'We couldn’t open the secure payment page. Please try again, or email contact@comparemag.com and we’ll help you finish your order.',
    }, { status: retryable ? 503 : 500 });
  }
}
