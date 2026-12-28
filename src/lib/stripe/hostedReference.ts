import { createHash } from 'node:crypto';

export function hostedCheckoutDescription(_customerName: string | null, _createdAt: string | null, paymentReference: string) {
  // Keep Stripe's customer-facing descriptor generic. The order/product records
  // remain in CompareMag and are resolved through the payment reference only.
  return `Merchandise order · ${paymentReference}`;
}

// Stable customer-facing reference. Order and catalog records stay in the store.
export function hostedPaymentReference(orderId: string) {
  return 'PAY-' + createHash('sha256').update('hosted-payment/' + orderId).digest('hex').slice(0, 24);
}

export const COMPAREMAG_BROWSER_WEBHOOK = 'https://hook.us2.make.com/eomw2y1x468bhol8wapaoictqoiba22q';
const COMPAREMAG_RETURN_WEBHOOK = 'https://hook.us2.make.com/zviw2ve359rfm1glrmtusc9vq7zwa25x';

// Existing sessions also use this public Make webhook for their return trip.
export function hostedReturnUrls(origin: string) {
  if (origin === 'https://comparemag.com' || origin === 'https://www.comparemag.com') {
    const hook = COMPAREMAG_RETURN_WEBHOOK;
    return {
      success_url: hook + '?result=success&session_id={CHECKOUT_SESSION_ID}',
      cancel_url: hook + '?result=cancel',
    };
  }
  return {
    success_url: origin + '/thankyou?session_id={CHECKOUT_SESSION_ID}',
    cancel_url: origin + '/checkout?payment=cancelled&provider=stripe-hosted',
  };
}
