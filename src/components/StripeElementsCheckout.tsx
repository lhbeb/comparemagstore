"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckoutProvider,
  ExpressCheckoutElement,
  PaymentElement,
  useCheckout,
} from '@stripe/react-stripe-js/checkout';
import { loadStripe, type Stripe, type StripeCheckoutOptions, type StripeExpressCheckoutElementConfirmEvent } from '@stripe/stripe-js';
import type { ShippingData } from '@/lib/shipping';
import { RefreshCw } from 'lucide-react';
import { stripeCheckoutDiagnostic } from '@/lib/stripe/clientDiagnostics';

// Shared Stripe.js loader lives in src/lib/stripe/preload.ts (started from the
// checkout HTML before hydration). Re-exported here for existing imports.
import { preloadStripe } from '@/lib/stripe/preload';
export { preloadStripe };

// Runs a server request that changes the Checkout Session (address save,
// order link) and refreshes the mounted form. Resolves false if the form
// could not refresh, so the caller can remount it.
export type StripeServerUpdateRunner = (update: () => Promise<unknown>) => Promise<boolean>;

interface StripeElementsCheckoutProps {
  clientSecret: string;
  onServerUpdateReady?: (runner: StripeServerUpdateRunner | null) => void;
  // Bumped by the page to reload the form when a refresh in place failed.
  formRevision?: number;
  expiresAt: number;
  isAddressVerified: boolean;
  shippingData: ShippingData;
  onLockedPaymentAttempt: () => void;
  onPaymentStarted?: () => void;
  onPaymentError?: (message: string) => void;
  compact?: boolean;
  onRetry?: () => void;
}

function StripePaymentForm({
  isAddressVerified,
  shippingData,
  onLockedPaymentAttempt,
  onPaymentStarted,
  onPaymentError,
  compact = false,
  onRetry,
  expiresAt,
  onServerUpdateReady,
}: Omit<StripeElementsCheckoutProps, 'clientSecret'>) {
  const checkoutState = useCheckout();
  const loadedCheckout = checkoutState.type === 'success' ? checkoutState.checkout : null;

  // The form is mounted before the delivery address is saved. Saving it links
  // the session to the order on the server; runServerUpdate keeps this mounted
  // form (and anything the buyer already typed) in sync with that change.
  useEffect(() => {
    if (!onServerUpdateReady) return;
    if (!loadedCheckout) {
      onServerUpdateReady(null);
      return;
    }
    onServerUpdateReady(async (update) => {
      try {
        const result = await loadedCheckout.runServerUpdate(update);
        return result.type === 'success';
      } catch {
        return false;
      }
    });
    return () => onServerUpdateReady(null);
  }, [loadedCheckout, onServerUpdateReady]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState('');
  const [elementError, setElementError] = useState(false);
  const [elementReady, setElementReady] = useState(false);
  const [timeExpired, setTimeExpired] = useState(false);
  const [billingSameAsShipping, setBillingSameAsShipping] = useState(true);
  const [expressAvailable, setExpressAvailable] = useState(false);
  const checkoutLoadError = checkoutState.type === 'error' ? checkoutState.error : null;
  const submitting = useRef(false);
  const expired = timeExpired || (checkoutState.type === 'success' && checkoutState.checkout.status.type === 'expired');
  const unavailable = checkoutState.type !== 'success' || isSubmitting || !isAddressVerified || elementError || expired;

  useEffect(() => {
    setTimeExpired(false);
    if (!expiresAt) return;
    const timeout = setTimeout(() => setTimeExpired(true), Math.max(0, expiresAt * 1000 - Date.now()));
    return () => clearTimeout(timeout);
  }, [expiresAt]);

  useEffect(() => {
    if (checkoutLoadError) {
      setElementError(true);
      setMessage('The secure payment form could not load. Reload it to try again. Your delivery details are still here.');
      stripeCheckoutDiagnostic('element_load', checkoutLoadError);
    }
  }, [checkoutLoadError]);

  useEffect(() => {
    if (elementReady) return;
    const timeout = setTimeout(() => {
      setElementError(true);
      setMessage('The secure payment form is taking too long to load. Check your connection or content blocker, then reload it.');
      stripeCheckoutDiagnostic('element_load', { code: 'element_timeout', message: 'The Stripe payment form did not become ready within 20 seconds.' });
    }, 20000);
    return () => clearTimeout(timeout);
  }, [elementReady]);

  const confirmStripePayment = async (expressCheckoutConfirmEvent?: StripeExpressCheckoutElementConfirmEvent) => {
    if (submitting.current || expired) return;
    setMessage('');

    if (!isAddressVerified) {
      onLockedPaymentAttempt();
      return;
    }

    if (checkoutState.type !== 'success') {
      setMessage('Card payment is still loading. Please try again in a moment.');
      return;
    }

    submitting.current = true;
    setIsSubmitting(true);
    const stage: 'confirmation' = 'confirmation';
    try {
      const checkout = checkoutState.checkout;
      onPaymentStarted?.();
      const billingAddress = {
        name: shippingData.fullName || shippingData.email,
        address: {
          line1: shippingData.streetAddress,
          line2: shippingData.addressLine2 || undefined,
          city: shippingData.city,
          state: shippingData.state,
          postal_code: shippingData.zipCode,
          country: shippingData.countryCode,
        },
      };
      const result = await checkout.confirm({
        // The server sets return_url on the Checkout Session. Stripe rejects
        // confirmation if returnUrl is also supplied here.
        redirect: 'always',
        email: shippingData.email,
        ...(expressCheckoutConfirmEvent
          // Apple Pay / Google Pay supply the billing details from the wallet.
          ? { expressCheckoutConfirmEvent }
          // When billing differs, the Payment Element collects it so the bank's address check passes.
          : billingSameAsShipping ? { billingAddress } : {}),
      });
      if (result.type === 'error') throw Object.assign(new Error(result.error.message || 'Payment could not be completed. Please try again.'), { code: result.error.code });
    } catch (error) {
      stripeCheckoutDiagnostic(stage, error, checkoutState.checkout.id);
      const errorMessage = error instanceof Error ? error.message : 'The payment connection was interrupted. Check your connection and try again.';
      setMessage(errorMessage);
      onPaymentError?.(errorMessage);
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    event.stopPropagation();
    await confirmStripePayment();
  };

  const addressReminder = !isAddressVerified && (
    <div className="rounded-xl border border-[#163780]/15 bg-[#f0f2f9] px-4 py-3 text-sm font-medium leading-5 text-[#163780]">
      Confirm your delivery address first, then complete secure payment to reserve your order.
    </div>
  );

  return (
    <form onSubmit={handleSubmit} className={compact ? 'space-y-4' : 'space-y-5'}>
      {compact && addressReminder}
      {isAddressVerified && !expired && (
        <div className={expressAvailable ? 'space-y-3' : 'hidden'}>
          <ExpressCheckoutElement
            options={{ buttonHeight: 48, buttonType: { applePay: 'buy', googlePay: 'buy' }, buttonTheme: undefined, layout: undefined, paymentMethodOrder: undefined, paymentMethods: undefined }}
            onReady={(event) => setExpressAvailable(Boolean(event.availablePaymentMethods))}
            onConfirm={(event) => { void confirmStripePayment(event); }}
          />
          <div className="flex items-center gap-3 text-xs font-semibold uppercase tracking-wide text-gray-400">
            <span className="h-px flex-1 bg-gray-200" />Or pay with card<span className="h-px flex-1 bg-gray-200" />
          </div>
        </div>
      )}
      <label className="flex items-center gap-3 text-sm font-medium text-[#163780]">
        <input
          type="checkbox"
          className="h-5 w-5 rounded border-gray-300 accent-[#163780]"
          checked={billingSameAsShipping}
          onChange={(event) => setBillingSameAsShipping(event.target.checked)}
        />
        Billing address same as delivery address
      </label>
      <div className={compact ? 'w-full' : 'rounded-xl border border-gray-200 bg-white p-4'}>
        <PaymentElement
          key={billingSameAsShipping ? 'billing-same' : 'billing-separate'}
          onReady={() => { setElementReady(true); setElementError(false); setMessage(''); }}
          onLoadError={event => {
            setElementError(true);
            setMessage('The secure payment form could not load. Check your connection or content blocker, then retry.');
            stripeCheckoutDiagnostic('element_load', event.error);
          }}
          options={{
            // These values are supplied from the saved address at confirm().
            // Stripe rejects overrides unless its own duplicate fields are off.
            fields: {
              billingDetails: billingSameAsShipping
                ? { name: 'never', email: 'never', address: 'never' }
                : { name: 'auto', email: 'never', address: 'auto' },
            },
            layout: {
              type: 'accordion',
              radios: false,
              spacedAccordionItems: !compact,
            },
          }}
        />
      </div>

      {!compact && addressReminder}

      {message && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
          {message}
        </div>
      )}
      {expired && <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        <p>This secure payment session has expired. Your delivery details are still here.</p>
        <button type="button" onClick={onRetry} className="mt-2 inline-flex items-center gap-2 font-semibold underline"><RefreshCw className="h-4 w-4" />Restart secure payment</button>
      </div>}
      {elementError && !expired && <button type="button" onClick={onRetry} className="inline-flex items-center gap-2 text-sm font-semibold text-[#163780]"><RefreshCw className="h-4 w-4" />Reload payment form</button>}

      {checkoutState.type === 'success' && (
        <div className="flex items-center justify-between text-base font-semibold text-[#163780]">
          <span>Total</span>
          <span>{checkoutState.checkout.total.total.amount}</span>
        </div>
      )}

      <button
        type="submit"
        disabled={unavailable}
        className={`w-full rounded-xl px-6 py-4 text-base font-bold text-white transition-colors focus:outline-none focus:ring-4 focus:ring-[#163780] focus:ring-offset-2 ${
          unavailable
            ? 'cursor-not-allowed bg-gray-400'
            : 'bg-[#163780] hover:bg-[#0D1321]'
        }`}
      >
        {isSubmitting ? 'Processing payment...' : 'Pay securely'}
      </button>
    </form>
  );
}

export default function StripeElementsCheckout(props: StripeElementsCheckoutProps) {
  const [stripePromise, setStripePromise] = useState<Promise<Stripe | null> | null>(null);
  const [configError, setConfigError] = useState('');
  const [initializationAttempt, setInitializationAttempt] = useState(0);

  useEffect(() => {
    let mounted = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      controller.abort();
      if (mounted) setConfigError('The secure payment form is taking too long to load. Check your connection or content blocker, then retry.');
    }, 20000);

    const loadConfig = async () => {
      try {
        const stripe = await preloadStripe();
        if (mounted && !controller.signal.aborted) setStripePromise(Promise.resolve(stripe));
      } catch (error) {
        console.error('Failed to load Stripe config:', error);
        if (mounted) stripeCheckoutDiagnostic('configuration', error);
        if (mounted) {
          setConfigError('We could not connect to secure card payment. Check your connection or content blocker, then retry. Your delivery details are still here.');
        }
      } finally { clearTimeout(timeout); }
    };

    loadConfig();
    return () => {
      mounted = false;
      controller.abort();
      clearTimeout(timeout);
    };
  }, [initializationAttempt]);

  const retryInitialization = () => {
    setConfigError('');
    setStripePromise(null);
    setInitializationAttempt(attempt => attempt + 1);
  };

  const options = useMemo<StripeCheckoutOptions>(() => ({
    clientSecret: props.clientSecret,
    elementsOptions: {
    ...(props.compact ? {
      fonts: [{ cssSrc: 'https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&display=swap' }],
    } : {}),
    appearance: {
      theme: 'stripe',
      variables: {
        colorPrimary: '#163780',
        borderRadius: '10px',
        fontFamily: 'Inter, system-ui, sans-serif',
        ...(props.compact ? {
          fontFamily: '"DM Sans", system-ui, sans-serif',
          fontSizeBase: '16px',
          fontSizeSm: '16px',
          fontSizeXs: '14px',
          fontSize2Xs: '14px',
          fontSize3Xs: '14px',
          fontLineHeight: '1.5',
          fontWeightMedium: '600',
          fontWeightBold: '700',
          borderRadius: '12px',
          gridRowSpacing: '24px',
          gridColumnSpacing: '16px',
        } : {}),
      },
      ...(props.compact ? {
        labels: 'above',
        rules: {
          '.Input': {
            fontSize: '16px',
            lineHeight: '24px',
            padding: '16px',
            border: '2px solid #e5e7eb',
            boxShadow: 'none',
            letterSpacing: '0',
          },
          '.Input:focus': {
            borderColor: '#163780',
            boxShadow: '0 0 0 2px #163780',
          },
          '.Label': {
            fontSize: '14px',
            fontWeight: '600',
            lineHeight: '20px',
            marginBottom: '12px',
            color: '#163780',
            letterSpacing: '0',
          },
          '.TabLabel, .AccordionItem, .PickerItem, .PickerAction, .BlockAction, .CheckboxLabel': {
            fontSize: '16px',
            lineHeight: '24px',
            letterSpacing: '0',
          },
          '.RadioIcon': { width: '20px' },
        },
      } : {}),
    },
    },
  }), [props.clientSecret, props.compact]);

  if (configError) {
    return (
      <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-medium text-red-700">
        <p>{configError}</p>
        <button type="button" onClick={retryInitialization} className="mt-3 inline-flex items-center gap-2 font-semibold underline"><RefreshCw className="h-4 w-4" />Retry secure payment</button>
      </div>
    );
  }

  if (!stripePromise) {
    return (
      <div className="rounded-xl border border-gray-200 bg-white p-6">
        <p role="status" className="mb-4 text-sm text-gray-600">Loading secure payment...</p>
        <div className="mb-4 h-4 w-40 animate-pulse rounded bg-gray-200" />
        <div className="space-y-3">
          <div className="h-12 animate-pulse rounded-lg bg-gray-100" />
          <div className="h-28 animate-pulse rounded-lg bg-gray-100" />
        </div>
      </div>
    );
  }

  return (
    <CheckoutProvider key={`${props.clientSecret}:${props.formRevision || 0}`} stripe={stripePromise} options={options}>
      <StripePaymentForm
        expiresAt={props.expiresAt}
        isAddressVerified={props.isAddressVerified}
        shippingData={props.shippingData}
        onLockedPaymentAttempt={props.onLockedPaymentAttempt}
        onPaymentStarted={props.onPaymentStarted}
        onPaymentError={props.onPaymentError}
        compact={props.compact}
        onRetry={props.onRetry || retryInitialization}
        onServerUpdateReady={props.onServerUpdateReady}
      />
    </CheckoutProvider>
  );
}
