/**
 * Local Stripe test mode (development only).
 *
 * Turned on by LOCAL_TEST_MODE=true in .env.local and ignored in production builds.
 * - Stripe uses LOCAL_STRIPE_SECRET_KEY / LOCAL_STRIPE_PUBLISHABLE_KEY (test keys) instead of the live keys.
 * - A placeholder product (LOCAL_TEST_PRODUCT_SLUG) exists on the Stripe Hosted checkout flow, without touching the database.
 * - Admin emails, Telegram alerts and Meta server-side purchases are skipped.
 * Orders are still written to the database, so the real order and webhook code paths run.
 */
export const LOCAL_TEST_PRODUCT_SLUG = 'local-test-stripe-hosted';

export function isLocalTestMode(): boolean {
  return process.env.NODE_ENV !== 'production' && process.env.LOCAL_TEST_MODE === 'true';
}

export function localTestProductRow() {
  return {
    id: '00000000-0000-4000-8000-00000000a11c',
    slug: LOCAL_TEST_PRODUCT_SLUG,
    title: 'LOCAL TEST – Espresso Machine (Stripe Hosted)',
    description: '<p>Placeholder product for testing the Stripe Hosted checkout locally. Pay with test card 4242 4242 4242 4242.</p>',
    price: 1.5,
    currency: 'USD',
    rating: 4.8,
    review_count: 0,
    images: ['/espersso1.jpg', '/g7x.png'],
    condition: 'new',
    category: 'Espresso Machines',
    brand: 'CompareMag',
    checkout_flow: 'stripe-hosted',
    checkout_link: null,
    reviews: [],
    meta: { published: true },
    is_featured: true,
    in_stock: true,
    collections: [],
    created_at: new Date().toISOString(),
  };
}

/** True in the browser when the page is served from this computer, so ad conversions are not sent. */
export function isLocalBrowser(): boolean {
  if (typeof window === 'undefined') return false;
  return ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
}
