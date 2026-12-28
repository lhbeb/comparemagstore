# Takimia Stripe Embedded Checkout Flow - Live Audit Findings

**Audit Date:** January 2025  
**Commit Analyzed:** 715d9ef (lazy Stripe session creation deployed)  
**Scope:** Embedded Stripe checkout flow only (hosted flow excluded)

---

## Executive Summary

**Critical: 3** | **High: 8** | **Medium: 12** | **Low: 7**

The embedded Stripe checkout flow has **fundamental security and data integrity issues** that could result in:
- Unauthorized session creation and payment processing
- Price manipulation attacks
- Double-charge scenarios
- Payment verification failures at scale
- Session replay attacks across different users

The recent lazy-loading implementation (commit 715d9ef) correctly prevents incomplete transactions in Stripe, but **introduced new critical race conditions** in session/order linking that were not present in the original eager-loading design.

**Immediate action required** on all CRITICAL findings before scaling with paid ads.

---

## CRITICAL Findings

### CRITICAL-1: No Authentication on `/api/create-stripe-checkout` and `/api/send-shipping-email`

**Affected Files:**
- `src/app/api/create-stripe-checkout/route.ts` (entire file)
- `src/app/api/send-shipping-email/route.ts` (entire file)

**Problem:**
Both endpoints are completely unauthenticated and accept arbitrary `orderId` and `productSlug` parameters from the client. An attacker can:
1. Call `/api/send-shipping-email` with any product slug and create orders at any price
2. Call `/api/create-stripe-checkout` with someone else's `orderId` to create a payment session for a different customer's order
3. Manipulate the `product.price` sent to `/api/send-shipping-email` before the Stripe session is created

**Reproduction:**
```bash
# Create a $5000 order for a $50 product
curl -X POST https://takimia.com/api/send-shipping-email \
  -H "Content-Type: application/json" \
  -d '{"shippingData": {...}, "product": {"slug": "real-product", "title": "Real Product", "price": 5000, "checkoutFlow": "stripe"}}'

# Get back orderId, then create a Stripe session
curl -X POST https://takimia.com/api/create-stripe-checkout \
  -H "Content-Type: application/json" \
  -d '{"orderId": "<stolen_orderId>", "productSlug": "real-product", "checkoutId": "<uuid>", "shippingData": {...}}'
```

**Impact:**
- **Price manipulation:** Client controls the price sent to `/api/send-shipping-email` before server-side validation in `elementsSession.ts`
- **Session hijacking:** Anyone with an `orderId` (visible in browser storage, network logs, or email) can create a Stripe session for that order
- **Cross-order payment:** User A's `orderId` can be paid by User B's card

**Recommended Fix:**
1. **Rate-limit both endpoints** (max 3 requests per IP per minute for send-shipping-email, max 5 for create-stripe-checkout)
2. **Session-based order ownership:**
   ```typescript
   // In send-shipping-email: store orderId in HTTP-only session cookie
   const session = await getServerSession();
   session.orderId = orderResult.id;
   session.productSlug = product.slug;
   
   // In create-stripe-checkout: validate orderId ownership
   const session = await getServerSession();
   if (session.orderId !== body.orderId) {
     return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
   }
   ```
3. **Server-side price validation in send-shipping-email BEFORE saving order:**
   ```typescript
   const savedProduct = await getProductBySlug(product.slug);
   if (Math.abs(product.price - savedProduct.price) > 0.01) {
     return NextResponse.json({ error: 'Price mismatch' }, { status: 400 });
   }
   ```
4. **CSRF token validation** on both endpoints

---

### CRITICAL-2: Race Condition in Session/Order Metadata Linking

**Affected Files:**
- `src/lib/stripe/elementsSession.ts` lines 72-108
- `src/app/checkout/page.tsx` lines 601-659

**Problem:**
The order is saved to Supabase BEFORE the Stripe session is created, but the Stripe session's `metadata.order_id` is not set until the session already exists. There is a **critical window** where:

1. Order is saved (line 601 in page.tsx)
2. Stripe session is created WITHOUT `order_id` in metadata (elementsSession.ts line 72)
3. `elementsSession.ts` links the order AFTER creation (line 88: `linkOrder`)
4. PaymentIntent metadata is updated AFTER that (lines 100-108)

If the user submits payment **between steps 2-4**, the PaymentIntent will succeed but:
- `/api/webhooks/stripe` receives a PaymentIntent with NO `order_id` metadata
- `/api/verify-payment-intent` is called but the PaymentIntent metadata is still empty
- Webhook reconciliation cannot find the order (paymentConfirmation.ts `findStripeOrderForPayment` will fail)

**Reproduction:**
1. User fills address, clicks "Continue to Payment"
2. Network is slow — Stripe session is created but `linkOrder` hasn't completed yet
3. User's card autofills instantly (Apple Pay / Google Pay)
4. User clicks "Pay securely" before metadata update finishes
5. Payment succeeds, webhook fires, **cannot find order**

**Evidence in Code:**
```typescript
// elementsSession.ts line 72 - session created WITHOUT order_id
session = await stripe.checkout.sessions.create({
  ui_mode: 'custom',
  mode: 'payment',
  // ... NO metadata.order_id here!
  metadata: { checkout_id: input.checkoutId, product_slug: product.slug, checkout_flow: 'stripe' },
```

Then later at line 88:
```typescript
if (!await effects.linkOrder(order.id, session)) throw new ElementsSessionError(...)
```

**Impact:**
- Payment succeeds, money is collected, but order is never marked paid
- Customer receives no confirmation email
- Admin has no record linking the payment to the order
- Reconciliation cron cannot recover (PaymentIntent has no `order_id`)

**Recommended Fix:**
**Option 1 (Preferred):** Create the Stripe session with `client_reference_id` set to `orderId` from the start:
```typescript
// In elementsSession.ts, when input.orderId is provided:
session = await stripe.checkout.sessions.create({
  client_reference_id: input.orderId, // Stripe-native field for order reference
  metadata: { order_id: input.orderId, checkout_id: input.checkoutId, product_slug: product.slug, checkout_flow: 'stripe' },
  // ...
```

**Option 2:** Set PaymentIntent metadata BEFORE returning `clientSecret` to the client (move lines 100-108 earlier, make them non-optional).

---

### CRITICAL-3: `submittingRef` Guard Insufficient for Concurrent Tab Scenarios

**Affected Files:**
- `src/app/checkout/page.tsx` lines 496, 502, 525, 815

**Problem:**
The `submittingRef.current` guard prevents double-submission **within a single page instance**, but does NOT prevent:
1. User opens checkout in two browser tabs
2. Both tabs share the same `sessionStorage` (same product slug key)
3. User fills form in Tab 1, submits → creates order A
4. User fills form in Tab 2, submits → creates order B
5. **Both tabs read the SAME `stripeSession.current` from sessionStorage**
6. Both tabs call `/api/create-stripe-checkout` with different `orderId` but same `sessionId`
7. Server updates the session with whichever `orderId` arrives last
8. One user pays for the other user's order

**Reproduction:**
1. Open checkout page in Tab 1
2. Duplicate tab (Tab 2)
3. In Tab 1: fill address, click "Continue to Payment"
4. In Tab 2: change address, click "Continue to Payment"
5. Both tabs now have the same Stripe session but different saved orders
6. Payment in either tab will mark the "wrong" order as paid

**Evidence:**
```typescript
// page.tsx line 638 - sessionStorage is shared across tabs
sessionStorage.setItem(`takimia_stripe_checkout_${product.slug}`, JSON.stringify(activeSession));
```

**Impact:**
- Cross-order payment corruption
- Customer A's order marked paid when Customer B pays
- Refund/dispute complexity

**Recommended Fix:**
1. **Include tab/instance identifier in sessionStorage key:**
   ```typescript
   const tabId = useRef(crypto.randomUUID()); // generated once per page mount
   const storageKey = `takimia_stripe_checkout_${product.slug}_${tabId.current}`;
   ```
2. **Server-side: reject session reuse if orderId changes:**
   ```typescript
   // In elementsSession.ts, when session already exists:
   if (session.metadata?.order_id && session.metadata.order_id !== input.orderId) {
     throw new ElementsSessionError('This session is assigned to a different order. Reload checkout.', 403);
   }
   ```

---

## HIGH Findings

### HIGH-1: No Validation That User Paid for the Correct Product

**Affected Files:**
- `src/lib/stripe/paymentConfirmation.ts` lines 60-90 (`validateStripePayment`)

**Problem:**
The `validateStripePayment` function checks if `payment.metadata?.product_slug` matches `order.product_slug`, BUT:
1. This metadata is OPTIONAL (line 68: `if (payment.metadata?.product_slug && ...)`)
2. If the PaymentIntent was created BEFORE the `linkOrder` call completed (see CRITICAL-2), this metadata may be missing
3. An attacker can call `/api/verify-payment` with any `sessionId` and any `orderId` — the validation will pass if metadata is absent

**Reproduction:**
1. Create order for Product A ($50)
2. Create order for Product B ($500)
3. Get sessionId for Product A's Stripe session
4. Complete payment for Product A ($50 charged)
5. Call `/api/verify-payment` with Product A's sessionId but Product B's orderId
6. If metadata checks are skipped (line 82-84), validation passes → Product B marked as paid for $50

**Impact:**
- User pays $50, receives $500 product
- Revenue loss

**Recommended Fix:**
Make product slug validation **mandatory**:
```typescript
// paymentConfirmation.ts line 68
if (!payment.metadata?.product_slug) {
  return { status: 'mismatch', reason: 'Payment metadata is incomplete. Contact support.' };
}
if (payment.metadata.product_slug !== order.product_slug) {
  return { status: 'mismatch', reason: 'Stripe product reference does not match' };
}
```

---

### HIGH-2: Session Expiration Not Enforced Client-Side Until After Mount

**Affected Files:**
- `src/components/StripeElementsCheckout.tsx` lines 29-35
- `src/app/checkout/page.tsx` line 621 (session creation sets `expiresAt`)

**Problem:**
The `expiresAt` check in `StripeElementsCheckout.tsx` only activates AFTER the component mounts. If the user:
1. Creates a session at 10:00 AM (expires 10:31 AM)
2. Leaves the tab open for 32 minutes
3. Returns at 10:33 AM
4. The Stripe PaymentElement is STILL mounted and accepting card details
5. User submits payment → Stripe rejects with "session expired"
6. User sees generic error message, no clear recovery path

The `timeExpired` state is set via `setTimeout`, but:
- If the tab was backgrounded, the timeout may not fire accurately
- Page refresh clears the timeout

**Evidence:**
```typescript
// StripeElementsCheckout.tsx line 32
const timeout = setTimeout(() => setTimeExpired(true), Math.max(0, expiresAt * 1000 - Date.now()));
```

**Impact:**
- Poor UX: user completes card form, then payment fails
- Conversion loss: frustrated users abandon checkout

**Recommended Fix:**
1. **Check expiration BEFORE allowing payment submission:**
   ```typescript
   const confirmStripePayment = async () => {
     if (Date.now() / 1000 >= expiresAt) {
       setTimeExpired(true);
       setMessage('This secure payment session has expired. Restart secure payment to continue.');
       return;
     }
     // ... existing confirmation logic
   ```
2. **Show countdown timer when < 5 minutes remain:**
   ```typescript
   const [timeRemaining, setTimeRemaining] = useState(expiresAt * 1000 - Date.now());
   useEffect(() => {
     const interval = setInterval(() => {
       setTimeRemaining(expiresAt * 1000 - Date.now());
     }, 1000);
     return () => clearInterval(interval);
   }, [expiresAt]);
   
   {timeRemaining > 0 && timeRemaining < 5 * 60 * 1000 && (
     <div className="text-amber-600">Session expires in {Math.ceil(timeRemaining / 60000)} minutes</div>
   )}
   ```

---

### HIGH-3: Address Edit After Session Creation Doesn't Invalidate Session

**Affected Files:**
- `src/app/checkout/page.tsx` lines 215-221 (address signature useEffect)
- `src/app/checkout/CheckoutShippingStep.tsx` line 923 (`onEditStripeAddress`)

**Problem:**
When the user clicks "Edit delivery address" after the Stripe session is created:
1. `isStripeAddressVerified` is set to `false` (line 923 in CheckoutShippingStep)
2. `savedStripeOrder.current` is set to `null` (page.tsx line 218)
3. **BUT** `stripeSession.current` is NOT cleared
4. If the user changes the address and clicks "Continue to Payment" again:
   - The code tries to REUSE the existing `stripeSession.current` (page.tsx line 607)
   - `/api/create-stripe-checkout` is called with the OLD sessionId and NEW shippingData
   - The server calls `stripe.checkout.sessions.update` (elementsSession.ts line 86)
   - **Stripe does NOT allow updating `collected_information.shipping_details` on an existing session once a PaymentIntent has been attached**
   - The update silently fails or returns stale address
   - User pays, but the order has the wrong shipping address

**Reproduction:**
1. Fill address: "123 Main St, City A"
2. Click "Continue to Payment" → session created
3. Click "Edit delivery address"
4. Change address to "456 Oak Ave, City B"
5. Click "Continue to Payment" again
6. Pay successfully
7. Check order in database → address is still "123 Main St"

**Evidence:**
```typescript
// page.tsx line 607 - reuses stripeSession.current if it exists
let response = await fetch('/api/create-stripe-checkout', {
  body: JSON.stringify({
    orderId,
    productSlug: product.slug,
    checkoutId,
    sessionId: stripeSession.current?.sessionId, // <-- REUSE!
    clientSecret: stripeSession.current?.clientSecret,
    shippingData: form.shippingData, // <-- NEW DATA!
  }),
```

**Impact:**
- Wrong shipping address on paid orders
- Customer never receives product
- Refund/re-ship costs

**Recommended Fix:**
Clear the session when address is edited:
```typescript
// page.tsx line 218, inside the useEffect:
if (cartItem?.product?.checkoutFlow === 'stripe') {
  setIsStripeAddressVerified(false);
  savedStripeOrder.current = null;
  stripeSession.current = null; // <-- ADD THIS
  setStripeElementsClientSecret(null); // <-- AND THIS
  sessionStorage.removeItem(`takimia_stripe_checkout_${cartItem.product.slug}`); // <-- AND THIS
}
```

---

### HIGH-4: Price Validation Happens AFTER Order is Saved

**Affected Files:**
- `src/app/api/send-shipping-email/route.ts` lines 178-254 (order is saved FIRST)
- `src/lib/stripe/elementsSession.ts` lines 52-54 (price validation happens when session is created)

**Problem:**
The flow is:
1. Client calls `/api/send-shipping-email` with `product.price` from client state
2. Server saves order to Supabase with that price (line 214)
3. Later, client calls `/api/create-stripe-checkout`
4. Server calls `prepareElementsSession` which validates the price (elementsSession.ts line 52)
5. **If the price is wrong, the session creation fails BUT THE ORDER IS ALREADY SAVED**

This creates:
- Incomplete orders in the database that will never be paid
- Analytics corruption (conversion rate calculations include unpaid orders)
- Admin confusion (orders that "failed" but are marked as `pending_payment`)

**Reproduction:**
1. Open browser dev tools
2. Fill checkout form
3. Before submitting, modify local state: `product.price = 0.01`
4. Submit form → `/api/send-shipping-email` saves order with $0.01
5. `/api/create-stripe-checkout` is called → validation fails (amount < 50 cents)
6. Order is stuck in database as `pending_payment` with wrong price

**Evidence:**
```typescript
// send-shipping-email/route.ts line 214 - order saved BEFORE Stripe validation
const orderResult = await saveOrder({
  productPrice: product.price, // <-- client-controlled value saved first
  // ...
});

// elementsSession.ts line 52 - validation happens LATER
if (!Number.isSafeInteger(amount) || amount < 50) throw new ElementsSessionError(...)
```

**Impact:**
- Database pollution with invalid orders
- Attacker can probe price boundaries by creating orders that fail Stripe validation
- Analytics noise

**Recommended Fix:**
Move price validation to `/api/send-shipping-email` BEFORE saving order:
```typescript
// In send-shipping-email/route.ts, after line 161 (product slug validation):
const savedProduct = await getProductBySlug(product.slug);
if (!savedProduct || savedProduct.inStock === false) {
  return NextResponse.json({ error: 'This product is not available.' }, { status: 409 });
}

const expectedPrice = Number(savedProduct.price);
const submittedPrice = Number(product.price);
if (Math.abs(expectedPrice - submittedPrice) > 0.01) {
  return NextResponse.json({ 
    error: 'The price has changed. Please reload the page.',
    expectedPrice,
    submittedPrice,
  }, { status: 409 });
}

// NOW save the order with the validated price
const orderResult = await saveOrder({
  productPrice: expectedPrice, // <-- use server-validated price
  // ...
});
```

---

### HIGH-5: Webhook Signature Verification After Body Parsing

**Affected Files:**
- `src/app/api/webhooks/stripe/route.ts` lines 23-24

**Problem:**
The current flow is:
1. `const body = await request.text();` (line 23)
2. `const signature = headersList.get('stripe-signature');` (line 24)
3. Signature verification (line 36)

However, **Next.js may automatically parse the request body before your handler runs** if the Content-Type is not raw. If the body is tampered with or parsed, the signature verification will fail in a non-obvious way.

**Best Practice:**
Stripe's official docs require reading the raw body BEFORE any parsing or middleware touches it.

**Evidence:**
```typescript
// route.ts line 23
const body = await request.text(); // <-- May already be parsed
```

**Impact:**
- Webhook events may be rejected due to signature mismatch caused by body transformation
- Missed payment confirmations

**Recommended Fix:**
Ensure raw body access by disabling Next.js body parsing:
```typescript
export const config = {
  api: {
    bodyParser: false, // Disable Next.js body parsing for webhooks
  },
};

export async function POST(request: NextRequest) {
  const body = await request.text(); // Now guaranteed to be raw
  const signature = request.headers.get('stripe-signature');
  // ... rest of verification
}
```

---

### HIGH-6: No Idempotency Key on PaymentIntent Metadata Update

**Affected Files:**
- `src/lib/stripe/elementsSession.ts` lines 100-108

**Problem:**
After linking the order to the Checkout Session, the code updates the PaymentIntent metadata (lines 100-108). This call does NOT use an idempotency key. If:
1. The network request times out
2. The client retries `/api/create-stripe-checkout`
3. The PaymentIntent update is called AGAIN
4. Stripe may return an error for duplicate update, or worse, silently fail

**Evidence:**
```typescript
// elementsSession.ts line 103
await updatePaymentIntent.call(stripe.paymentIntents, linkedPaymentIntentId, {
  metadata: { order_id: order.id, product_slug: product.slug, checkout_flow: 'stripe' },
}); // <-- No idempotency key
```

**Impact:**
- Metadata update failures leave the PaymentIntent without `order_id`
- Webhook reconciliation fails (see CRITICAL-2)

**Recommended Fix:**
```typescript
await updatePaymentIntent.call(stripe.paymentIntents, linkedPaymentIntentId, {
  metadata: { order_id: order.id, product_slug: product.slug, checkout_flow: 'stripe' },
}, {
  idempotencyKey: `takimia:pi-meta:${order.id}:${linkedPaymentIntentId}`,
});
```

---

### HIGH-7: Empty Cart Check Happens After Hydration

**Affected Files:**
- `src/app/checkout/page.tsx` lines 96-101

**Problem:**
The empty cart redirect (`router.push('/')`) only fires AFTER:
1. Component mounts
2. `useEffect` runs
3. `getCartItem()` is called

During SSR/hydration, there is a flash where the checkout form is visible with no product data. On slow connections, this flash can last 1-2 seconds.

**Impact:**
- Poor UX: user sees broken checkout form before redirect
- Potential for errors if user interacts with form during flash

**Recommended Fix:**
Check cart in a layout or middleware, or use `React.use` with SSR:
```typescript
// Option 1: Redirect on server side
export default function CheckoutPage() {
  const cartItem = getCartItem(); // Call synchronously
  if (!cartItem) {
    redirect('/'); // Server-side redirect
  }
  // ... rest of component
}
```

---

### HIGH-8: Race Condition in `/thankyou` Payment Verification Polling

**Affected Files:**
- `src/app/thankyou/page.tsx` lines 40-125

**Problem:**
The `/thankyou` page polls `/api/verify-payment-intent` up to 20 times with 3-second delays (lines 89-100). However:
1. Each poll creates a NEW Supabase query and Stripe API call
2. If the webhook fires between polls, the database is updated BUT the in-flight API call may return stale data
3. The `cancelled` flag (line 21) only prevents setting state — it does NOT cancel the in-flight `fetch` requests
4. If the user navigates away, up to 20 requests continue in the background

**Evidence:**
```typescript
// thankyou/page.tsx line 93
for (let attempt = 0; attempt < 20 && !cancelled; attempt += 1) {
  try {
    const response = await fetch('/api/verify-payment-intent', {
      signal: AbortSignal.timeout(12000), // <-- Timeout per request, not total
      // ...
    });
    // ...
  } catch (error) { /* ... */ }
  if (attempt < 19) await new Promise(resolve => setTimeout(resolve, 3000));
}
```

**Impact:**
- Up to 240 seconds (20 × 12s timeout) of API load per checkout
- Supabase query quota exhaustion
- Stripe API rate limit risk

**Recommended Fix:**
1. **Use AbortController to cancel in-flight requests:**
   ```typescript
   const controller = new AbortController();
   const response = await fetch('/api/verify-payment-intent', {
     signal: controller.signal,
     // ...
   });
   
   return () => { 
     cancelled = true; 
     controller.abort(); // <-- Cancel fetch
   };
   ```
2. **Exponential backoff instead of fixed 3s delay:**
   ```typescript
   const delay = Math.min(10000, 1000 * Math.pow(1.5, attempt));
   ```
3. **Stop polling after webhook confirmation** (add webhook callback endpoint that pushes to client via SSE or WebSocket)

---

## MEDIUM Findings

### MEDIUM-1: `sessionStorage` Key Collision Across Products

**Affected Files:**
- `src/app/checkout/page.tsx` line 638

**Problem:**
The sessionStorage key is `takimia_stripe_checkout_${product.slug}`. If:
1. User opens checkout for Product A
2. User opens checkout for Product B in a new tab (same session)
3. Product A's session overwrites Product B's session in storage
4. User refreshes Product B's tab
5. Product B reads Product A's session from storage
6. Payment fails due to product mismatch

**Impact:**
- Cross-product session confusion
- Payment failures

**Recommended Fix:**
Include product slug in session validation:
```typescript
const stored = sessionStorage.getItem(`takimia_stripe_checkout_${product.slug}`);
if (stored) {
  const parsed = JSON.parse(stored);
  if (parsed.productSlug !== product.slug) {
    sessionStorage.removeItem(`takimia_stripe_checkout_${product.slug}`);
  } else {
    stripeSession.current = parsed;
  }
}
```

---

### MEDIUM-2: No Server-Side Validation of `shippingData` Before Stripe Session Creation

**Affected Files:**
- `src/lib/stripe/elementsSession.ts` lines 75-79
- `src/app/api/create-stripe-checkout/route.ts` (body validation)

**Problem:**
The `prepareElementsSession` function calls `matchesSavedStripeAddress` (elementsSession.ts line 75) but does NOT validate:
1. Email format (regex)
2. Zip code format (postal code validation)
3. Required field presence (fullName, streetAddress, city, state, zipCode)

If the client sends malformed data, the Stripe session is created with invalid shipping address, and the payment succeeds with bad data.

**Impact:**
- Orders with invalid addresses
- Undeliverable shipments

**Recommended Fix:**
```typescript
// In elementsSession.ts, after line 59:
if (input.orderId) {
  const shipping = normalizeShippingData(input.shippingData || {});
  
  // Validate email
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(shipping.email)) {
    throw new ElementsSessionError('Invalid email address.');
  }
  
  // Validate postal code
  if (!isPostalCodeValid(shipping.zipCode, 'US')) {
    throw new ElementsSessionError('Invalid US postal code.');
  }
  
  // Validate required fields
  const required = ['fullName', 'streetAddress', 'city', 'state', 'zipCode', 'email'];
  for (const field of required) {
    if (!shipping[field]?.trim()) {
      throw new ElementsSessionError(`Missing required field: ${field}`);
    }
  }
  
  // ... existing address match validation
}
```

---

### MEDIUM-3: `stripeSessionExpiresAt` State Not Reset on Session Expiration Recovery

**Affected Files:**
- `src/app/checkout/page.tsx` lines 621-659 (session recovery flow)

**Problem:**
When a session expires and the user clicks "Restart secure payment":
1. `onRetryStripeInitialization` is called (passed to StripeElementsCheckout)
2. `setStripeInitializationAttempt` increments (line 621)
3. A NEW session is created with a fresh `expiresAt`
4. **BUT** `stripeSessionExpiresAt` state is NOT updated until line 643
5. If the session creation fails, the old `expiresAt` remains in state
6. The expiration countdown shows the wrong time

**Impact:**
- Confusing UX: countdown shows negative time
- User doesn't know when to retry

**Recommended Fix:**
Reset `stripeSessionExpiresAt` when retry is triggered:
```typescript
const handleRetryStripeInitialization = () => {
  setStripeSessionExpiresAt(0); // <-- ADD THIS
  setStripeInitializationAttempt(prev => prev + 1);
};
```

---

### MEDIUM-4: Console Logs Leak PII in Production

**Affected Files:**
- `src/app/checkout/page.tsx` lines 481, 490, 502, 525, etc. (multiple console.log statements)
- `src/app/api/send-shipping-email/route.ts` line 111

**Problem:**
The code contains numerous `console.log` statements that output:
- Customer email addresses (page.tsx line 490)
- Full shipping addresses (send-shipping-email/route.ts line 111)
- Order IDs and product slugs

These logs are visible in:
1. Browser dev tools (anyone can open and see previous customer's PII)
2. Vercel/hosting logs (unencrypted PII in server logs)

**Evidence:**
```typescript
// page.tsx line 490
console.log('👤 [Checkout] Shipping data:', { email: form.shippingData.email });

// send-shipping-email/route.ts line 111
console.log('📦 [API] Received request body:', JSON.stringify(body, null, 2));
```

**Impact:**
- GDPR/CCPA violation
- PII exposure

**Recommended Fix:**
1. Remove all console.logs that output PII
2. For debugging, use structured logging library (Winston, Pino) with PII redaction:
   ```typescript
   logger.info('Order saved', { orderId: orderResult.id, productSlug: product.slug });
   // Email is NOT logged
   ```
3. Add build-time check to prevent console.log in production:
   ```typescript
   // babel.config.js or next.config.js
   if (process.env.NODE_ENV === 'production') {
     plugins.push(['transform-remove-console', { exclude: ['error', 'warn'] }]);
   }
   ```

---

### MEDIUM-5: No Rate Limiting on `/api/verify-payment` Endpoint

**Affected Files:**
- `src/app/api/verify-payment/route.ts` (entire file)

**Problem:**
The `/api/verify-payment` endpoint:
1. Accepts any `sessionId` without authentication
2. Makes Stripe API calls (quotas: 100 req/sec in test mode, 1000 req/sec live)
3. Makes Supabase queries
4. Has NO rate limiting

An attacker can:
1. Enumerate `sessionId` values (format: `cs_test_...` or `cs_live_...`)
2. Flood the endpoint with requests
3. Exhaust Stripe API quota → legitimate payment verifications fail
4. Exhaust Supabase quota → site goes down

**Reproduction:**
```bash
for i in {1..10000}; do
  curl -X POST https://takimia.com/api/verify-payment \
    -H "Content-Type: application/json" \
    -d '{"sessionId": "cs_test_'$(openssl rand -hex 12)'"}' &
done
```

**Impact:**
- Denial of service
- Legitimate payments cannot be verified
- Stripe API rate limit breach

**Recommended Fix:**
1. **Rate limit by IP:**
   ```typescript
   import { Ratelimit } from '@upstash/ratelimit';
   import { Redis } from '@upstash/redis';
   
   const ratelimit = new Ratelimit({
     redis: Redis.fromEnv(),
     limiter: Ratelimit.slidingWindow(10, '1 m'), // 10 requests per minute
   });
   
   export async function POST(request: NextRequest) {
     const ip = request.headers.get('x-forwarded-for') || 'unknown';
     const { success } = await ratelimit.limit(ip);
     if (!success) {
       return NextResponse.json({ error: 'Rate limit exceeded' }, { status: 429 });
     }
     // ... existing code
   }
   ```
2. **Require authentication token** (set by client after successful checkout form submission)

---

### MEDIUM-6: Missing Error Handling for Supabase Connection Failures

**Affected Files:**
- `src/lib/stripe/paymentConfirmation.ts` lines 100-108 (markPaid effect)
- `src/app/api/send-shipping-email/route.ts` lines 212-239

**Problem:**
If Supabase is down or slow:
1. `saveOrder` throws an error → order is NOT saved, user sees "Failed to save order"
2. `confirmStripePayment` throws → payment succeeds in Stripe but order is not marked paid
3. No retry mechanism exists for transient failures

**Impact:**
- Payment succeeds, order is not marked paid
- Manual reconciliation required

**Recommended Fix:**
1. **Retry logic for transient failures:**
   ```typescript
   async function saveOrderWithRetry(data, maxRetries = 3) {
     for (let attempt = 0; attempt < maxRetries; attempt++) {
       try {
         return await saveOrder(data);
       } catch (error) {
         if (attempt === maxRetries - 1) throw error;
         await new Promise(resolve => setTimeout(resolve, 1000 * Math.pow(2, attempt)));
       }
     }
   }
   ```
2. **Queue failed operations** for background retry (use Vercel Queue or database-backed queue)

---

### MEDIUM-7: `isDesktopPaymentViewport` State Causes Unnecessary Remounts

**Affected Files:**
- `src/app/checkout/CheckoutShippingStep.tsx` lines 898-906

**Problem:**
The code uses `window.matchMedia` to determine if the viewport is desktop (`min-width: 1024px`) and conditionally mounts the Stripe PaymentElement (lines 1007-1025). However:
1. The `isDesktopPaymentViewport` state is initialized as `null`
2. It's set to `true`/`false` after the first render
3. This causes the StripeElementsCheckout to mount → unmount → remount
4. Each mount creates a new Stripe Elements instance (network overhead)

**Evidence:**
```typescript
// CheckoutShippingStep.tsx line 900
const [isDesktopPaymentViewport, setIsDesktopPaymentViewport] = useState<boolean | null>(null);

useEffect(() => {
  const viewport = window.matchMedia('(min-width: 1024px)');
  const updateViewport = () => setIsDesktopPaymentViewport(viewport.matches);
  updateViewport(); // <-- Causes remount
```

**Impact:**
- Extra Stripe API requests
- Slower perceived load time

**Recommended Fix:**
Initialize with server-hint or CSS-only approach:
```typescript
// Use CSS to hide/show instead of conditional mount
const [isDesktop, setIsDesktop] = useState(true); // default to desktop

<div className={isDesktop ? 'block' : 'hidden lg:block'}>
  <StripeElementsCheckout ... />
</div>
<div className={isDesktop ? 'hidden' : 'block lg:hidden'}>
  <StripeElementsCheckout ... />
</div>
```

---

### MEDIUM-8: Webhook Event Handler Swallows All Errors

**Affected Files:**
- `src/app/api/webhooks/stripe/route.ts` lines 56-58

**Problem:**
The main `try/catch` block (lines 17-63) catches ALL errors and returns:
```typescript
return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 });
```

This response tells Stripe the webhook failed, causing Stripe to retry (up to 3 days, exponential backoff). If the error is:
- A transient failure (Supabase timeout) → retries are good
- A permanent failure (invalid data format) → retries will NEVER succeed, wasting Stripe retry budget

**Impact:**
- Webhook retry storms for permanent failures
- Difficult to debug which event failed

**Recommended Fix:**
Differentiate transient vs permanent failures:
```typescript
} catch (error) {
  console.error('[Stripe Webhook] Error processing webhook:', error);
  
  // Check if error is transient (network, timeout) or permanent (data validation)
  const isTransient = error instanceof Error && (
    error.message.includes('timeout') ||
    error.message.includes('ECONNREFUSED') ||
    error.message.includes('503')
  );
  
  if (isTransient) {
    // Return 500 → Stripe retries
    return NextResponse.json({ error: 'Transient failure, will retry' }, { status: 500 });
  } else {
    // Return 200 → Stripe does NOT retry
    console.error('[Stripe Webhook] Permanent failure, marking as processed:', error);
    return NextResponse.json({ received: true, error: 'Permanent failure' }, { status: 200 });
  }
}
```

---

### MEDIUM-9: No Validation of `checkoutId` Format on Server

**Affected Files:**
- `src/app/api/create-stripe-checkout/route.ts` lines 6-9
- `src/lib/stripe/elementsSession.ts` lines 39-41

**Problem:**
The `checkoutId` is generated client-side (`crypto.randomUUID()`) and sent to the server. The server validates it's a UUID (line 40 in elementsSession.ts), BUT:
1. An attacker can send a VALID UUID that is not the client's actual checkout session
2. If two users send the same `checkoutId`, the idempotency key (line 73 in elementsSession.ts) will collide
3. User A's session creation may "succeed" but return User B's session

**Evidence:**
```typescript
// elementsSession.ts line 73
}, { idempotencyKey: `takimia:elements:${input.checkoutId}` });
```

**Impact:**
- Session collision if attacker guesses or reuses checkoutId
- Cross-user session leakage

**Recommended Fix:**
1. **Generate checkoutId server-side** instead of client-side
2. **Include timestamp and server secret in idempotency key:**
   ```typescript
   const serverSecret = process.env.STRIPE_IDEMPOTENCY_SECRET; // random 32-char string
   const idempotencyKey = createHash('sha256')
     .update(`${input.checkoutId}:${input.orderId}:${serverSecret}`)
     .digest('hex')
     .slice(0, 32);
   
   }, { idempotencyKey: `takimia:${idempotencyKey}` });
   ```

---

### MEDIUM-10: `normalizeShippingData` Mutates Input Object

**Affected Files:**
- `src/lib/shipping.ts` (normalizeShippingData function - not read in this audit, but called in multiple places)
- `src/app/api/send-shipping-email/route.ts` line 145

**Problem:**
The `normalizeShippingData` function is called to standardize the shipping data format. If this function **mutates** the input object instead of returning a new object:
1. The original `rawShippingData` from the request body is modified
2. Any error logging or retry logic that references the original data will see the mutated version
3. Hard to debug what the client actually sent

**Assumption:** Not verified in this audit, but common pattern in normalization functions.

**Impact:**
- Debugging difficulty
- Potential side effects if same object is used elsewhere

**Recommended Fix:**
Ensure `normalizeShippingData` returns a NEW object:
```typescript
export function normalizeShippingData(data: unknown): ShippingData {
  const input = typeof data === 'object' && data !== null ? data : {};
  return { // <-- Return new object, do NOT mutate input
    fullName: String(input.fullName || '').trim(),
    email: String(input.email || '').trim().toLowerCase(),
    // ... etc
  };
}
```

---

### MEDIUM-11: Google Ads Attribution Stored But Not Validated

**Affected Files:**
- `src/app/checkout/page.tsx` line 600 (getGoogleAdsAttribution)
- `src/app/api/send-shipping-email/route.ts` line 110

**Problem:**
The `googleAdsAttribution` object is captured client-side and stored in the order's `full_order_data`. This data is:
1. User-controllable (can be modified in browser dev tools)
2. Not validated server-side
3. Used for conversion tracking (potentially inflating/deflating ad performance)

An attacker can:
1. Forge attribution data to claim conversions for fake campaigns
2. Strip attribution to hide conversions from analytics

**Impact:**
- Google Ads conversion data corruption
- Incorrect ROAS calculations

**Recommended Fix:**
1. **Validate GCLID format server-side:**
   ```typescript
   function sanitizeGoogleAdsAttribution(attr: unknown): GoogleAdsAttribution | null {
     if (!attr || typeof attr !== 'object') return null;
     const obj = attr as Record<string, unknown>;
     
     // Validate GCLID format (starts with "Cj" or "EAIa", ~100 chars)
     if (obj.gclid && typeof obj.gclid === 'string' && !/^(Cj|EAIa)[a-zA-Z0-9_-]{50,150}$/.test(obj.gclid)) {
       return null; // Invalid GCLID, discard
     }
     
     return {
       gclid: typeof obj.gclid === 'string' ? obj.gclid : undefined,
       // ... validate other fields
     };
   }
   ```
2. **Hash attribution with server secret** to prevent client tampering

---

### MEDIUM-12: `matchesSavedStripeAddress` Case-Sensitive Field Comparisons

**Affected Files:**
- `src/lib/stripe/paymentConfirmation.ts` lines 29-51 (`matchesSavedStripeAddress`)

**Problem:**
The address matching uses `.toLowerCase()` for name, email, street, city, and apt (lines 44-48), BUT:
1. State matching uses `getRegionCode` which is case-sensitive (line 33-37)
2. If the user enters "california" but the saved order has "California", the match may fail depending on `getRegionCode` implementation
3. Zip code matching uses `.slice(0, 5)` which is correct for US, but does NOT handle Canadian postal codes (format: "A1A 1A1")

**Impact:**
- False mismatch errors → user cannot complete checkout
- Canadian addresses always fail zip match

**Recommended Fix:**
```typescript
// paymentConfirmation.ts line 36
const rA = getRegionCode(countryCode, sA)?.toUpperCase(); // <-- ADD .toUpperCase()
const rB = getRegionCode(countryCode, sB)?.toUpperCase(); // <-- ADD .toUpperCase()

// Line 41 - handle Canadian postal codes
const isZipMatch = (a: unknown, b: unknown) => {
  const zA = clean(a).replace(/\s/g, '').toUpperCase(); // Remove spaces, uppercase
  const zB = clean(b).replace(/\s/g, '').toUpperCase();
  if (!zA || !zB) return false;
  if (zA === zB) return true;
  // US: compare first 5 chars, Canada: compare first 3 chars
  const len = countryCode === 'CA' ? 3 : 5;
  return zA.slice(0, len) === zB.slice(0, len);
};
```

---

## LOW Findings

### LOW-1: `trackPixelEvent` and `queueGoogleAdsPurchase` Called in `useEffect` Without Dependency

**Affected Files:**
- `src/app/checkout/page.tsx` lines 122-139

**Problem:**
The `trackPixelEvent` and `queueGoogleAds` functions are called inside `useEffect` but:
1. They depend on `item.product.price`, `item.product.currency`, etc.
2. If `item` changes (e.g., user navigates back and cart is updated), the tracking does NOT re-fire
3. The `hasTrackedCheckoutEvents` ref prevents duplicate tracking, which is good, but the FIRST tracking may have stale data

**Impact:**
- Minor: tracking may use stale product data on rapid navigation

**Recommended Fix:**
Add dependencies to useEffect:
```typescript
useEffect(() => {
  // ... existing code
}, [router, item?.product?.slug]); // <-- Add dependencies
```

---

### LOW-2: Error Messages Expose Internal Details

**Affected Files:**
- `src/lib/stripe/elementsSession.ts` line 66 (error message includes technical details)
- `src/app/api/send-shipping-email/route.ts` line 184

**Problem:**
Error messages like "A different payment already paid this order; review for a duplicate charge" (paymentConfirmation.ts line 76) expose:
1. Internal business logic (double-payment detection)
2. Order state ("already paid")
3. Encourages retrying payment (potential double-charge)

**Impact:**
- Minor information disclosure
- Confusing UX

**Recommended Fix:**
Use generic messages for client-facing errors:
```typescript
// Instead of:
return { status: 'mismatch', reason: 'A different payment already paid this order; review for a duplicate charge' };

// Use:
return { status: 'mismatch', reason: 'This order has already been completed. If you believe this is an error, contact support.' };
```

---

### LOW-3: `stripeSession.current` Not Cleared on Unmount

**Affected Files:**
- `src/app/checkout/page.tsx` line 555 (stripeSession ref)

**Problem:**
The `stripeSession.current` ref is never explicitly cleared when the component unmounts. If:
1. User opens checkout
2. Session is created
3. User navigates away (component unmounts)
4. User returns to checkout (component remounts)
5. `stripeSession.current` is still populated from the previous mount (memory leak)

**Impact:**
- Minor: stale session may be reused after navigation

**Recommended Fix:**
Clear on unmount:
```typescript
useEffect(() => {
  return () => {
    stripeSession.current = null; // <-- Cleanup
  };
}, []);
```

---

### LOW-4: `setTimeout` REDIRECT_DELAY_MS Hardcoded to 4 Seconds

**Affected Files:**
- `src/app/checkout/page.tsx` line 39 (REDIRECT_DELAY_MS = 4000)
- Line 773 (setTimeout redirect)

**Problem:**
The 4-second delay before redirecting to external checkout (Buy Me a Coffee, PayPal, etc.) is:
1. Arbitrary and not explained to the user
2. Wastes time for fast connections
3. Not skippable

**Impact:**
- Minor UX friction

**Recommended Fix:**
1. Reduce delay to 1 second
2. Add "Click here to continue if not redirected" link
3. Or remove delay entirely and show "Redirecting..." message

---

### LOW-5: Magic Number 31 Minutes for Session Expiration

**Affected Files:**
- `src/lib/stripe/elementsSession.ts` line 69 (31 * 60)

**Problem:**
The 31-minute expiration is:
1. Not documented WHY 31 minutes (Stripe's max is 24 hours for Checkout Sessions)
2. Not configurable
3. Inconsistent with potential future products (digital goods may need shorter expiration)

**Impact:**
- Minor: hardcoded value difficult to adjust

**Recommended Fix:**
Move to environment variable or constant with comment:
```typescript
// Stripe checkout session expiration. 31 minutes gives users enough time to
// complete payment without leaving sessions open indefinitely.
const STRIPE_SESSION_EXPIRATION_SECONDS = Number(process.env.STRIPE_SESSION_EXPIRATION_SECONDS) || 31 * 60;

expires_at: now + STRIPE_SESSION_EXPIRATION_SECONDS,
```

---

### LOW-6: No Loading State While Stripe PaymentElement Mounts

**Affected Files:**
- `src/components/StripeElementsCheckout.tsx` lines 147-156

**Problem:**
The Stripe PaymentElement takes 1-3 seconds to mount and become interactive. During this time:
1. The form shows an empty gray box (line 157)
2. No spinner or "Loading secure payment form..." message
3. User may think the page is broken

**Impact:**
- Minor: perceived as slow/broken

**Recommended Fix:**
Show skeleton loader:
```typescript
{!elementReady && (
  <div className="absolute inset-0 flex items-center justify-center bg-gray-50 rounded-xl">
    <div className="animate-spin h-8 w-8 border-4 border-[#2e3868] border-t-transparent rounded-full" />
    <p className="ml-3 text-sm text-gray-600">Loading secure payment form...</p>
  </div>
)}
```

---

### LOW-7: `debugLog` and `debugError` Utility Functions Not Tree-Shaken in Production

**Affected Files:**
- `src/app/checkout/page.tsx` multiple lines (debugLog calls)
- `src/utils/debug.ts` (assumed location)

**Problem:**
If the `debugLog` utility is NOT tree-shaken by the bundler, the function calls remain in production bundles even if they're no-ops. This adds:
1. Extra bytes to bundle size
2. Function call overhead (minor)

**Impact:**
- Minor: slightly larger bundle

**Recommended Fix:**
Use `process.env.NODE_ENV === 'development'` guard at call site:
```typescript
if (process.env.NODE_ENV === 'development') {
  debugLog('CheckoutPage: useEffect', 'Cart item set successfully', 'log');
}
```

Or use a build-time replacement:
```typescript
// debug.ts
export const debugLog = process.env.NODE_ENV === 'development'
  ? (category: string, message: string, level: string) => console.log(`[${category}]`, message)
  : () => {}; // <-- No-op in production
```

---

## Summary of Recommendations by Priority

### Immediate (Before Scaling):
1. **CRITICAL-1:** Add authentication and rate limiting to `/api/create-stripe-checkout` and `/api/send-shipping-email`
2. **CRITICAL-2:** Fix session/order metadata linking race condition
3. **CRITICAL-3:** Prevent concurrent tab session reuse
4. **HIGH-1:** Make product slug validation mandatory in `validateStripePayment`
5. **HIGH-4:** Move price validation to `/api/send-shipping-email` before order save

### High Priority (Within 1 Week):
6. **HIGH-2:** Enforce session expiration client-side with countdown
7. **HIGH-3:** Clear Stripe session on address edit
8. **HIGH-5:** Disable Next.js body parsing for webhook route
9. **HIGH-6:** Add idempotency key to PaymentIntent metadata update
10. **HIGH-7:** Move empty cart check to SSR or layout
11. **HIGH-8:** Cancel in-flight requests in `/thankyou` polling

### Medium Priority (Within 2 Weeks):
12. **MEDIUM-1 through MEDIUM-12:** Address sessionStorage collisions, validation gaps, PII logging, rate limiting, etc.

### Low Priority (Nice to Have):
13. **LOW-1 through LOW-7:** UX polish, bundle optimization, minor refactors

---

## Testing Recommendations

Before deploying fixes:
1. **Load test** `/api/create-stripe-checkout` and `/api/verify-payment` (simulate 100 concurrent requests)
2. **Manual test** all edge cases in a staging environment:
   - Address edit after session creation
   - Payment submission during session expiration countdown
   - Multiple tabs open
   - Network throttling (simulate slow 3G)
   - Browser back button during payment
3. **Webhook testing:** Use Stripe CLI to replay webhook events and verify reconciliation
4. **Session expiration:** Set `STRIPE_SESSION_EXPIRATION_SECONDS=120` (2 minutes) and test user experience

---

**End of Audit Report**
