import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { headers } from 'next/headers';
import { updateOrderStripeStatus } from '@/lib/supabase/orders';
import { getStripeConfig } from '@/lib/supabase/payment-settings';
import { confirmStripeWebhookPayment } from '@/lib/stripe/webhookConfirmation';
import { getStripeWebhookSecret } from '@/lib/stripe/webhookConfig';
import { STRIPE_WEBHOOK_API_VERSION } from '@/lib/stripe/webhook-events.mjs';
import { claimStripeWebhookEvent, finishStripeWebhookEvent } from '@/lib/stripe/webhookEvents';
import { findStripeOrderForPayment, getStripeOrder, getStripeOrderForSession, recordStripeUnpaidEvent } from '@/lib/stripe/paymentConfirmation';

// Stripe initialization deferred to handler to avoid build-time crashes
export async function POST(request: NextRequest) {
    let claimedEventId: string | null = null;
    try {
        // Initialize Stripe inside handler to defer until runtime (avoids Vercel build crash)
        const stripeConfig = await getStripeConfig();
        if (!stripeConfig.isActive || !stripeConfig.secretKey) {
            return NextResponse.json({ error: 'Stripe is not configured' }, { status: 503 });
        }
        const stripe = new Stripe(stripeConfig.secretKey, {
            apiVersion: STRIPE_WEBHOOK_API_VERSION as any,
            timeout: 10000,
            maxNetworkRetries: 1,
        });

        const body = await request.text();
        const headersList = await headers();
        const signature = headersList.get('stripe-signature');

        if (!signature) {
            console.error('[Stripe Webhook] No signature found');
            return NextResponse.json({ error: 'No signature' }, { status: 400 });
        }

        // Verify webhook signature
        let event: Stripe.Event;
        const webhookSecret = await getStripeWebhookSecret(stripeConfig);
        if (!webhookSecret) {
            console.error('[Stripe Webhook] No signing secret is configured for the active Stripe account');
            return NextResponse.json({ error: 'Webhook is not configured' }, { status: 503 });
        }
        try {
            event = stripe.webhooks.constructEvent(body, signature, webhookSecret);
        } catch {
            console.error('[Stripe Webhook] Signature verification failed');
            return NextResponse.json(
                { error: 'Webhook signature verification failed' },
                { status: 400 }
            );
        }

        const claimed = await claimStripeWebhookEvent(event.id, event.type);
        if (!claimed) {
            return NextResponse.json({ received: true, duplicate: true });
        }
        claimedEventId = event.id;

        console.log('[Stripe Webhook] Event received:', event.type);

        // Handle different event types
        switch (event.type) {
            case 'checkout.session.completed':
                await handleCheckoutCompleted(stripe, event.data.object as Stripe.Checkout.Session);
                break;

            case 'checkout.session.expired':
                await handleCheckoutExpired(event.data.object as Stripe.Checkout.Session);
                break;

            case 'checkout.session.async_payment_succeeded':
                await handleAsyncPaymentSucceeded(stripe, event.data.object as Stripe.Checkout.Session);
                break;

            case 'checkout.session.async_payment_failed':
                await handleAsyncPaymentFailed(event.data.object as Stripe.Checkout.Session);
                break;

            case 'payment_intent.succeeded':
                const intent = event.data.object as Stripe.PaymentIntent;
                console.log('[Stripe Webhook] Payment succeeded:', intent.id);
                await confirmStripeWebhookPayment(stripe, intent.id);
                break;

            case 'payment_intent.payment_failed':
                await handlePaymentFailed(stripe, event.data.object as Stripe.PaymentIntent);
                break;

            case 'charge.refunded':
                await handleChargeRefunded(stripe, event.data.object as Stripe.Charge);
                break;

            case 'charge.dispute.created':
                await handleChargeDispute(stripe, event.data.object as Stripe.Dispute, 'disputed');
                break;

            case 'charge.dispute.closed':
                await handleChargeDispute(stripe, event.data.object as Stripe.Dispute,
                    (event.data.object as Stripe.Dispute).status === 'lost' ? 'dispute_lost' : 'dispute_won');
                break;

            default:
                console.log('[Stripe Webhook] Unhandled event type:', event.type);
        }

        await finishStripeWebhookEvent(event.id, 'processed');

        return NextResponse.json({ received: true });
    } catch (error) {
        if (claimedEventId) {
            try {
                await finishStripeWebhookEvent(claimedEventId, 'failed', error instanceof Error ? error.message : 'Webhook processing failed');
            } catch {
                console.error('[Stripe Webhook] Could not persist failed delivery; Stripe must retry');
            }
        }
        console.error('[Stripe Webhook] Error processing webhook:', error);
        return NextResponse.json(
            { error: 'Webhook processing failed' },
            { status: 500 }
        );
    }
}

// Handle successful checkout completion
async function handleCheckoutCompleted(stripe: Stripe, session: Stripe.Checkout.Session) {
    console.log('[Stripe Webhook] Checkout completed:', session.id);
    
    if (session.payment_status !== 'paid') return;
    const paymentIntentId = typeof session.payment_intent === 'string'
        ? session.payment_intent
        : session.payment_intent?.id;
    if (!paymentIntentId) {
        console.warn('[Stripe Webhook] Completed session has no PaymentIntent:', session.id);
        return;
    }
    await confirmStripeWebhookPayment(stripe, paymentIntentId, session);
}

// Handle expired checkout sessions
async function handleCheckoutExpired(session: Stripe.Checkout.Session) {
    console.log('[Stripe Webhook] ✅ Checkout session EXPIRED:', session.id);
    
    const orderId = session.metadata?.order_id || (await getStripeOrderForSession(session))?.id;
    if (orderId) {
        await recordStripeUnpaidEvent(orderId, 'expired', { sessionId: session.id });
    }
}

// Handle async payment success
async function handleAsyncPaymentSucceeded(stripe: Stripe, session: Stripe.Checkout.Session) {
    console.log('[Stripe Webhook] Async payment succeeded:', session.id);
    const paymentIntentId = typeof session.payment_intent === 'string'
        ? session.payment_intent
        : session.payment_intent?.id;
    if (paymentIntentId) await confirmStripeWebhookPayment(stripe, paymentIntentId, session);
}

// Handle async payment failure
async function handleAsyncPaymentFailed(session: Stripe.Checkout.Session) {
    console.log('[Stripe Webhook] Async payment failed:', session.id);
    const orderId = session.metadata?.order_id || (await getStripeOrderForSession(session))?.id;
    if (orderId) {
        await recordStripeUnpaidEvent(orderId, 'payment_failed', { sessionId: session.id });
    }
}

// Handle payment intent failure
async function handlePaymentFailed(stripe: Stripe, paymentIntent: Stripe.PaymentIntent) {
    console.log('[Stripe Webhook] Payment failed:', paymentIntent.id);
    console.log('[Stripe Webhook] Failure reason:', paymentIntent.last_payment_error?.message);
    if (paymentIntent.metadata?.order_id || paymentIntent.metadata?.payment_reference) {
        const current = await stripe.paymentIntents.retrieve(paymentIntent.id);
        if (current.status !== 'requires_payment_method' && current.status !== 'canceled') return;
        const order = paymentIntent.metadata?.order_id ? await getStripeOrder(paymentIntent.metadata.order_id) :
            (await findStripeOrderForPayment(stripe, current))?.order;
        if (!order) return;
        if (order.stripe_payment_intent_id === paymentIntent.id) {
            await recordStripeUnpaidEvent(order.id, 'payment_failed', { paymentIntentId: paymentIntent.id });
        } else if (order.stripe_checkout_session_id) {
            const session = await stripe.checkout.sessions.retrieve(order.stripe_checkout_session_id);
            const linkedIntent = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id;
            if (linkedIntent === paymentIntent.id) {
                await recordStripeUnpaidEvent(order.id, 'payment_failed', { sessionId: session.id });
            }
        }
    }
}

async function resolveOrderIdForCharge(stripe: Stripe, charge: Stripe.Charge): Promise<string | null> {
    if (charge.metadata?.order_id) return charge.metadata.order_id;
    const paymentIntentId = typeof charge.payment_intent === 'string'
        ? charge.payment_intent
        : charge.payment_intent?.id;
    if (!paymentIntentId) return null;
    const payment = await stripe.paymentIntents.retrieve(paymentIntentId);
    if (payment.metadata?.order_id) return payment.metadata.order_id;
    const match = await findStripeOrderForPayment(stripe, payment);
    return match?.order.id || null;
}

async function handleChargeRefunded(stripe: Stripe, charge: Stripe.Charge) {
    const orderId = await resolveOrderIdForCharge(stripe, charge);
    if (!orderId) return;
    const fullyRefunded = charge.amount_refunded >= charge.amount;
    const saved = await updateOrderStripeStatus(orderId, {
        stripe_payment_status: fullyRefunded ? 'refunded' : 'partially_refunded',
    });
    if (!saved) throw new Error('Could not save Stripe refund status');
}

async function handleChargeDispute(stripe: Stripe, dispute: Stripe.Dispute, status: string) {
    const chargeId = typeof dispute.charge === 'string' ? dispute.charge : dispute.charge?.id;
    if (!chargeId) return;
    const charge = await stripe.charges.retrieve(chargeId);
    const orderId = await resolveOrderIdForCharge(stripe, charge);
    if (!orderId) return;
    const saved = await updateOrderStripeStatus(orderId, { stripe_payment_status: status });
    if (!saved) throw new Error('Could not save Stripe dispute status');
}
