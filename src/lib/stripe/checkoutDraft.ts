import type { ShippingData } from '@/lib/shipping';

export interface StripeCheckoutDraft {
  requestId: string;
  shippingData: ShippingData;
  savedAt: number;
}

const keyFor = (slug: string) => `comparemag_stripe_draft_${slug}`;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Persist delivery details and the save-request identity in this tab only.
// Stripe client secrets are deliberately not persisted in browser storage.
export function readStripeCheckoutDraft(slug: string): StripeCheckoutDraft | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(keyFor(slug)) || 'null') as StripeCheckoutDraft | null;
    if (!value || !uuid.test(value.requestId) || Date.now() - value.savedAt > 24 * 60 * 60 * 1000) return null;
    const data = value.shippingData;
    if (!data || !['email', 'streetAddress', 'city', 'state', 'zipCode', 'countryCode', 'country'].every(field => typeof data[field as keyof ShippingData] === 'string')) return null;
    return value;
  } catch { return null; }
}

export function writeStripeCheckoutDraft(slug: string, draft: StripeCheckoutDraft): void {
  try { sessionStorage.setItem(keyFor(slug), JSON.stringify(draft)); } catch { /* Checkout remains usable when storage is blocked. */ }
}

export function clearStripeCheckoutDraft(slug: string): void {
  try { sessionStorage.removeItem(keyFor(slug)); } catch { /* Storage is optional. */ }
}

export function shippingSignature(shipping: ShippingData): string {
  return JSON.stringify(['fullName', 'email', 'countryCode', 'country', 'streetAddress', 'addressLine2', 'city', 'state', 'zipCode']
    .map(field => String(shipping[field as keyof ShippingData] || '').trim()));
}
