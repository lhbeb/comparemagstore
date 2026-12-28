// Browser-only: remembers the unpaid Stripe Hosted order for a product in this tab,
// so Back from checkout.stripe.com or a second tap reuses it instead of creating a duplicate.
const keyFor = (slug: string) => `comparemag_hosted_order_${slug}`;

export function readHostedDrawerOrder(slug: string): string | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(keyFor(slug)) || 'null') as { orderId?: string; savedAt?: number } | null;
    if (!value?.orderId || !value.savedAt || Date.now() - value.savedAt > 24 * 60 * 60 * 1000) return null;
    return value.orderId;
  } catch { return null; }
}

export function writeHostedDrawerOrder(slug: string, orderId: string): void {
  try { sessionStorage.setItem(keyFor(slug), JSON.stringify({ orderId, savedAt: Date.now() })); } catch { /* optional */ }
}

export function clearHostedDrawerOrder(slug: string): void {
  try { sessionStorage.removeItem(keyFor(slug)); } catch { /* optional */ }
}

/** Starts Stripe Hosted checkout for a product and returns the checkout.stripe.com URL. */
export async function startHostedCheckout(slug: string, googleAdsAttribution: unknown): Promise<{ url: string; orderId: string }> {
  const response = await fetch('/api/stripe-hosted/quick-checkout', {
    method: 'POST',
    signal: AbortSignal.timeout(25000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ slug, orderId: readHostedDrawerOrder(slug), googleAdsAttribution }),
  }).catch((error: unknown) => {
    const timedOut = error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name);
    throw new Error(timedOut
      ? 'The secure payment page is taking too long to open. Please tap Checkout again.'
      : 'We couldn’t reach the payment page. Check your connection and tap Checkout again.');
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.url || !data.orderId) throw new Error(data.error || 'We couldn’t open the secure payment page. Please try again.');
  writeHostedDrawerOrder(slug, data.orderId);
  return { url: data.url, orderId: data.orderId };
}
