import { loadStripe, type Stripe } from '@stripe/stripe-js';

// Stripe embedded checkout (checkoutFlow === 'stripe') only.
// Must match the URL @stripe/stripe-js injects, so loadStripe() reuses our tag
// instead of downloading Stripe.js a second time.
export const STRIPE_JS_URL = 'https://js.stripe.com/clover/stripe.js';

type StripeConfig = { publishableKey?: string; error?: string };
type EarlyWindow = Window & { __comparemagStripeConfig?: Promise<StripeConfig> };

// Inline, pre-hydration script for /checkout. It runs while the HTML is still being
// parsed, before React boots and before the buyer can type in the delivery form.
// It reads the cart straight from localStorage and does nothing for other flows.
export const STRIPE_EARLY_LOAD_SCRIPT = `(function(){try{var c=JSON.parse(localStorage.getItem('comparemag_cart')||'null');if(!c||!c.product||c.product.checkoutFlow!=='stripe')return;if(!document.querySelector('script[src^="https://js.stripe.com/"]')){var s=document.createElement('script');s.src='${STRIPE_JS_URL}';s.async=true;(document.head||document.documentElement).appendChild(s);}if(!window.__comparemagStripeConfig){window.__comparemagStripeConfig=fetch('/api/config/stripe?t='+Date.now()).then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error(d.error||'Stripe is not configured');return d;});});window.__comparemagStripeConfig.catch(function(){window.__comparemagStripeConfig=undefined;});}}catch(e){}})();`;

// Start downloading the Stripe.js file right away, in parallel with the key fetch.
export function injectStripeScript(): void {
  if (typeof document === 'undefined') return;
  if (document.querySelector('script[src^="https://js.stripe.com/"]')) return;
  const script = document.createElement('script');
  script.src = STRIPE_JS_URL;
  script.async = true;
  (document.head || document.body).appendChild(script);
}

function fetchStripeConfig(): Promise<StripeConfig> {
  const w = window as EarlyWindow;
  const early = w.__comparemagStripeConfig;
  if (early) return early;
  return fetch(`/api/config/stripe?t=${Date.now()}`, { signal: AbortSignal.timeout(20000) }).then(async (response) => {
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Stripe is not configured');
    return data;
  });
}

// One shared Stripe.js load per page session, reused by the product page, the
// checkout page and the payment form.
let stripeLoad: Promise<Stripe> | null = null;

export function preloadStripe(): Promise<Stripe> {
  if (!stripeLoad) {
    injectStripeScript();
    stripeLoad = (async () => {
      const data = await fetchStripeConfig();
      if (!data.publishableKey) throw new Error(data.error || 'Stripe is not configured');
      const stripe = await loadStripe(data.publishableKey);
      if (!stripe) throw new Error('Stripe SDK did not initialize');
      return stripe;
    })();
    // A failed load must not be cached; the next attempt starts fresh.
    stripeLoad.catch(() => {
      stripeLoad = null;
      (window as EarlyWindow).__comparemagStripeConfig = undefined;
    });
  }
  return stripeLoad;
}
