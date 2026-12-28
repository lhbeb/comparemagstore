// Existing Make scenario 7151344 handles Stripe success/cancel browser returns.
export const MAKE_BROWSER_RETURN_URL = 'https://hook.us2.make.com/zviw2ve359rfm1glrmtusc9vq7zwa25x';

export function makeSquareBrowserReturnUrl(orderId: string, receipt: string) {
  const url = new URL(MAKE_BROWSER_RETURN_URL);
  url.searchParams.set('result', 'success');
  // Reuse the existing Make 303 browser-return scenario without changing its
  // Stripe behavior. The opaque session_id value is decoded by /thankyou.
  url.searchParams.set('session_id', `square:${orderId}:${receipt}`);
  return url.toString();
}

export function makeBrowserReturnUrl(result: 'success' | 'cancel') {
  const sessionId = result === 'success' ? '&session_id={CHECKOUT_SESSION_ID}' : '';
  return `${MAKE_BROWSER_RETURN_URL}?result=${result}${sessionId}`;
}
