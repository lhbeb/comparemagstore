"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import CheckoutFlowView from './CheckoutFlowView';
import CheckoutShippingStep from './CheckoutShippingStep';
import { useCheckoutForm } from './useCheckoutForm';
import type {
  PaypalApiInitializationResult,
  PaypalPaymentInitializationResult,
  ShippingData,
  ShippingEmailResult,
} from './types';
import type { Product } from '@/types/product';
import { clearCart, getCartItem } from '@/utils/cart';
import type { CartItem } from '@/utils/cart';
import { debugError, debugLog } from '@/utils/debug';
import { preventScrollOnClick } from '@/utils/scrollUtils';
import { trackPixelEvent } from '@/lib/pixel';
import { preloadStripe, type StripeServerUpdateRunner } from '@/components/StripeElementsCheckout';
import { queueGoogleAdsAddToBasket, queueGoogleAdsBeginCheckout } from '@/lib/googleAds';
import { usesCountryFirstAddress } from '@/lib/shipping';
import { setPendingOrder } from '@/lib/pendingOrder';
import { clearStripeCheckoutDraft, readStripeCheckoutDraft, shippingSignature, writeStripeCheckoutDraft, type StripeCheckoutDraft } from '@/lib/stripe/checkoutDraft';
import {
  appendGoogleAdsAttributionToUrl,
  getGoogleAdsAttribution,
} from '@/lib/googleAdsAttribution';

const REDIRECT_DELAY_MS = 4000;

type StripeSessionResponse = {
  clientSecret?: string;
  sessionId?: string;
  checkoutId?: string;
  expiresAt?: number;
  error?: string;
  code?: string;
};

// Responses that mean a payment may exist or is underway: never fall back to a new session.
const STRIPE_STOP_CODES = ['order_not_payable', 'payment_completed', 'payment_processing', 'payment_review', 'session_recovery_pending', 'session_initializing'];

const CheckoutPage: React.FC = () => {
  const router = useRouter();
  const [cartItem, setCartItem] = useState<CartItem | null>(null);
  const form = useCheckoutForm(cartItem?.product);
  const [isRedirecting, setIsRedirecting] = useState(false);
  // Stripe Hosted: set once the browser is sent to checkout.stripe.com.
  const hostedRedirectStarted = useRef(false);

  // Browsers (iOS Safari especially) restore this page from memory when the buyer taps Back
  // on checkout.stripe.com. Clear the "Redirecting to payment" screen so the form is usable again.
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (!hostedRedirectStarted.current) return;
      if (event.persisted || document.visibilityState === 'visible') {
        hostedRedirectStarted.current = false;
        setIsRedirecting(false);
        setIsSendingEmail(false);
      }
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);
  const [showKofiCheckout, setShowKofiCheckout] = useState(false);
  const [showPaypalConfirmation, setShowPaypalConfirmation] = useState(false);
  const [paypalConfirmationVariant, setPaypalConfirmationVariant] = useState<'invoice' | 'unclaimed'>('invoice');
  const [paypalConfirmationOrderId, setPaypalConfirmationOrderId] = useState<string | null>(null);
  const [showPaypalDirect, setShowPaypalDirect] = useState(false);
  const [stripeElementsClientSecret, setStripeElementsClientSecret] = useState<string | null>(null);
  // orderId is null while the payment form preloaded on page load is not yet
  // linked to a saved order.
  const stripeSession = useRef<{ checkoutId: string; sessionId: string; clientSecret: string; expiresAt: number; orderId: string | null } | null>(null);
  const stripeServerUpdate = useRef<StripeServerUpdateRunner | null>(null);
  const stripePreloadRequest = useRef(0);
  const [isPreloadingStripePayment, setIsPreloadingStripePayment] = useState(false);
  const [stripeFormRevision, setStripeFormRevision] = useState(0);
  const handleStripeServerUpdateReady = useCallback((runner: StripeServerUpdateRunner | null) => {
    stripeServerUpdate.current = runner;
  }, []);
  const savedStripeOrder = useRef<{ orderId: string; shippingData: ShippingData } | null>(null);
  const stripeDraft = useRef<StripeCheckoutDraft | null>(null);
  const [stripeSessionExpiresAt, setStripeSessionExpiresAt] = useState(0);
  const [isStripeAddressVerified, setIsStripeAddressVerified] = useState(false);
  const [assignedCheckoutLink, setAssignedCheckoutLink] = useState<string | null>(null);
  const [paypalDirectOrderId, setPaypalDirectOrderId] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState('');
  // Inline errors instead of window.alert(): alerts look broken and are often
  // suppressed inside Instagram/Facebook in-app browsers.
  const showCheckoutError = (message: string) => {
    setCheckoutError(message);
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => {
        const visible = Array.from(document.querySelectorAll<HTMLElement>('[data-checkout-error]')).find(el => el.offsetParent !== null);
        visible?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    }
  };
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const submittingRef = useRef(false);
  const [sellerName, setSellerName] = useState<string | null>(null);
  const [paypalDirectEmail, setPaypalDirectEmail] = useState('');
  const hasTrackedCheckoutEvents = useRef(false);
  const lastCapturedCheckoutEmail = useRef('');
  const emailCaptureRequestId = useRef(0);
  const [emailCaptureStatus, setEmailCaptureStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  // Mount the Stripe payment form as soon as checkout opens, before the buyer
  // saves a delivery address. Keys come from the active Stripe row in the DB.
  // If this fails, the form still loads after the address is saved.
  const preloadStripePaymentForm = async (product: Product) => {
    const request = ++stripePreloadRequest.current;
    const checkoutId = crypto.randomUUID();
    setIsPreloadingStripePayment(true);
    try {
      const response = await fetch('/api/create-stripe-checkout', {
        method: 'POST',
        signal: AbortSignal.timeout(20000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preload: true, productSlug: product.slug, checkoutId }),
      });
      const data: StripeSessionResponse = await response.json().catch(() => ({}));
      // A newer preload or an address save took over in the meantime.
      if (request !== stripePreloadRequest.current || stripeSession.current) return;
      if (response.ok && data.clientSecret && data.sessionId) {
        stripeSession.current = {
          checkoutId: data.checkoutId || checkoutId,
          sessionId: data.sessionId,
          clientSecret: data.clientSecret,
          expiresAt: data.expiresAt || 0,
          orderId: null,
        };
        setStripeElementsClientSecret(data.clientSecret);
        setStripeSessionExpiresAt(data.expiresAt || 0);
      } else {
        console.warn('[Checkout] Payment form preload unavailable; it will load after the address is saved.', response.status, data.error);
      }
    } catch (error) {
      console.warn('[Checkout] Payment form preload failed; it will load after the address is saved.', error);
    } finally {
      if (request === stripePreloadRequest.current) setIsPreloadingStripePayment(false);
    }
  };

  useEffect(() => {
    debugLog('CheckoutPage: useEffect', 'Mounting checkout page', 'log');

    if (typeof window === 'undefined') return;

    try {
      const searchParams = new URLSearchParams(window.location.search);
      if (searchParams.get('payment') === 'cancelled') {
        const provider = searchParams.get('provider');
        setCheckoutError(provider === 'stripe-hosted'
          ? 'Your Stripe payment was not completed. Your item is still here, so you can try again.'
          : 'Your PayPal payment was not completed. Your item is still here, so you can try again.');
        window.history.replaceState({}, '', window.location.pathname);
      } else if (searchParams.get('payment') === 'failed') {
        setCheckoutError(searchParams.get('provider') === 'stripe-hosted'
          ? 'The Stripe payment page could not open. Your delivery details are saved. Please try again.'
          : 'PayPal could not complete that payment. Please confirm your delivery details and try again.');
        window.history.replaceState({}, '', window.location.pathname);
      }

      debugLog('CheckoutPage: useEffect', 'Getting cart item from localStorage', 'log');
      const item = getCartItem();

      if (!item) {
        debugLog('CheckoutPage: useEffect', 'No cart item found, redirecting to home', 'warn');
        router.push('/');
        return;
      }

      if (item.product && item.product.inStock === false) {
        debugLog('CheckoutPage: useEffect', 'Product is sold out, redirecting to product page', 'warn');
        showCheckoutError('This product is currently sold out and cannot be purchased.');
        clearCart();
        router.push(`/products/${item.product.slug}`);
        return;
      }

      debugLog(
        'CheckoutPage: useEffect',
        { productId: item.product?.id, productTitle: item.product?.title },
        'log'
      );
      setCartItem(item);
      if (item.product?.checkoutFlow === 'stripe') {
        // Load Stripe.js and mount the payment form now, before the address is saved.
        preloadStripe();
        void preloadStripePaymentForm(item.product);
        const draft = readStripeCheckoutDraft(item.product.slug);
        if (draft) {
          stripeDraft.current = draft;
          form.restoreShippingData(draft.shippingData);
        }
      } else if (item.product?.checkoutFlow === 'stripe-hosted') {
        // Stripe Hosted: a buyer coming back from checkout.stripe.com keeps their delivery
        // details, and the same request ID reuses the same saved order and Stripe session.
        const draft = readStripeCheckoutDraft(item.product.slug);
        if (draft) {
          stripeDraft.current = draft;
          form.restoreShippingData(draft.shippingData);
        }
      }

      if (item.product) {
        if (!hasTrackedCheckoutEvents.current) {
          const checkoutValue = item.product.price * item.quantity;
          const currency = item.product.currency || 'USD';
          const productIdentifier = {
            id: item.product.id,
            slug: item.product.slug,
            name: item.product.title,
          };
          queueGoogleAdsAddToBasket(checkoutValue, currency, productIdentifier);
          queueGoogleAdsBeginCheckout(checkoutValue, currency, productIdentifier);
          hasTrackedCheckoutEvents.current = true;
        }

        trackPixelEvent('InitiateCheckout', {
          content_ids: [item.product.slug],
          content_name: item.product.title,
          value: item.product.price,
          currency: item.product.currency || 'USD',
        });
      }

      debugLog('CheckoutPage: useEffect', 'Cart item set successfully', 'log');

      if (item.product?.sellerId) {
        fetch(`/api/sellers/id/${item.product.sellerId}`)
          .then(response => response.ok ? response.json() : null)
          .then(data => {
            if (data) setSellerName(data.name || data.username || null);
          })
          .catch(error => console.error('Error fetching seller name', error));
      }

      if (item.product?.checkoutFlow === 'paypal-direct') {
        fetch(`/api/payment-settings/paypal-direct?t=${Date.now()}`)
          .then(response => response.ok ? response.json() : null)
          .then(data => {
            if (data?.payeeEmail) setPaypalDirectEmail(data.payeeEmail);
          })
          .catch(error => console.error('Error fetching PayPal Direct email', error));
      }
    } catch (error) {
      debugError('CheckoutPage: useEffect - Error loading cart', error);
      router.push('/');
    }
  }, [router]);

  useEffect(() => {
    if (isRedirecting) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [isRedirecting]);



  // Reset address verification whenever any address field changes
  const stripeAddressSignature = shippingSignature(form.shippingData);

  const checkoutProduct = cartItem?.product;
  useEffect(() => {
    if (checkoutProduct?.checkoutFlow === 'stripe') {
      setIsStripeAddressVerified(false);
      savedStripeOrder.current = null;
      // The preloaded form stays mounted while the buyer types. A form already
      // linked to the order of an earlier address is replaced by a fresh one.
      if (stripeSession.current?.orderId) {
        stripeSession.current = null;
        setStripeElementsClientSecret(null);
        setStripeSessionExpiresAt(0);
        void preloadStripePaymentForm(checkoutProduct);
      }
    }
  }, [stripeAddressSignature, checkoutProduct]);

  const sendShippingEmail = async (
    shippingData: ShippingData,
    product: Product,
    retryCount = 0,
    checkoutRequestId?: string,
    quantity?: number,
  ): Promise<ShippingEmailResult | null> => {
    const maxRetries = 1;
    console.log(`📧 [sendShippingEmail] Starting (attempt ${retryCount + 1})`);
    debugLog('sendShippingEmail', `Calling API... (attempt ${retryCount + 1})`, 'log');

    let timeoutId: NodeJS.Timeout | null = null;

    try {
      const controller = new AbortController();
      timeoutId = setTimeout(() => controller.abort(), 30000);

      const requestShippingData = product.checkoutFlow === 'stripe' || product.checkoutFlow === 'stripe-hosted' || product.checkoutFlow === 'square-checkout' || product.checkoutFlow === 'buymeacoffee' || usesCountryFirstAddress(product.checkoutFlow)
        ? shippingData
        : {
            streetAddress: shippingData.streetAddress,
            city: shippingData.city,
            zipCode: shippingData.zipCode,
            state: shippingData.state,
            email: shippingData.email,
          };

      const requestBody = {
        ...(checkoutRequestId ? { checkoutRequestId } : {}),
        shippingData: requestShippingData,
        googleAdsAttribution: getGoogleAdsAttribution(),
        product: {
          title: product.title,
          price: product.price,
          slug: product.slug,
          images: product.images,
          checkoutLink: product.checkoutLink,
          checkoutFlow: product.checkoutFlow,
          // Preserve Shopify variant metadata for server-side checkout-link resolution.
          meta: product.meta || {},
          selectedSize: (product as ProductWithSelectedSize).selectedSize || null,
          ...(product.checkoutFlow === 'square-checkout' ? { quantity: quantity || cartItem?.quantity || 1 } : {}),
        },
      };

      console.log('📧 [sendShippingEmail] Making POST request to /api/send-shipping-email');


      const response = await fetch('/api/send-shipping-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });

      console.log('📧 [sendShippingEmail] Response received:', {
        status: response.status,
        ok: response.ok,
        statusText: response.statusText,
      });

      if (timeoutId) clearTimeout(timeoutId);
      debugLog('sendShippingEmail', { status: response.status, ok: response.ok }, 'log');

      if (!response.ok) {
        let errorData: { details?: string; error?: string };
        try {
          errorData = await response.json();
        } catch {
          errorData = { error: await response.text() };
        }

        debugError(
          'sendShippingEmail: API error',
          new Error(`Status: ${response.status}, Details: ${errorData.details || errorData.error}`)
        );

        if (retryCount < maxRetries && (response.status >= 500 || response.status === 0)) {
          console.log(`Retrying email send (attempt ${retryCount + 2})...`);
          await new Promise(resolve => setTimeout(resolve, 2000));
          return sendShippingEmail(shippingData, product, retryCount + 1, checkoutRequestId);
        }

        throw new Error(errorData.details || errorData.error || 'Failed to send email');
      }

      const result = await response.json();

      if (result.success && result.orderId) {
        debugLog(
          'sendShippingEmail',
          `Order saved (ID: ${result.orderId}). Email: ${result.messageId ? 'sent' : 'failed'} (${result.duration})`,
          'log'
        );
        if (result.error) {
          console.warn('Email failed but order saved:', result.note);
        }
        return { orderId: result.orderId, checkoutLink: result.checkoutLink };
      }

      debugLog('sendShippingEmail', `Success: ${result.messageId} (${result.duration})`, 'log');
      return result.orderId
        ? { orderId: result.orderId, checkoutLink: result.checkoutLink }
        : null;
    } catch (error: unknown) {
      if (timeoutId) clearTimeout(timeoutId);

      if (error instanceof Error && error.name === 'AbortError') {
        console.error('Email send timeout after 30 seconds');
        debugError('sendShippingEmail: Timeout', error);

        if (retryCount < maxRetries) {
          console.log(`Retrying email send after timeout (attempt ${retryCount + 2})...`);
          await new Promise(resolve => setTimeout(resolve, 2000));
          return sendShippingEmail(shippingData, product, retryCount + 1, checkoutRequestId);
        }
      } else {
        console.error('Error sending email:', error);
        debugError('sendShippingEmail: Error', error);
      }

      return null;
    }
  };

  const handlePaypalBeforePayment = async (): Promise<PaypalPaymentInitializationResult> => {
    const fail: PaypalPaymentInitializationResult = {
      ok: false,
      payeeEmail: '',
      amount: 0,
      currency: 'USD',
      description: '',
      orderId: undefined,
    };

    if (!cartItem?.product) return fail;
    const product = cartItem.product;

    if (product.inStock === false) {
      showCheckoutError('Sorry, this item is no longer in stock.');
      return fail;
    }

    if (!form.isFormValid) {
      showCheckoutError('Please complete all required shipping fields before continuing to payment.');
      return fail;
    }

    try {
      const amount = parseFloat(product.price.toFixed(2));
      const platformEmail = paypalDirectEmail || '';
      const sellerEmail = product.payeeEmail || '';

      if (!sellerEmail && !platformEmail) {
        showCheckoutError('Payment is not configured for this product. Please contact support.');
        return fail;
      }

      const paymentTarget = platformEmail || sellerEmail;
      console.log('🚀 [PayPal] Saving order intent... recipient:', paymentTarget);
      setIsSendingEmail(true);

      const orderResult = await sendShippingEmail({ ...form.shippingData }, product, 0);
      setIsSendingEmail(false);

      if (!orderResult?.orderId) {
        throw new Error('Failed to save order intent');
      }
      setAssignedCheckoutLink(orderResult.checkoutLink || null);

      console.log('💳 [PayPal] Buyer pays:', paymentTarget, '| Amount:', amount, product.currency || 'USD');
      return {
        ok: true,
        payeeEmail: paymentTarget,
        amount,
        currency: product.currency || 'USD',
        description: product.title,
        orderId: orderResult.orderId,
      };
    } catch (error) {
      debugError('CheckoutPage: handlePaypalBeforePayment', error);
      setIsSendingEmail(false);
      showCheckoutError('Failed to initialize checkout. Please check your connection and try again.');
      return fail;
    }
  };

  const handlePaypalApiBeforePayment = async (): Promise<PaypalApiInitializationResult> => {
    const fail: PaypalApiInitializationResult = { ok: false, orderId: undefined };

    if (!cartItem?.product) return fail;
    const product = cartItem.product;

    if (product.inStock === false) {
      showCheckoutError('Sorry, this item is no longer in stock.');
      return fail;
    }

    if (!form.isFormValid) {
      showCheckoutError('Please complete all required shipping fields before continuing to payment.');
      return fail;
    }

    try {
      setIsSendingEmail(true);
      const orderResult = await sendShippingEmail({ ...form.shippingData }, product, 0);
      setIsSendingEmail(false);

      if (!orderResult?.orderId) {
        throw new Error('Failed to save order intent');
      }

      return { ok: true, orderId: orderResult.orderId };
    } catch (error) {
      debugError('CheckoutPage: handlePaypalApiBeforePayment', error);
      setIsSendingEmail(false);
      showCheckoutError('Failed to initialize checkout. Please check your connection and try again.');
      return fail;
    }
  };

  const handleContinueToCheckout = async (event: FormEvent) => {
    event.preventDefault();
    if (submittingRef.current) return;
    console.log('🚀 [Checkout] Form submitted');

    if (!cartItem?.product) {
      console.error('❌ [Checkout] No cart item or product found!', { cartItem });
      showCheckoutError('Product information is missing. Please go back and try again.');
      return;
    }

    const product = cartItem.product;
    console.log('📦 [Checkout] Product from cart:', {
      slug: product.slug,
      title: product.title,
      price: product.price,
    });

    if (product.inStock === false) {
      console.error('❌ [Checkout] Product is sold out');
      showCheckoutError('This product is currently sold out and cannot be purchased.');
      clearCart();
      router.push(`/products/${product.slug}`);
      return;
    }

    if (!form.shippingData.email) {
      console.error('❌ [Checkout] Email is required');
      form.setEmailError('Email address is required');
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(form.shippingData.email)) {
      console.error('❌ [Checkout] Invalid email format');
      form.setEmailError('Please enter a valid email address (e.g., example@email.com)');
      return;
    }

    if (form.requiresCountry && (!form.shippingData.countryCode || !form.shippingData.country)) {
      console.error('❌ [Checkout] Delivery country is required');
      showCheckoutError('Please select a delivery country');
      return;
    }

    if (!form.isPostalCodeValid) {
      console.error('❌ [Checkout] Invalid zip code');
      showCheckoutError(form.addressConfig.zipTitle);
      return;
    }

    const requiredFields: Array<keyof ShippingData> = ['streetAddress', 'city', 'state', 'zipCode'];
    if (form.requiresFullName) {
      requiredFields.push('fullName');
    }
    const missingFields = requiredFields.filter(field => !form.shippingData[field]?.trim());

    if (missingFields.length > 0) {
      console.error('❌ [Checkout] Missing required fields:', missingFields);
      showCheckoutError('Please fill in all required fields');
      return;
    }

    console.log('✅ [Checkout] Validation passed');
    console.log('📦 [Checkout] Product:', {
      slug: product.slug,
      title: product.title,
      price: product.price,
    });


    submittingRef.current = true;
    setIsSendingEmail(true);
    setCheckoutError('');
    setAssignedCheckoutLink(null);

    try {
      const isStripeFlow = product.checkoutFlow === 'stripe' || product.checkoutFlow === 'stripe-hosted';
      const submittedShippingData = { ...form.shippingData };
      if (isStripeFlow && (!stripeDraft.current || shippingSignature(stripeDraft.current.shippingData) !== shippingSignature(submittedShippingData))) {
        stripeDraft.current = { requestId: crypto.randomUUID(), shippingData: submittedShippingData, savedAt: Date.now() };
      }
      if (isStripeFlow && stripeDraft.current) writeStripeCheckoutDraft(product.slug, stripeDraft.current);
      const savedOrder = isStripeFlow ? savedStripeOrder.current : null;
      const orderMatchesAddress = savedOrder && JSON.stringify(savedOrder.shippingData) === JSON.stringify(form.shippingData);
      console.log(orderMatchesAddress
        ? '♻️ [Checkout] Reusing saved Stripe order for retry...'
        : '📧 [Checkout] Calling sendShippingEmail...');
      const orderResult = orderMatchesAddress
        ? { orderId: savedOrder.orderId, checkoutLink: undefined }
        : await sendShippingEmail(submittedShippingData, product, 0, isStripeFlow ? stripeDraft.current?.requestId : undefined, cartItem?.quantity || 1);
      const orderId = orderResult?.orderId || null;
      // Shopify links are generated server-side from the mapped variant ID.
      // Do not fall back to database checkout_link: older rows may contain
      // unrelated legacy URLs.
      const checkoutLink = product.checkoutFlow === 'shopify'
        ? (orderResult?.checkoutLink || '')
        : (orderResult?.checkoutLink || product.checkoutLink);
      setAssignedCheckoutLink(checkoutLink || null);
      console.log('📧 [Checkout] sendShippingEmail returned:', orderResult);

      if (!orderId) {
        console.error('❌ [Checkout] Order save failed');
        showCheckoutError('Failed to save order information. Please try again.');
        setIsSendingEmail(false);
        return;
      }

      if (isStripeFlow && !orderMatchesAddress) {
        savedStripeOrder.current = { orderId, shippingData: { ...form.shippingData } };
      }

      const googleAdsAttribution = getGoogleAdsAttribution();
      setPendingOrder(orderId, product, googleAdsAttribution);

      console.log('✅ [Checkout] Order saved successfully');
      console.log('🔍 [Checkout] Product data:', {
        slug: product.slug,
        title: product.title,
        checkoutFlow: product.checkoutFlow,
        checkoutLink: product.checkoutLink,
      });

      const checkoutFlow = product.checkoutFlow || 'buymeacoffee';
      console.log('🔍 [Checkout] Detected checkout flow:', checkoutFlow);

      if (checkoutFlow === 'kofi') {
        console.log('🎨 [Checkout] Ko-fi flow: Showing iframe');
        setShowKofiCheckout(true);
      } else if (checkoutFlow === 'stripe') {
        // Link the payment form preloaded on page load to the saved order. If
        // there is none, create the session on demand as before.
        try {
          if (!stripeSession.current) {
            // A preload still in flight must not replace the session made here.
            stripePreloadRequest.current++;
            setIsPreloadingStripePayment(false);
          }
          const preloaded = stripeSession.current && !stripeSession.current.orderId ? stripeSession.current : null;
          // Bind the first session idempotency key to the saved order. A
          // duplicate Continue request, retry, or tab race must resolve to the
          // same Stripe Checkout Session instead of creating another live
          // PaymentIntent. Explicit restarts still use a fresh random id.
          let checkoutId = stripeSession.current?.checkoutId || orderId || crypto.randomUUID();
          const requestStripeSession = async (body: Record<string, unknown>) => {
            const sessionResponse = await fetch('/api/create-stripe-checkout', {
              method: 'POST',
              signal: AbortSignal.timeout(20000),
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(body),
            });
            const sessionData: StripeSessionResponse = await sessionResponse.json().catch(() => ({}));
            return { response: sessionResponse, data: sessionData };
          };
          let pendingLink: ReturnType<typeof requestStripeSession> | null = null;
          const linkSession = () => (pendingLink ??= requestStripeSession({
            orderId,
            productSlug: product.slug,
            checkoutId,
            sessionId: stripeSession.current?.sessionId,
            clientSecret: stripeSession.current?.clientSecret,
            shippingData: form.shippingData,
          }));
          // Run the link through the mounted form so it refreshes in place and
          // keeps any card details the buyer already entered.
          let refreshedInPlace = false;
          const runServerUpdate = preloaded ? stripeServerUpdate.current : null;
          if (runServerUpdate) {
            refreshedInPlace = await runServerUpdate(async () => {
              const linked = await linkSession();
              if (!linked.response.ok) throw new Error(linked.data.error || 'Secure payment could not be linked.');
            });
          }
          let { response, data } = await linkSession();

          // Nothing can be paid on a preloaded form before it is linked (Pay
          // stays locked and Stripe needs the saved address). If linking it
          // failed, continue with a session made for this order, as before.
          if (!response.ok && preloaded && response.status !== 429 && !STRIPE_STOP_CODES.includes(data.code || '')) {
            console.warn('⚠️ [Checkout] Preloaded payment form could not be linked; creating one for this order...', data.error);
            checkoutId = orderId;
            refreshedInPlace = false;
            ({ response, data } = await requestStripeSession({
              orderId,
              productSlug: product.slug,
              checkoutId,
              shippingData: form.shippingData,
            }));
          }

          // Only an explicitly expired session may be replaced automatically.
          // 403/other 409 responses can mean the payment is already underway or paid.
          if (!response.ok && data.code === 'session_expired') {
            console.warn('⚠️ [Checkout] Restarting explicitly expired Stripe session...');
            checkoutId = crypto.randomUUID();
            const freshResponse = await fetch('/api/create-stripe-checkout', {
              method: 'POST',
              signal: AbortSignal.timeout(20000),
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                productSlug: product.slug,
                checkoutId,
                orderId,
                shippingData: form.shippingData,
              }),
            });
            response = freshResponse;
            data = await freshResponse.json();
          }

          if (response.ok && data.clientSecret && data.sessionId) {
            const activeSession = {
              checkoutId: data.checkoutId || checkoutId,
              sessionId: data.sessionId,
              clientSecret: data.clientSecret,
              expiresAt: data.expiresAt || 0,
              orderId,
            };
            stripeSession.current = activeSession;
            // Same session: reload the form only if it could not refresh in place.
            // A different session remounts the form through its new client secret.
            if (preloaded && data.clientSecret === preloaded.clientSecret && !refreshedInPlace) {
              setStripeFormRevision(revision => revision + 1);
            }
            setStripeElementsClientSecret(data.clientSecret);
            setStripeSessionExpiresAt(data.expiresAt || 0);
            setIsStripeAddressVerified(true);
            setCheckoutError('');
            // Smoothly guide buyer toward Step 2: Pay Securely
            window.requestAnimationFrame(() => {
              const paymentForm = document.querySelector('[data-stripe-options]') || document.querySelector('form button[type="submit"]');
              paymentForm?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            });
          } else {
            console.error('Stripe session creation failed:', response.status);
            setCheckoutError(data.error || 'Failed to initialize payment. Please try again.');
          }
        } catch (error) {
          console.error('❌ [Checkout] Failed connecting to Stripe:', error);
          setCheckoutError(error instanceof Error && !['TimeoutError', 'AbortError'].includes(error.name)
            ? error.message
            : 'The secure payment connection timed out. Your delivery details are saved. Please try Continue to Payment again.');
        }
      } else if (checkoutFlow === 'stripe-hosted') {
        console.log('💳 [Checkout] Stripe Hosted flow: Creating Hosted Checkout Session');
        try {
          setIsRedirecting(true);
          window.scrollTo({ top: 0 });

          const response = await fetch('/api/create-stripe-hosted-checkout', {
            method: 'POST',
            signal: AbortSignal.timeout(25000),
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ orderId, product, shippingData: form.shippingData }),
          });
          const data = await response.json().catch(() => ({}));

          if (response.ok && data.url && data.sessionId) {
            // Make has already created the hosted session server-side. The
            // browser navigates directly to Stripe; it never submits a form
            // to the Make webhook, so the payment-page request is owned by
            // Stripe's checkout flow rather than CompareMag's form submission.
            hostedRedirectStarted.current = true;
            window.location.assign(data.url);
          } else {
            console.error('❌ [Checkout] Stripe hosted session creation failed:', data);
            if (data.code === 'session_expired') {
              savedStripeOrder.current = null;
              stripeDraft.current = { requestId: crypto.randomUUID(), shippingData: submittedShippingData, savedAt: Date.now() };
              writeStripeCheckoutDraft(product.slug, stripeDraft.current);
            }
            setIsRedirecting(false);
            setCheckoutError(data.error || 'We couldn’t open the secure payment page. Please try again.');
            if (data.field === 'email' || data.field === 'address' || data.field === 'name') {
              window.requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
            }
          }
        } catch (error) {
          console.error('❌ [Checkout] Failed connecting to Stripe Hosted Checkout:', error);
          setIsRedirecting(false);
          setCheckoutError(error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name)
            ? 'The secure payment page is taking too long to open. Your details are saved, please tap Continue to Payment again.'
            : 'We couldn’t reach the payment page. Check your connection and tap Continue to Payment again. Your details are saved.');
        }
      } else if (checkoutFlow === 'square-checkout') {
        try {
          setIsRedirecting(true);
          const response = await fetch('/api/create-square-checkout', {
            method: 'POST',
            signal: AbortSignal.timeout(30000),
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ orderId, shippingData: form.shippingData }),
          });
          const data = await response.json().catch(() => ({}));
          if (!response.ok || typeof data.url !== 'string' || !/^https:\/\/(sandbox\.square\.link|square\.link|checkout\.square\.site)\//i.test(data.url)) {
            throw new Error(data.error || 'We could not open the secure Square payment page. Please try again.');
          }
          hostedRedirectStarted.current = true;
          window.location.assign(data.url);
        } catch (error) {
          setIsRedirecting(false);
          setCheckoutError(error instanceof Error ? error.message : 'We could not open the secure Square payment page.');
        }
      } else if (checkoutFlow === 'shopify') {
        console.log('🛍️ [Checkout] Shopify flow: Redirecting to the product Shopify Checkout URL');
        if (!checkoutLink) {
          setCheckoutError('Shopify checkout is not configured for this product. Please contact support.');
          return;
        }

        try {
          const shopifyUrl = new URL(checkoutLink);
          if (shopifyUrl.protocol !== 'https:') {
            throw new Error('Shopify checkout URL must use HTTPS.');
          }

          setIsRedirecting(true);
          window.scrollTo({ top: 0 });
          window.location.assign(appendGoogleAdsAttributionToUrl(
            shopifyUrl.toString(),
            googleAdsAttribution,
          ));
        } catch (error) {
          console.error('❌ [Checkout] Invalid Shopify Checkout URL:', error);
          setIsRedirecting(false);
          setCheckoutError('Shopify checkout is temporarily unavailable. Please try again.');
        }
      } else if (checkoutFlow === 'paypal-invoice' || checkoutFlow === 'paypal-unclaimed') {
        console.log('📧 [Checkout] PayPal Invoice/Unclaimed flow: Showing confirmation screen');
        setPaypalConfirmationVariant(checkoutFlow === 'paypal-unclaimed' ? 'unclaimed' : 'invoice');
        setPaypalConfirmationOrderId(orderId);
        setShowPaypalConfirmation(true);
      } else if (checkoutFlow === 'paypal-direct') {
        console.log('💳 [Checkout] PayPal Direct flow: Opening PayPal redirect modal');
        setPaypalDirectOrderId(orderId);
        setShowPaypalDirect(true);
      } else if (checkoutFlow === 'paypal-api') {
        setIsSendingEmail(true);
        const response = await fetch('/api/paypal-api/create-order', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId }),
        });
        const data = await response.json().catch(() => ({})) as { approvalUrl?: string; error?: string };

        if (!response.ok || !data.approvalUrl) {
          setCheckoutError(data.error || 'PayPal checkout could not be initialized. Please try again.');
          setIsSendingEmail(false);
          return;
        }

        window.location.assign(data.approvalUrl);
      } else {
        console.log('🔄 [Checkout] External flow: Redirecting to', checkoutLink);
        setIsRedirecting(true);
        window.scrollTo({ top: 0 });
        setTimeout(() => {
          console.log('🔄 [Checkout] Redirecting to checkout link:', checkoutLink);
          window.location.href = appendGoogleAdsAttributionToUrl(
            checkoutLink,
            googleAdsAttribution,
          );
        }, REDIRECT_DELAY_MS);
      }
    } catch (error) {
      console.error('❌ [Checkout] Error during checkout:', error);
      if (error instanceof Error) {
        console.error('❌ [Checkout] Error message:', error.message);
        console.error('❌ [Checkout] Error stack:', error.stack);
      }
      showCheckoutError('An error occurred during checkout. Please try again.');
    } finally {
      submittingRef.current = false;
      setIsSendingEmail(false);
    }
  };

  const handleClearCart = () => {
    preventScrollOnClick(() => {
      if (typeof window !== 'undefined') {
        clearCart();
        if (cartItem?.product.checkoutFlow === 'stripe' || cartItem?.product.checkoutFlow === 'stripe-hosted') clearStripeCheckoutDraft(cartItem.product.slug);
        window.scrollTo({ top: 0 });
      }
      router.push('/');
    }, true);
  };

  const handleEmailBlur = async () => {
    const product = cartItem?.product;
    if (!product || (product.checkoutFlow || 'buymeacoffee') !== 'buymeacoffee') return;

    const email = form.shippingData.email.trim().toLowerCase();
    if (!email) {
      setEmailCaptureStatus('idle');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      form.setEmailError('Please enter a valid email address.');
      setEmailCaptureStatus('idle');
      return;
    }

    const captureKey = `${product.slug}:${email}`;
    if (lastCapturedCheckoutEmail.current === captureKey) return;

    const requestId = ++emailCaptureRequestId.current;
    setEmailCaptureStatus('saving');
    try {
      const response = await fetch('/api/checkout/email-capture', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, productSlug: product.slug }),
      });
      if (!response.ok) throw new Error('Email capture failed.');
      lastCapturedCheckoutEmail.current = captureKey;
      if (requestId === emailCaptureRequestId.current) setEmailCaptureStatus('saved');
    } catch {
      if (requestId === emailCaptureRequestId.current) setEmailCaptureStatus('error');
    }
  };

  if (!cartItem) {
    return (
      <div className="min-h-screen flex flex-col">
        <main className="flex-grow flex items-center justify-center p-4">
          <div className="max-w-2xl w-full space-y-4">
            <div className="h-8 w-48 bg-gray-200 rounded animate-pulse mx-auto" />
            <div className="bg-white rounded-xl border border-gray-200 p-6 space-y-4">
              <div className="h-6 w-32 bg-gray-200 rounded animate-pulse" />
              <div className="h-12 bg-gray-100 rounded animate-pulse" />
              <div className="h-12 bg-gray-100 rounded animate-pulse" />
              <div className="h-12 bg-gray-100 rounded animate-pulse" />
            </div>
          </div>
        </main>
      </div>
    );
  }

  const hasActiveCheckoutFlow = Boolean(
    showKofiCheckout ||
    showPaypalConfirmation ||
    isRedirecting ||
    showPaypalDirect
  );

  if (hasActiveCheckoutFlow) {
    return (
      <CheckoutFlowView
        product={cartItem.product}
        shippingData={form.shippingData}
        sellerName={sellerName}
        showKofiCheckout={showKofiCheckout}
        assignedCheckoutLink={assignedCheckoutLink}
        showPaypalConfirmation={showPaypalConfirmation}
        paypalConfirmationVariant={paypalConfirmationVariant}
        paypalConfirmationOrderId={paypalConfirmationOrderId}
        isRedirecting={isRedirecting}
        redirectingProvider={cartItem.product.checkoutFlow === 'shopify' ? 'shopify' : 'external'}
        showPaypalDirect={showPaypalDirect}
        paypalDirectEmail={paypalDirectEmail}
        paypalDirectOrderId={paypalDirectOrderId}
        onKofiClose={() => {
          setShowKofiCheckout(false);
        }}
        onPaypalConfirmationClose={() => {
          setShowPaypalConfirmation(false);
          setPaypalConfirmationOrderId(null);
          clearCart();
          router.push('/');
        }}
        onPaypalDirectClose={() => {
          setShowPaypalDirect(false);
          setPaypalDirectOrderId(null);
        }}
      />
    );
  }

  return (
    <CheckoutShippingStep
      cartItem={cartItem}
      sellerName={sellerName}
      form={form}
      isSendingEmail={isSendingEmail}
      isRedirecting={isRedirecting}
      checkoutError={checkoutError}
      onSubmit={handleContinueToCheckout}
      onPaypalBeforePayment={handlePaypalBeforePayment}
      onPaypalApiBeforePayment={handlePaypalApiBeforePayment}
      onClearCart={handleClearCart}
      onDismissCheckoutError={() => setCheckoutError('')}
      onEmailBlur={handleEmailBlur}
      emailCaptureStatus={emailCaptureStatus}
      stripeClientSecret={stripeElementsClientSecret}
      stripeSessionExpiresAt={stripeSessionExpiresAt}
      stripeFormRevision={stripeFormRevision}
      isPreloadingStripePayment={isPreloadingStripePayment}
      onStripeServerUpdateReady={handleStripeServerUpdateReady}
      onRetryStripeInitialization={() => {
        // A preloaded form not yet linked to an order is simply replaced.
        if (stripeSession.current && !stripeSession.current.orderId) {
          stripeSession.current = null;
          setStripeElementsClientSecret(null);
          setStripeSessionExpiresAt(0);
          setCheckoutError('');
          void preloadStripePaymentForm(cartItem.product);
          return;
        }
        // Keep the session identity so the server can prove it is expired
        // before replacing it. A load/network retry must reuse the session.
        setStripeElementsClientSecret(null);
        // MEDIUM-3: Reset stripeSessionExpiresAt on retry
        setStripeSessionExpiresAt(0);
        setCheckoutError('');
        setIsStripeAddressVerified(false);
      }}
      isStripeAddressVerified={isStripeAddressVerified}
      onEditStripeAddress={() => {
        // Keep the payment form on screen while the address is edited. Pay stays
        // locked until the address is saved again; an address change replaces
        // the linked form (see the address effect above).
        savedStripeOrder.current = null;
        setIsStripeAddressVerified(false);
        setCheckoutError('');
        window.requestAnimationFrame(() => {
          const input = Array.from(document.querySelectorAll<HTMLInputElement>('input[name="streetAddress"]'))
            .find(field => field.getClientRects().length > 0);
          input?.focus({ preventScroll: true });
          input?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
      }}
      onLockedStripePaymentAttempt={() => {
        setCheckoutError('Verify your delivery address before paying.');
        if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
      }}
      onStripePaymentError={setCheckoutError}
    />
  );
};

interface ProductWithSelectedSize extends Product {
  selectedSize?: string;
}

export default CheckoutPage;
