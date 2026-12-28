import { createHash } from 'node:crypto';
import type { ShippingData } from '@/lib/shipping';
import { shippingSignature } from './checkoutDraft';

/** A lost response can be replayed without inserting another pending order. */
export function stripeOrderDraftIdentity(requestId: unknown, product: { slug: string; price: number; currency?: string }, shipping: ShippingData) {
  if (typeof requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)) return null;
  const fingerprint = createHash('sha256').update(JSON.stringify([
    'comparemag-stripe-order-v1', requestId, product.slug, Number(product.price), product.currency || 'USD', shippingSignature(shipping),
  ])).digest('hex');
  const id = `${fingerprint.slice(0, 8)}-${fingerprint.slice(8, 12)}-5${fingerprint.slice(13, 16)}-a${fingerprint.slice(17, 20)}-${fingerprint.slice(20, 32)}`;
  return { id, fingerprint };
}
