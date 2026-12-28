import { STRIPE_EARLY_LOAD_SCRIPT } from '@/lib/stripe/preload';

// Stripe embedded checkout: start Stripe.js and the publishable-key fetch from the
// HTML itself, before hydration, so the SDK is loading before the buyer types
// anything. The script exits immediately for every non-Stripe checkout flow.
export default function CheckoutLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: STRIPE_EARLY_LOAD_SCRIPT }} />
      {children}
    </>
  );
}
