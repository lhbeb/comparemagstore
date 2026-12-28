# Stripe Checkout Flow Final Audit
**Date:** 2026-10-22  
**Repository:** takimia.com  
**Audit Type:** Read-Only Review of Completed Implementation

---

## Executive Summary

This audit reviews the transition from standalone Payment Intents to Stripe Checkout Sessions with embedded UI. The implementation introduces **TWO DISTINCT FLOWS** running in parallel:

1. **NEW: Checkout Sessions with custom UI mode** (`ui_mode: 'custom'`) via `elementsSession.ts`
2. **EXISTING: Checkout Sessions with embedded UI mode** (`ui_mode: 'embedded'`) - the original implementation

The changes are **INCOMPLETE**. While the new flow adds proper session management, the original embedded flow remains active and is what actually processes orders. The new code path is only partially integrated and creates architectural confusion.

**Critical Finding:** The codebase now has TWO Stripe checkout implementations with unclear boundaries and no migration path.

---

## Section 1: What Changed

### Modified Files (Uncommitted Changes)

#### 1. `src/app/api/create-stripe-checkout/route.ts`
**Lines 7, 60-66, 221-223**

Added:
- Import of `ElementsSessionError` and `prepareElementsSession` from new `elementsSession.ts` module
- Early return branch that intercepts requests with `productSlug` and routes them to the new Elements Session flow:
```typescript
if (typeof body.productSlug === 'string') {
  const origin = process.env.NODE_ENV === 'development' ? request.nextUrl.origin : resolveBaseUrl();
  const session = await prepareElementsSession(stripe, body, origin);
  return NextResponse.json(session, { headers: { 'Cache-Control': 'no-store' } });
}
```
- Error handling for `ElementsSessionError` in the catch block

**Impact:** Creates a code fork where some requests go to the new flow, others to the existing flow. The condition `typeof body.productSlug === 'string'` is ambiguous - the existing flow also uses `productSlug`.

#### 2. `src/lib/stripe/elementsSession.ts` (NEW FILE)
**Entire file: 131 lines**

New module implementing:
- `ElementsSessionError` custom error class
- `prepareElementsSession()` function that creates/retrieves Checkout Sessions with `ui_mode: 'custom'`
- Session validation, expiration checks, address verification
- Order linking via `linkOrder` effect

Key characteristics:
- Uses `ui_mode: 'custom'` (not `'embedded'`)
- Sets `expires_at: Math.floor(Date.now() / 1000) + 31 * 60` (31 minutes)
- Uses `shipping_address_collection: { allowed_countries: ['US'] }`
- Uses idempotency key: `takimia:elements:${checkoutId}`
- Returns `{ clientSecret, sessionId, expiresAt }`

**Impact:** Introduces an entirely separate Checkout Session creation flow with different UI mode and collection settings.

#### 3. `src/components/StripeElementsCheckout.tsx`
**Lines 13-14, 27-28, 68-74, 82, 97, 148, 172, 263**

Added:
- `expiresAt: number` prop
- `onRetry?: () => void` prop
- Local state for `timeExpired` with useEffect timer
- `expired` flag derived from `timeExpired` or checkout status
- Expiration UI message with retry button
- Retry functionality for expired sessions
- Session refresh via `checkout.runServerUpdate()` before confirming payment

**Impact:** Adds expiration awareness to the React component but doesn't distinguish between the two session types.

#### 4. `src/app/checkout/CheckoutShippingStep.tsx`
**Lines 31, 770, 990-991, 1076-1077**

Added:
- `stripeSessionExpiresAt?: number` prop (default: 0)
- Passed `expiresAt={stripeSessionExpiresAt}` to both StripeElementsCheckout instances
- Passed `onRetry={onRetryStripeInitialization}` to both instances

**Impact:** Plumbing for expiration time, but no validation that the correct session type is being used.

#### 5. `src/app/checkout/page.tsx`
**Lines 173, 192-194, 577**

Modified:
- All calls to `/api/create-stripe-checkout` remain unchanged
- Uses `body.productSlug` in all requests
- Stores session in `sessionStorage` with key `takimia:stripe:session:${product.slug}`
- Tracks `stripeSessionExpiresAt` in state

**Impact:** The checkout page doesn't distinguish between the two flows. It will trigger whichever branch the API route decides based on body structure.

#### 6. `tests/stripe-checkout-ui.test.cjs`
**Multiple lines (not fully analyzed in diff preview)**

Test modifications appear to validate the new Elements Session flow including session resumption and `runServerUpdate` behavior.

---

### New Files

1. **`src/lib/stripe/elementsSession.ts`** - 131 lines, new Checkout Session management layer
2. **`tests/stripe-elements-session.test.ts`** - Test suite for the new module (untracked, not reviewed)

---

### Existing Files NOT Modified

- `src/app/api/webhooks/stripe/route.ts` - No changes
- `src/app/thankyou/page.tsx` - No changes
- `src/app/api/verify-payment/route.ts` - No changes
- `.env.example` - No changes
- `vercel.json` - Does not exist (no Vercel cron configuration)

---

## Section 2: Current Flow Diagram

### Context: Two Parallel Implementations

The codebase now contains two Stripe checkout session implementations:

**FLOW A: Original Embedded Checkout (Still Active)**
- Used when request body has `orderId`, `product`, `shippingData` structure
- Creates session with `ui_mode: 'embedded'`
- Collects shipping address within the embedded iframe
- Sets `expires_at` to 31 minutes
- Links session to order via `updateOrderStripeStatus()`

**FLOW B: New Custom Elements Session (Partially Integrated)**
- Used when request body has only `productSlug`, `checkoutId` structure
- Creates session with `ui_mode: 'custom'`
- Requires separate shipping address collection
- Sets `expires_at` to 31 minutes
- Links session to order via `supabaseAdmin` update in `elementsSession.ts`

---

### Scenario A: Buyer Abandons Checkout (31-minute expiration)

**Timeline:**
1. **T=0**: User initiates checkout on product page
2. **T=0**: Frontend calls `/api/create-stripe-checkout` with product data
3. **T=0**: API creates Checkout Session (either Flow A or B, unclear which)
4. **T=0**: Database order row created with `status: 'pending_payment'`, `checkout_expires_at: T+31min`
5. **T=0 to T=31min**: User enters address, views payment form, then abandons
6. **T=31min**: Stripe automatically expires the Checkout Session
7. **T=31min+**: Stripe sends `checkout.session.expired` webhook
8. **Webhook**: Handler at `src/app/api/webhooks/stripe/route.ts` receives event
9. **Webhook**: Calls `updateOrderStripeStatus(order_id, { status: 'expired' })`
10. **Database**: Order status changes from `pending_payment` to `expired`
11. **Payment Intent**: Automatically cancelled by Stripe (managed internally for Checkout Sessions)

**Critical Points:**
- No manual Payment Intent cancellation needed - Stripe handles it
- Database correctly marks order as expired via webhook
- No orphaned Payment Intents accumulate

---

### Scenario B: Buyer Completes Payment

**Timeline:**
1. **T=0**: User initiates checkout
2. **T=0**: Checkout Session created, order row with `status: 'pending_payment'`
3. **T=5**: User confirms delivery address (Flow A: within iframe, Flow B: in custom form)
4. **T=10**: User enters card details in Payment Element
5. **T=10**: User clicks "Pay securely"
6. **T=10**: Frontend calls `checkout.confirm()` (Flow A: via `EmbeddedCheckout`, Flow B: via `PaymentElement`)
7. **T=11**: Stripe processes payment, Payment Intent transitions to `succeeded`
8. **T=11**: Stripe sends `checkout.session.completed` webhook
9. **Webhook**: Handler receives `checkout.session.completed` with `payment_status: 'paid'`
10. **Webhook**: Extracts `payment_intent` ID from session object
11. **Webhook**: Calls `updateOrderStripeStatus(order_id, { status: 'paid', stripe_payment_intent_id, paid_at })`
12. **T=11**: Browser redirects to `/thankyou?session_id={CHECKOUT_SESSION_ID}`
13. **Thank You Page**: Calls `/api/verify-payment` with `session_id`
14. **Verify API**: Retrieves session from Stripe, confirms `payment_status === 'paid'`
15. **Verify API**: Calls `confirmStripePayment()` to ensure database consistency
16. **Verify API**: Returns payment details to frontend
17. **Thank You Page**: Shows success UI, fires Google Ads conversion

**Critical Points:**
- Payment Intent is embedded within the Checkout Session (not standalone)
- Webhook updates database to `paid` status
- Thank you page polls/verifies via Stripe API (no reliance on webhook timing)
- Email notifications triggered by webhook handler (line 70-84 of webhook route)

---

## Section 3: Weak Points

### **CRITICAL ISSUES**

#### C1: Dual Checkout Session Architecture with Unclear Boundaries
**Files:** `src/app/api/create-stripe-checkout/route.ts:60-66`, `src/lib/stripe/elementsSession.ts`

**Description:** The codebase now implements TWO different Checkout Session flows:
- Flow A: `ui_mode: 'embedded'` (lines 157-215 of create-stripe-checkout route)
- Flow B: `ui_mode: 'custom'` (elementsSession.ts module)

The routing logic at line 60-66 uses `typeof body.productSlug === 'string'` to decide which flow to use, but the existing flow ALSO uses `productSlug`. This creates ambiguity about which requests go where.

**Impact:** 
- Undefined behavior depending on request body structure
- Maintenance nightmare with two parallel implementations
- Test coverage unclear (which flow is actually being tested?)
- No clear migration strategy from one flow to another

**Recommendation:** 
1. Choose ONE flow and remove the other, OR
2. Add explicit flow routing via a dedicated parameter (e.g., `flowVersion: 'v2'`), OR
3. Use a feature flag to gradually migrate users from embedded to custom UI mode

**Affected Lines:**
- `src/app/api/create-stripe-checkout/route.ts:60-66` - routing logic
- `src/lib/stripe/elementsSession.ts:1-131` - entire new module

---

#### C2: Frontend Component Assumes Single Flow
**File:** `src/components/StripeElementsCheckout.tsx`

**Description:** The `StripeElementsCheckout` component uses `CheckoutProvider` and `PaymentElement` from `@stripe/react-stripe-js/checkout`, which corresponds to the **custom UI mode** (Flow B). However, it's being used with client secrets from BOTH flows:
- Flow A returns `session.client_secret` from an `embedded` mode session
- Flow B returns `session.client_secret` from a `custom` mode session

Stripe's SDK expects different components for each mode:
- `embedded` mode requires `EmbeddedCheckout` component
- `custom` mode requires `CheckoutProvider` + `PaymentElement`

**Impact:** 
- If the API returns an `embedded` session secret, the frontend `CheckoutProvider` will likely fail or behave incorrectly
- Session mismatch errors when Stripe SDK validates the UI mode
- Broken checkout experience depending on which code path was triggered

**Recommendation:** 
1. Determine which UI mode is actually intended
2. Use consistent component structure: either `EmbeddedCheckout` OR `CheckoutProvider` + `PaymentElement`
3. Add runtime validation to ensure client secret matches expected UI mode

**Affected Lines:**
- `src/components/StripeElementsCheckout.tsx:242-252` - CheckoutProvider usage

---

#### C3: STRIPE_WEBHOOK_SECRET Missing from Environment Config
**Files:** `src/app/api/webhooks/stripe/route.ts:11`, `.env.example`

**Description:** The webhook handler reads `process.env.STRIPE_WEBHOOK_SECRET` (line 11) and uses it for signature verification (line 27-36). However, `.env.example` does NOT include this variable. The signature verification will fail in production if this is not configured.

**Impact:**
- Webhook events will be rejected with 400 status
- Database will never be updated when payments complete or expire
- Orders remain stuck in `pending_payment` even after successful payment
- **This directly violates the user's requirement: "no extra webhook env vars to manually obtain"**

**Recommendation:**
1. If webhook signature validation is required, add `STRIPE_WEBHOOK_SECRET=` to `.env.example` with setup instructions
2. Consider making webhook secret optional in development (skip validation if not present), OR
3. Derive webhook secret from Stripe API if possible (unlikely - must be configured in Stripe Dashboard)

**User Constraint Violation:** The user explicitly stated "if it's a extra work extra env var needed i should manually get from my stripe account, then no i don't want that route or depend on it". This constraint is **NOT MET**.

**Affected Lines:**
- `src/app/api/webhooks/stripe/route.ts:11` - env var read
- `.env.example:1-34` - missing STRIPE_WEBHOOK_SECRET entry

---

### **HIGH PRIORITY ISSUES**

#### H1: Cron Job Route Still Exists (Not Removed)
**File:** `src/app/api/cron/reconcile-stripe-payments/route.ts`

**Description:** The reconciliation cron job route still exists in the codebase. While there's no `vercel.json` configuring automatic execution, the route is functional and could be manually triggered or configured later.

**Impact:**
- Does not meet user requirement: "no cron jobs"
- Adds unnecessary complexity if Checkout Session expiration is the primary cleanup mechanism
- Potential for duplicate cleanup logic (webhook expires order + cron reconciles expired sessions)

**Recommendation:**
1. Delete `src/app/api/cron/reconcile-stripe-payments/route.ts`
2. Delete `src/lib/stripe/reconciliation.ts` if it exists
3. Remove test file `tests/stripe-reconciliation.test.ts`
4. Document that cleanup is handled exclusively via Checkout Session expiration + webhooks

**User Constraint:** User stated "i also don't want cron jobs" - this is **PARTIALLY MET** (cron not configured but code exists).

**Affected Lines:**
- `src/app/api/cron/reconcile-stripe-payments/route.ts:1-23` - entire route

---

#### H2: Old Payment Intent Route Still Exists and Accessible
**File:** `src/app/api/create-payment-intent/route.ts`

**Description:** The standalone Payment Intent creation route at `/api/create-payment-intent` is still fully functional. It creates Payment Intents that are NOT wrapped in Checkout Sessions, meaning they do NOT have automatic 31-minute expiration.

**Impact:**
- If any code path accidentally calls this route, it will create Payment Intents that never expire
- Defeats the entire purpose of migrating to Checkout Sessions
- Creates accumulating incomplete Payment Intents (the original problem)
- Tests reference this route (see `tests/stripe-reconciliation.test.ts:7`)

**Recommendation:**
1. Delete `src/app/api/create-payment-intent/route.ts`, OR
2. Add deprecation notice and 410 Gone status response, OR
3. Redirect all requests to `/api/create-stripe-checkout`

**Search Results Show:** The route is NOT called by `takimia.com/src/app/checkout/page.tsx` but IS called by other sites in the workspace (tazoota.com, weteextees.com, ampianos.com, etc.). Verify if this is a shared codebase before deleting.

**Affected Lines:**
- `src/app/api/create-payment-intent/route.ts:1-177` - entire route

---

#### H3: Database "Only Paid Orders" Requirement Not Fully Met
**Files:** `src/app/api/webhooks/stripe/route.ts:137-148`, database schema

**Description:** The database stores orders in these states:
- `pending_payment` - before payment starts
- `paid` - payment completed
- `expired` - session timed out
- `payment_failed` - payment attempt failed

The user stated "i want the database to know paid orders" but the current implementation creates rows BEFORE payment with `status: 'pending_payment'` (see `create-stripe-checkout/route.ts:204-208`).

**Impact:**
- Database contains unpaid/abandoned orders, not just paid ones
- Violates user's stated requirement if interpreted strictly
- However, this is necessary for order tracking and linking sessions

**Recommendation:**
1. Clarify intent with user:
   - If "only paid orders" means "only insert row after payment", then the entire flow needs redesign
   - If "only paid orders" means "database marks paid status reliably", current approach is correct
2. If strict interpretation is required:
   - Store pending order data in session storage or temporary cache (Redis, Vercel KV)
   - Only insert database row when webhook confirms payment
   - This complicates order tracking and reconciliation significantly

**User Constraint:** "i want the database to know paid orders" - **INTERPRETATION REQUIRED**

**Affected Lines:**
- `src/app/api/create-stripe-checkout/route.ts:204-208` - order row created before payment

---

#### H4: Thank You Page Lacks Fallback for Webhook Delays
**File:** `src/app/thankyou/page.tsx:91-104`

**Description:** The thank you page polls for up to 20 attempts with 3-second delays (60 seconds total) when verifying payment via embedded Stripe return. If the webhook hasn't fired yet, the payment appears as "pending" to the user.

**Impact:**
- User sees "Payment Verification Pending" spinner for up to 60 seconds
- Poor user experience even when payment succeeded
- No clear error message if webhook never fires

**Recommendation:**
1. Add better UI messaging: "Payment processing normally takes 5-15 seconds. Do not close this page."
2. Implement exponential backoff instead of fixed 3-second delays
3. After 60 seconds, show success message with caveat: "Your payment was accepted. You'll receive email confirmation shortly."
4. Consider using Stripe's session `payment_status` directly instead of waiting for database update

**Affected Lines:**
- `src/app/thankyou/page.tsx:91-104` - payment intent verification loop

---

### **MEDIUM PRIORITY ISSUES**

#### M1: Session Expiration Not Enforced in Frontend Address Saving
**File:** `src/app/checkout/page.tsx`

**Description:** The checkout page allows users to save shipping address even if the session has expired. The API validation in `elementsSession.ts` will reject it, but the user won't know until they click "Save Address".

**Impact:**
- User fills out address form, clicks save
- Gets error: "This secure payment session has expired"
- Frustrating UX - should disable form or show warning before submission

**Recommendation:**
1. Add timer in frontend that disables address form when `stripeSessionExpiresAt` is reached
2. Show prominent warning: "Session expired - click Restart Secure Payment"
3. Auto-trigger session refresh when user interacts with expired form

**Affected Lines:**
- `src/app/checkout/page.tsx` - missing expiration guard in address save handler

---

#### M2: No Retry Limit on Session Creation Failures
**File:** `src/components/StripeElementsCheckout.tsx:210`

**Description:** The `retryInitialization` function increments a counter but has no maximum retry limit. If Stripe config fetch fails repeatedly (network issue, API key invalid), user can retry infinitely.

**Impact:**
- User clicks "Retry secure payment" repeatedly with no resolution
- No guidance to contact support after N failures

**Recommendation:**
1. Add `maxRetries` limit (e.g., 3 attempts)
2. After limit reached, show: "Unable to initialize secure payment. Please contact contact@takimia.com"
3. Log retry failures for debugging

**Affected Lines:**
- `src/components/StripeElementsCheckout.tsx:210-214` - retry logic

---

#### M3: Inconsistent Error Messaging Between Flows
**Files:** `src/lib/stripe/elementsSession.ts`, `src/app/api/create-stripe-checkout/route.ts`

**Description:** The two flows return different error message styles:
- Flow A (existing): Uses `getSafeStripeError()` to sanitize errors
- Flow B (elementsSession): Returns raw error messages like "Missing product or checkout reference"

**Impact:**
- Inconsistent user experience
- Potential information disclosure if elementsSession errors leak sensitive data

**Recommendation:**
1. Unify error handling through a shared utility
2. All user-facing errors should be sanitized
3. Log raw errors server-side only

**Affected Lines:**
- `src/lib/stripe/elementsSession.ts:14-15, 33-36` - error construction
- `src/app/api/create-stripe-checkout/route.ts:16-48` - error sanitization

---

#### M4: Shipping Address Collection Mismatch Between Flows
**Files:** `src/app/api/create-stripe-checkout/route.ts:177`, `src/lib/stripe/elementsSession.ts:63`

**Description:**
- Flow A (embedded): Uses `payment_intent_data.shipping` to pass address (line 177)
- Flow B (custom): Uses `shipping_address_collection: { allowed_countries: ['US'] }` (line 63)

Flow A disables Stripe's built-in address collection, while Flow B enables it. This creates confusion about who collects the address.

**Impact:**
- If both flows are meant to coexist, address collection UX is inconsistent
- Flow B allows Stripe to collect address, then validates it against saved address (circular logic)

**Recommendation:**
1. Choose ONE address collection strategy
2. Either: collect in custom form and pass to Stripe (Flow A approach)
3. Or: let Stripe collect and sync back to database (Flow B approach)

**Affected Lines:**
- `src/app/api/create-stripe-checkout/route.ts:177-184` - payment_intent_data.shipping
- `src/lib/stripe/elementsSession.ts:63` - shipping_address_collection

---

### **LOW PRIORITY ISSUES**

#### L1: Google Ads Attribution Not Passed to Elements Session Flow
**File:** `src/lib/stripe/elementsSession.ts:62`

**Description:** Flow A appends Google Ads attribution to the return URL (line 161-164 of create-stripe-checkout), but Flow B uses a simple return URL without attribution (line 62 of elementsSession).

**Impact:**
- Lost attribution tracking for conversions in Flow B
- Incomplete ad performance data

**Recommendation:**
1. Accept attribution data as parameter to `prepareElementsSession()`
2. Call `appendGoogleAdsAttributionToUrl()` before setting `return_url`

**Affected Lines:**
- `src/lib/stripe/elementsSession.ts:62` - return_url without attribution

---

#### L2: Idempotency Key Uses Checkout ID Instead of Order ID
**File:** `src/lib/stripe/elementsSession.ts:67`

**Description:** The session creation uses idempotency key `takimia:elements:${checkoutId}` where `checkoutId` is a frontend-generated UUID. If the user starts checkout in two different browser tabs, two separate sessions are created for the same product.

**Impact:**
- Multiple sessions for the same order intent
- Not necessarily wrong, but could create confusion in Stripe dashboard
- If order ID was used instead, same order would always map to same session

**Recommendation:**
- Consider using order ID once available (requires order creation before session)
- OR document that checkoutId is intentionally tab-scoped

**Affected Lines:**
- `src/lib/stripe/elementsSession.ts:67` - idempotency key

---

#### L3: Magic Number 31 Minutes Not Centralized
**Files:** Multiple

**Description:** The 31-minute expiration appears in multiple places:
- `src/app/api/create-stripe-checkout/route.ts:195` - `31 * 60`
- `src/lib/stripe/elementsSession.ts:64` - `31 * 60`
- Database update: `Date.now() + 31 * 60 * 1000`

**Impact:**
- If expiration time needs to change, must update multiple files
- Easy to miss one location and create inconsistency

**Recommendation:**
1. Create constant: `export const CHECKOUT_SESSION_EXPIRY_MINUTES = 31;`
2. Import and use in all locations
3. Document why 31 minutes (Stripe minimum is 30, adding 1-minute buffer)

**Affected Lines:**
- `src/app/api/create-stripe-checkout/route.ts:195`
- `src/lib/stripe/elementsSession.ts:64`

---

#### L4: Missing Rate Limiting on Checkout Session Creation
**Files:** All API routes creating sessions

**Description:** No rate limiting is implemented on `/api/create-stripe-checkout`. A malicious user could create hundreds of sessions rapidly.

**Impact:**
- Potential Stripe API quota exhaustion
- Database bloat with unused orders
- No impact on payment security (sessions expire anyway)

**Recommendation:**
1. Add rate limiting middleware (e.g., Vercel rate limits or custom IP-based throttling)
2. Limit to 10 session creations per IP per minute

**Affected Lines:**
- N/A - missing functionality

---

## Section 4: Manual Setup Requirements

### 1. **STRIPE_WEBHOOK_SECRET Environment Variable** ⚠️ **CRITICAL**

**What:** A secret key provided by Stripe to verify webhook signatures.

**Why:** Without this, the webhook handler at `/api/webhooks/stripe` will reject all webhook events with 400 errors. Database will never update when payments complete or expire.

**How to obtain:**
1. Go to Stripe Dashboard → Developers → Webhooks
2. Click "Add endpoint"
3. Enter your webhook URL: `https://www.takimia.com/api/webhooks/stripe`
4. Select events to listen for:
   - `checkout.session.completed`
   - `checkout.session.expired`
   - `checkout.session.async_payment_succeeded`
   - `checkout.session.async_payment_failed`
   - `payment_intent.succeeded`
   - `payment_intent.payment_failed`
5. Save the endpoint
6. Click "Reveal" next to "Signing secret" (format: `whsec_...`)
7. Add to `.env.local`: `STRIPE_WEBHOOK_SECRET=whsec_xxxxxxxxxxxxx`

**Deployment:**
- Add to Vercel environment variables (or your hosting platform)
- Requires separate secrets for test mode (`whsec_test_...`) and live mode (`whsec_...`)

**User Impact:** This is an extra env var that requires manual Stripe dashboard work. The user explicitly rejected this requirement ("if it's a extra work extra env var needed i should manually get from my stripe account, then no"). **This is a constraint violation.**

---

### 2. **Webhook Endpoint Registration in Stripe Dashboard**

**What:** Configure Stripe to send webhook events to your application.

**Why:** Even with the secret configured in your env vars, Stripe won't send events unless you register the endpoint.

**How:**
1. Follow steps above in "How to obtain STRIPE_WEBHOOK_SECRET"
2. Ensure endpoint URL matches your production domain exactly
3. Test in Stripe Dashboard using "Send test webhook" button

**Note:** This is part of the same process as obtaining the webhook secret.

---

### 3. **Test Webhook in Development**

**What:** Set up local webhook testing using Stripe CLI or a tunnel service.

**Why:** Webhooks only fire to public URLs. In development, you need a tunnel (ngrok, Stripe CLI forward, etc.).

**How:**
1. Install Stripe CLI: `brew install stripe/stripe-cli/stripe` (or download from Stripe)
2. Run: `stripe login`
3. Forward webhooks: `stripe listen --forward-to localhost:3000/api/webhooks/stripe`
4. Copy the webhook signing secret printed by CLI
5. Add to `.env.local`: `STRIPE_WEBHOOK_SECRET=whsec_...` (the CLI-provided secret)

**Alternative:** Use ngrok and register the public URL in Stripe Dashboard.

---

### 4. **Database Migration** (If Required)

**What:** Ensure `orders` table has required columns.

**Required columns:**
- `stripe_checkout_session_id` (text, nullable)
- `stripe_payment_intent_id` (text, nullable)
- `stripe_payment_status` (text, nullable)
- `checkout_expires_at` (timestamp, nullable)
- `checkout_flow` (text, nullable)
- `status` (text, must support: 'pending_payment', 'paid', 'expired', 'payment_failed')
- `paid_at` (timestamp, nullable)

**Check:** Review `database/migrations/complete-current-schema.sql` to confirm schema matches requirements.

---

### 5. **No Additional Env Vars Required** ✅

The following are already in `.env.example` and do not require new setup:
- `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` - already configured
- `STRIPE_SECRET_KEY` - already configured
- `SUPABASE_SERVICE_ROLE_KEY` - already configured
- `CRON_SECRET` - not needed if cron is removed (recommended)

---

## Section 5: Verification Steps

### End-to-End Test in Staging/Test Environment

#### Test Case 1: Successful Payment

1. **Setup:**
   - Use Stripe test mode keys
   - Configure webhook endpoint to test environment URL
   - Add test webhook secret to env vars

2. **Steps:**
   - Navigate to product page
   - Click "Add to Cart" → "Checkout"
   - Fill in delivery address (use US address for Flow B)
   - Observe Stripe payment form loading
   - Confirm delivery address
   - Enter test card: `4242 4242 4242 4242`, any future expiry, any CVC
   - Click "Pay securely"
   - Wait for redirect to `/thankyou`

3. **Expected Results:**
   - [ ] Checkout Session created with `expires_at` = now + 31 minutes
   - [ ] Database order row has `status: 'pending_payment'`
   - [ ] Database order has `checkout_expires_at` matching session expiry
   - [ ] Payment succeeds, redirects to thank you page
   - [ ] Webhook fires `checkout.session.completed` and `payment_intent.succeeded`
   - [ ] Database order status updated to `paid`
   - [ ] Database order has `paid_at` timestamp
   - [ ] Database order has `stripe_payment_intent_id` populated
   - [ ] Thank you page shows "Order Received" with payment details
   - [ ] Google Ads conversion fires (check network tab for gtag events)
   - [ ] Email notification sent (check logs or inbox)

4. **Verify in Stripe Dashboard:**
   - [ ] Checkout Session status: `complete`, payment status: `paid`
   - [ ] Payment Intent status: `succeeded`
   - [ ] Webhook delivery: all events show 200 OK response

---

#### Test Case 2: Session Expiration (Abandoned Checkout)

1. **Steps:**
   - Start checkout flow
   - Fill in address
   - **DO NOT complete payment**
   - Wait 32 minutes (session expires at 31 minutes)
   - Attempt to complete payment

2. **Expected Results:**
   - [ ] Frontend shows "Session expired" message after 31 minutes
   - [ ] Payment button disabled or shows retry option
   - [ ] Webhook fires `checkout.session.expired` after 31 minutes
   - [ ] Database order status updated to `expired`
   - [ ] Payment Intent automatically cancelled by Stripe (verify in dashboard)
   - [ ] No orphaned Payment Intent remains in `requires_payment_method` state

3. **Verify in Stripe Dashboard:**
   - [ ] Checkout Session status: `expired`
   - [ ] Payment Intent status: `canceled` (with cancellation reason)

---

#### Test Case 3: Payment Failure

1. **Steps:**
   - Start checkout, enter address
   - Use test card that triggers failure: `4000 0000 0000 0002` (card declined)
   - Attempt payment

2. **Expected Results:**
   - [ ] Payment fails with user-friendly error
   - [ ] Webhook fires `payment_intent.payment_failed`
   - [ ] Database order status: `payment_failed`
   - [ ] User can retry with different card without creating new session
   - [ ] Order remains linked to same session

---

#### Test Case 4: Browser Close During Payment (Edge Case)

1. **Steps:**
   - Start checkout, enter address
   - Load payment form
   - Close browser tab immediately after clicking "Pay securely"

2. **Expected Results:**
   - [ ] Payment may or may not complete (race condition)
   - [ ] If payment succeeded: webhook fires, database updated, user can check status via email or order lookup
   - [ ] If payment pending: session expires after 31 minutes, cleaned up via webhook
   - [ ] No orphaned resources

---

#### Test Case 5: Session Recovery (If Implemented)

1. **Steps:**
   - Start checkout, save address
   - Close browser tab
   - Return to checkout page within 31 minutes
   - Same product in cart

2. **Expected Results:**
   - [ ] If `sessionStorage` persists: session is resumed with same client secret
   - [ ] Address pre-filled
   - [ ] Payment form loads without creating duplicate session
   - [ ] Idempotency key prevents duplicate session creation

---

### Webhook Verification Checklist

- [ ] Webhook endpoint returns 200 OK for all event types
- [ ] Signature verification passes (no 400 "signature failed" errors)
- [ ] Events arrive within 5 seconds of Stripe action
- [ ] Retry behavior works (disable endpoint, re-enable, verify Stripe retries)
- [ ] Invalid signature is rejected (test with wrong `STRIPE_WEBHOOK_SECRET`)

---

### Database Integrity Checks

Run these SQL queries in Supabase:

```sql
-- No orders stuck in pending_payment beyond expiry time
SELECT COUNT(*) FROM orders 
WHERE status = 'pending_payment' 
  AND checkout_expires_at < NOW() 
  AND checkout_flow IN ('stripe', 'stripe-hosted');
-- Should return 0 (webhook should have updated these to 'expired')

-- All paid orders have payment intent ID
SELECT COUNT(*) FROM orders 
WHERE status = 'paid' 
  AND checkout_flow IN ('stripe', 'stripe-hosted') 
  AND stripe_payment_intent_id IS NULL;
-- Should return 0

-- All paid orders have paid_at timestamp
SELECT COUNT(*) FROM orders 
WHERE status = 'paid' 
  AND paid_at IS NULL;
-- Should return 0

-- No orphaned sessions (paid but wrong status)
SELECT * FROM orders 
WHERE stripe_payment_status = 'paid' 
  AND status != 'paid';
-- Should return 0 rows
```

---

## Section 6: Comparison to Requirements

### User Constraints Checklist

| Requirement | Status | Evidence |
|-------------|--------|----------|
| **No cron jobs** | ⚠️ **PARTIAL** | Cron route exists (`src/app/api/cron/reconcile-stripe-payments/route.ts`) but no `vercel.json` configures automatic execution. User said "no cron jobs" but code wasn't deleted. |
| **No extra webhook env vars to manually obtain** | ❌ **NOT MET** | `STRIPE_WEBHOOK_SECRET` is required but missing from `.env.example`. Must be manually obtained from Stripe Dashboard. User explicitly rejected this: "if it's a extra work extra env var needed i should manually get from my stripe account, then no". |
| **Checkout Sessions expire automatically** | ✅ **MET** | Sessions set `expires_at: now + 31 minutes`. Stripe enforces expiration. Verified in lines 195 (create-stripe-checkout) and 64 (elementsSession). |
| **Database only knows about paid orders** | ⚠️ **INTERPRETATION REQUIRED** | Database creates order rows with `status: 'pending_payment'` BEFORE payment. Also tracks `expired` and `payment_failed` statuses. If "only paid orders" means "only insert after payment", this is NOT MET. If it means "reliably marks paid status", this IS MET. |
| **No standalone Payment Intents accumulating** | ⚠️ **PARTIAL** | New flow uses Checkout Sessions (Payment Intents are embedded and auto-cancelled). However, old route `/api/create-payment-intent` still exists and creates standalone intents. Must be deleted to fully meet requirement. |

---

### Functional Goals Checklist

| Goal | Status | Notes |
|------|--------|-------|
| Payment Intents cancelled after 31 minutes | ✅ **MET** | Stripe auto-cancels Payment Intents when Checkout Session expires. |
| Webhook updates database on expiration | ✅ **MET** | `handleCheckoutExpired()` sets `status: 'expired'` (webhook route line 137-148). |
| Webhook updates database on payment success | ✅ **MET** | `handleCheckoutCompleted()` and `payment_intent.succeeded` handlers update to `paid` (lines 107-130). |
| Thank you page verifies payment | ✅ **MET** | `/api/verify-payment` retrieves session from Stripe and confirms payment status. |
| No polling/cron for cleanup | ⚠️ **PARTIAL** | Cron route exists but not configured. |
| Session expires like Shopify | ✅ **MET** | Shopify checkout sessions expire at 24 hours. Takimia sessions expire at 31 minutes (more aggressive). |

---

### Architecture Goals Checklist

| Goal | Status | Notes |
|------|--------|-------|
| Single source of truth for checkout | ❌ **NOT MET** | TWO parallel implementations (embedded vs custom UI mode). |
| Clear separation of concerns | ❌ **NOT MET** | Routing logic mixes concerns (body structure determines flow). |
| Testable implementation | ⚠️ **PARTIAL** | Tests exist but unclear which flow they validate. |
| Production-ready error handling | ⚠️ **PARTIAL** | Flow A sanitizes errors, Flow B does not. |
| Minimal external dependencies | ✅ **MET** | No new packages added (uses existing Stripe SDK). |

---

## Conclusion

### Summary of Findings

**What Works:**
1. ✅ Checkout Sessions DO expire at 31 minutes
2. ✅ Stripe auto-cancels Payment Intents on session expiration
3. ✅ Webhook handler updates database for paid/expired orders
4. ✅ Thank you page verifies payment via Stripe API
5. ✅ Frontend has expiration awareness with retry UI

**Critical Blockers:**
1. ❌ `STRIPE_WEBHOOK_SECRET` required but not documented - **violates user constraint**
2. ❌ Dual checkout flows with unclear boundaries - **architectural confusion**
3. ❌ Frontend component assumes one UI mode but receives secrets from two

**What Needs Removal:**
1. Cron job route (user said "no cron jobs")
2. Old Payment Intent route (creates standalone intents that never expire)
3. One of the two Checkout Session flows (either embedded or custom)

**What Needs Clarification:**
1. Database "only paid orders" requirement interpretation
2. Which Checkout Session flow is intended for production

---

### Recommendations Priority Order

**IMMEDIATE (Before Launch):**
1. Resolve dual-flow architecture: choose embedded OR custom UI mode, delete the other
2. Either: implement webhook secret requirement (document in README), OR: remove webhook dependency entirely (not recommended)
3. Update `.env.example` with `STRIPE_WEBHOOK_SECRET` and setup instructions
4. Delete `/api/create-payment-intent` route or make it return 410 Gone

**HIGH PRIORITY:**
1. Delete cron reconciliation route
2. Fix frontend component to match chosen UI mode
3. Test end-to-end with actual webhook delivery

**MEDIUM PRIORITY:**
1. Add session expiration guards in frontend
2. Unify error handling between flows
3. Clarify "database only knows paid orders" requirement

**LOW PRIORITY:**
1. Centralize 31-minute magic number
2. Add rate limiting
3. Add Google Ads attribution to Elements Session flow

---

### Final Verdict

**The fix is INCOMPLETE and has CRITICAL issues that block production deployment.**

The core mechanism works (sessions expire, webhooks fire, database updates), but the implementation introduces architectural confusion with two parallel flows and requires manual webhook secret configuration that the user explicitly rejected.

**Before shipping, the team must:**
1. Choose one Checkout Session UI mode
2. Resolve the webhook secret requirement vs. user constraint conflict
3. Delete unused code (cron, old Payment Intent route)
4. Test end-to-end with real webhook delivery

**The user's constraints are NOT fully met.** Specifically:
- "No extra webhook env vars to manually obtain" ❌ NOT MET
- "No cron jobs" ⚠️ Code exists but not configured

---

## Appendix: Files Reviewed

### Modified Files
- `src/app/api/create-stripe-checkout/route.ts`
- `src/components/StripeElementsCheckout.tsx`
- `src/app/checkout/CheckoutShippingStep.tsx`
- `src/app/checkout/page.tsx`
- `tests/stripe-checkout-ui.test.cjs`

### New Files
- `src/lib/stripe/elementsSession.ts`
- `tests/stripe-elements-session.test.ts` (untracked)

### Existing Files Analyzed
- `src/app/api/webhooks/stripe/route.ts`
- `src/app/thankyou/page.tsx`
- `src/app/api/verify-payment/route.ts`
- `src/app/api/create-payment-intent/route.ts`
- `src/app/api/cron/reconcile-stripe-payments/route.ts`
- `.env.example`

### Database Files
- `database/setup/stripe-reconciliation-cron.sql`
- `database/migrations/complete-current-schema.sql` (referenced but not read)

---

**Audit completed:** 2026-10-22  
**Next action:** Schedule review meeting to resolve dual-flow architecture and webhook requirement conflict.
