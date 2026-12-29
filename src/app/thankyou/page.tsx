'use client';

import { useEffect, Suspense } from 'react';
import Link from 'next/link';
import { CheckCircle, Mail, Clock, Package, ArrowLeft } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { trackPixelEvent } from '@/lib/pixel';
import { queueGoogleAdsPurchase } from '@/lib/googleAds';
import { clearPendingOrder, getPendingOrder } from '@/lib/pendingOrder';
import { clearCart } from '@/utils/cart';
import { clearStripeCheckoutDraft } from '@/lib/stripe/checkoutDraft';
import { clearHostedDrawerOrder } from '@/lib/stripe/hostedDrawerOrder';

// Runs in the background only: confirms the payment server-side and fires the
// Purchase conversions once. It never changes what the buyer sees.
function PurchaseTracker() {
  const searchParams = useSearchParams();
  const sessionId = searchParams.get('session_id');
  const squareSession = sessionId?.match(/^square:([0-9a-f-]{36}):([0-9a-f]{64})$/i) || null;
  const orderIdFromQuery = searchParams.get('order_id');
  const paymentMethod = searchParams.get('payment_method');
  const provider = searchParams.get('provider');
  const squareReceipt = searchParams.get('receipt') || squareSession?.[2] || null;
  const squareOrderId = orderIdFromQuery || squareSession?.[1] || null;
  const isEmbeddedStripeReturn = paymentMethod === 'stripe';
  const isSquareReturn = provider === 'square' || Boolean(squareSession);

  useEffect(() => {
    let cancelled = false;
    const pendingOrder = getPendingOrder();
    const pendingFlow = pendingOrder?.checkoutFlow || pendingOrder?.product?.checkoutFlow;
    const hasPendingStripeOrder = pendingFlow === 'stripe' || pendingFlow === 'stripe-hosted';
    const hasPendingSquareOrder = pendingFlow === 'square-checkout' || isSquareReturn;

    // Buy Me a Coffee is manually confirmed in the admin dashboard. Record
    // the order as received immediately so the customer is not left waiting
    // for payment verification before seeing a clear confirmation.
    if (!sessionId && !isEmbeddedStripeReturn && !hasPendingStripeOrder && !hasPendingSquareOrder) {
      const orderId = orderIdFromQuery || pendingOrder?.orderId;
      const product = pendingOrder?.product;
      if (orderId) {
        const guardKey = `purchase_tracked_${orderId}`;
        const value = Number(product?.price);
        if (product && Number.isFinite(value) && value > 0 && sessionStorage.getItem(guardKey) !== '1') {
          queueGoogleAdsPurchase({
            value,
            currency: product.currency || 'USD',
            transactionId: orderId,
            contentId: product.id || product.slug,
            contentName: product.title,
            product: { id: product.id, slug: product.slug, name: product.title },
          });
          sessionStorage.setItem(guardKey, '1');
        }
      }
    }

    const trackVerifiedPurchase = (data: any) => {
      if (!data.orderId || !data.amount || !data.currency) return;
      const guardKey = `purchase_tracked_${data.orderId}`;
      if (pendingFlow === 'stripe-hosted' && pendingOrder?.product?.slug) {
        clearStripeCheckoutDraft(pendingOrder.product.slug);
        clearHostedDrawerOrder(pendingOrder.product.slug);
      }
      clearCart();
      clearPendingOrder();
      if (sessionStorage.getItem(guardKey) === '1') return;

      const value = Number(data.amount) / 100;
      const currency = String(data.currency).toUpperCase();
      if (!Number.isFinite(value) || value <= 0) return;

      trackPixelEvent('Purchase', {
        value,
        currency,
        content_ids: data.productSlug ? [data.productSlug] : [data.orderId],
        content_name: data.productTitle || '',
        content_type: 'product',
        num_items: Number(data.quantity) > 0 ? Number(data.quantity) : 1,
      }, { eventID: data.orderId });

      queueGoogleAdsPurchase({
        value,
        currency,
        transactionId: data.orderId,
        email: data.customerEmail,
        contentId: data.productGmcId || undefined,
        contentName: data.productTitle,
      });
      sessionStorage.setItem(guardKey, '1');
    };

    // 3-D Secure and slower banks can settle a few seconds after the redirect.
    // Keep checking (about a minute) so the Purchase conversion still fires.
    const verifyStripeSession = async () => {
      for (let attempt = 0; attempt < 20 && !cancelled; attempt += 1) {
        try {
          const response = await fetch('/api/verify-payment', {
            signal: AbortSignal.timeout(12000),
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionId }),
            cache: 'no-store',
          });
          const data = response.ok ? await response.json() : { status: 'pending' };
          if (cancelled) return;
          if (data.status === 'paid') {
            trackVerifiedPurchase(data);
            return;
          }
          // A rejected or mismatched payment will not change; stop checking.
          if (response.status === 400 || response.status === 404) return;
        } catch (error) {
          console.error('Stripe payment verification request failed:', error);
        }
        if (attempt < 19) await new Promise(resolve => setTimeout(resolve, 3000));
      }
    };

    const verifyNonStripeOrder = async () => {
      const orderId = orderIdFromQuery || getPendingOrder()?.orderId;
      if (!orderId) return;

      for (let attempt = 0; attempt < 20 && !cancelled; attempt += 1) {
        try {
          const response = await fetch('/api/verify-order', {
            signal: AbortSignal.timeout(12000),
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ orderId }),
            cache: 'no-store',
          });
          const data = response.ok ? await response.json() : { status: 'pending' };
          if (cancelled) return;
          if (data.status === 'paid') {
            trackVerifiedPurchase(data);
            return;
          }
        } catch (error) {
          console.error('Order verification request failed:', error);
        }

        if (attempt < 19) await new Promise(resolve => setTimeout(resolve, 3000));
      }
    };

    const verifySquareOrder = async () => {
      if (!squareOrderId || !squareReceipt) return;
      for (let attempt = 0; attempt < 20 && !cancelled; attempt += 1) {
        try {
          const response = await fetch('/api/verify-square-order', {
            signal: AbortSignal.timeout(12000), method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ orderId: squareOrderId, receipt: squareReceipt }), cache: 'no-store',
          });
          const data = response.ok ? await response.json() : { status: 'pending' };
          if (cancelled) return;
          if (data.status === 'paid') { trackVerifiedPurchase(data); return; }
          if (response.status === 400 || response.status === 403 || response.status === 404) return;
        } catch (error) {
          console.error('Square payment verification request failed:', error);
        }
        if (attempt < 19) await new Promise(resolve => setTimeout(resolve, 3000));
      }
    };

    const verifyPayment = isSquareReturn ? verifySquareOrder : sessionId ? verifyStripeSession : verifyNonStripeOrder;
    verifyPayment().catch(error => {
      console.error('Payment verification failed:', error);
    });

    return () => { cancelled = true; };
  }, [sessionId, orderIdFromQuery, isEmbeddedStripeReturn, isSquareReturn, squareReceipt, squareOrderId]);

  return null;

}

function ThankYouView() {
  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 via-white to-green-50 flex items-center justify-center p-4">
      <div className="max-w-2xl w-full">
        {/* Success Card */}
        <div className="bg-white rounded-2xl shadow-xl border border-gray-100 p-8 md:p-12 text-center">
          {/* Success Icon */}
          <div className="mx-auto w-20 h-20 bg-green-100 rounded-full flex items-center justify-center mb-6">
            <CheckCircle className="w-12 h-12 text-green-600" />
          </div>

          {/* Main Message */}
          <h1 className="text-3xl md:text-4xl font-bold text-[#262626] mb-4">
            Thank You, Your Order Is Received
          </h1>

          <p className="text-lg text-gray-600 mb-8 leading-relaxed">
            Your order went through. We will contact you by email with your order details and shipping updates.
          </p>

          {/* Next Steps */}
          <div className="bg-gray-50 rounded-xl p-6 mb-8">
            <h2 className="text-xl font-semibold text-[#262626] mb-4">
              What happens next?
            </h2>

            <div className="space-y-4">
              <div className="flex items-start space-x-3">
                <div className="w-8 h-8 bg-blue-100 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Clock className="w-4 h-4 text-blue-600" />
                </div>
                <div className="text-left">
                  <h3 className="font-medium text-[#262626]">Order Processing</h3>
                  <p className="text-sm text-gray-600">We&apos;ll process your order within 24-48 hours</p>
                </div>
              </div>

              <div className="flex items-start space-x-3">
                <div className="w-8 h-8 bg-purple-100 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Mail className="w-4 h-4 text-purple-600" />
                </div>
                <div className="text-left">
                  <h3 className="font-medium text-[#262626]">Email Confirmation</h3>
                  <p className="text-sm text-gray-600">You&apos;ll receive an email with your order details and tracking number</p>
                </div>
              </div>

              <div className="flex items-start space-x-3">
                <div className="w-8 h-8 bg-[#B85D3B]/20 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Package className="w-4 h-4 text-[#1F3A2E]" />
                </div>
                <div className="text-left">
                  <h3 className="font-medium text-[#262626]">Shipping</h3>
                  <p className="text-sm text-gray-600">Your order will arrive within 5-9 business days</p>
                </div>
              </div>
            </div>
          </div>

          {/* Contact Info */}
          <div className="bg-blue-50 rounded-xl p-6 mb-8">
            <h3 className="font-semibold text-[#262626] mb-2">Need Help?</h3>
            <p className="text-sm text-gray-600 mb-3">
              If you have any questions about your order, don&apos;t hesitate to reach out:
            </p>
            <div className="space-y-1 text-sm">
              <p className="text-gray-700">
                📧 <a href="mailto:contact@comparemag.com" className="text-blue-600 hover:text-blue-700 font-medium">
                  contact@comparemag.com
                </a>
              </p>
              <p className="text-gray-700">
                📞 <a href="tel:+18438158008" className="text-blue-600 hover:text-blue-700 font-medium">
                  +1 (843) 815-8008
                </a>
              </p>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex justify-center">
            <Link
              href="/"
              className="inline-flex items-center justify-center px-6 py-3 bg-[#1F3A2E] hover:bg-[#16221C] text-white font-medium rounded-lg transition-colors duration-200"
            >
              <ArrowLeft className="w-4 h-4 mr-2" />
              Continue Shopping
            </Link>
          </div>
        </div>

        {/* Footer Note */}
        <div className="text-center mt-8">
          <p className="text-sm text-gray-500">
            We will contact you by email about your order
          </p>
        </div>
      </div>
    </div>
  );
}

// The page is static: the buyer always sees the confirmation immediately.
// Verification runs on the server (webhook + background check) and never
// blocks or changes this page.
export default function ThankYouPage() {
  return (
    <>
      <ThankYouView />
      <Suspense fallback={null}>
        <PurchaseTracker />
      </Suspense>
    </>
  );
}
