# Implementation Plan: 4 CRITICAL Stripe Checkout Security Fixes

**Repository:** takimia.com  
**Audit Reference:** `.agents/tasks/checkout-live-audit-findings.md`  
**Target:** Embedded Stripe checkout flow security vulnerabilities  
**Mode:** No new npm dependencies

---

## Pre-Implementation Discovery Summary

### Project Structure
- **Framework:** Next.js 15.5.7 (App Router)
- **Language:** TypeScript 5.x (strict mode)
- **Build:** `npm run build` (outputs to `.next/`)
- **Test:** Manual verification + TypeScript compilation checks
- **Auth Pattern:** `cookies()` from `next/headers` (see `src/lib/supabase/auth-server.ts:23`)
- **Product Fetch:** `getProductBySlug(slug: string)` in `src/lib/supabase/products.ts`

### Current State Assessment
- **Session Storage:** The audit report references sessionStorage (line 638 in page.tsx), but the current code uses React refs (`stripeSession.current`). The plan adapts to CURRENT implementation.
- **No Webhook Secret:** Confirmed missing from `.env.local` (line 15 has only STRIPE_SECRET_KEY)
- **No Rate Limiting:** Both checkout APIs are completely open
- **No Price Validation:** Price is client-controlled until Stripe session creation

---

## CRITICAL-1: Authentication & Rate Limiting on Checkout APIs

### Files to Modify
1. `src/app/api/send-shipping-email/route.ts` (273 lines)
2. `src/app/api/create-stripe-checkout/route.ts` (30 lines)

### New Files to Create
1. `src/lib/rateLimit.ts` - In-memory IP-based rate limiter (NO new packages)

---

### Step 1.1: Create In-Memory Rate Limiter

**File:** `src/lib/rateLimit.ts` (NEW)

**What to do:**
Create a module-level Map-based rate limiter with separate buckets per endpoint.

**Implementation details:**
```typescript
// Module-level state (survives across requests in same Node process)
const rateLimitStore = new Map<string, { count: number; resetAt: number }>();

export function checkRateLimit(
  identifier: string, 
  maxRequests: number, 
  windowMs: number = 60000
): { allowed: boolean; retryAfter?: number } {
  const now = Date.now();
  const key = identifier;
  const bucket = rateLimitStore.get(key);
  
  // Clean expired entries (basic garbage collection)
  if (bucket && now > bucket.resetAt) {
    rateLimitStore.delete(key);
  }
  
  const current = rateLimitStore.get(key);
  
  if (!current) {
    rateLimitStore.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true };
  }
  
  if (current.count >= maxRequests) {
    return { allowed: false, retryAfter: Math.ceil((current.resetAt - now) / 1000) };
  }
  
  current.count++;
  return { allowed: true };
}

// Cleanup old entries every 5 minutes
if (typeof setInterval !== 'undefined') {
  setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of rateLimitStore.entries()) {
      if (now > bucket.resetAt) {
        rateLimitStore.delete(key);
      }
    }
  }, 5 * 60 * 1000);
}
```

**Verification:**
- TypeScript compilation: `npm run build` (check for type errors in lib/)
- Manual test: Submit checkout form 4 times rapidly, 4th should succeed; 5th should fail with 429

---

### Step 1.2: Add Rate Limiting to send-shipping-email

**File:** `src/app/api/send-shipping-email/route.ts`

**Lines to modify:** Lines 95-111 (start of POST handler, after body parsing)

**What to do:**
Add rate limit check BEFORE any database operations. Use IP from `x-forwarded-for` header (Vercel standard). Limit: 3 requests per minute per IP.

**Implementation:**
```typescript
// At top of file (after existing imports, around line 14):
import { checkRateLimit } from '@/lib/rateLimit';

// After line 111 (after body = await request.json()), BEFORE product validation:
const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 
           request.headers.get('x-real-ip') || 
           'unknown';
const rateCheck = checkRateLimit(`send-shipping:${ip}`, 3, 60000);
if (!rateCheck.allowed) {
  return NextResponse.json(
    { error: 'Too many checkout attempts. Please wait a moment and try again.' },
    { 
      status: 429,
      headers: { 'Retry-After': String(rateCheck.retryAfter || 60) }
    }
  );
}
```

**Verification:**
- Build check: `npm run build`
- Manual test: Submit form 4 times in 1 minute → 4th request returns 429

---

### Step 1.3: Add Server-Side Price Validation BEFORE Order Save

**File:** `src/app/api/send-shipping-email/route.ts`

**Lines to modify:** Lines 160-165 (Stripe checkout validation block)

**Current code at line 160:**
```typescript
const isStripeCheckout = checkoutFlow === 'stripe' || checkoutFlow === 'stripe-hosted';
if (isStripeCheckout) {
  const savedProduct = typeof product.slug === 'string' ? await getProductBySlug(product.slug) : null;
  if (!savedProduct || savedProduct.inStock === false || savedProduct.checkoutFlow !== checkoutFlow) {
    return NextResponse.json({ error: 'This product is not available for this Stripe checkout.' }, { status: 409 });
  }
  product = { ...product, title: savedProduct.title, price: savedProduct.price, currency: savedProduct.currency || 'USD' };
}
```

**What to change:**
The current code ALREADY overwrites the client price with `savedProduct.price` (line 165), which is correct. However, add an explicit validation check BEFORE the overwrite to detect tampering attempts and log them.

**New code (replace lines 160-166):**
```typescript
const isStripeCheckout = checkoutFlow === 'stripe' || checkoutFlow === 'stripe-hosted';
if (isStripeCheckout) {
  const savedProduct = typeof product.slug === 'string' ? await getProductBySlug(product.slug) : null;
  if (!savedProduct || savedProduct.inStock === false || savedProduct.checkoutFlow !== checkoutFlow) {
    return NextResponse.json({ error: 'This product is not available for this Stripe checkout.' }, { status: 409 });
  }
  
  // Price tampering detection (before trusting client data)
  const clientPrice = Number(product.price);
  const serverPrice = Number(savedProduct.price);
  if (Math.abs(clientPrice - serverPrice) > 0.01) {
    console.warn(`⚠️ [Security] Price mismatch detected for ${product.slug}: client=${clientPrice}, server=${serverPrice}, ip=${ip}`);
    // Don't reject — just log and use server price (this handles legitimate cache issues)
  }
  
  product = { ...product, title: savedProduct.title, price: savedProduct.price, currency: savedProduct.currency || 'USD' };
}
```

**Verification:**
- Build: `npm run build`
- Test: Manually change product.price in browser localStorage before checkout, verify server logs show warning and order uses DB price

---

### Step 1.4: Add Session-Based Order Ownership Cookie

**File:** `src/app/api/send-shipping-email/route.ts`

**Lines to modify:** After line 221 (after orderId is assigned)

**What to do:**
Store orderId + productSlug in an HTTP-only cookie after successful order save. This cookie will be validated in create-stripe-checkout.

**Implementation:**
```typescript
// At top of file (after existing imports):
import { cookies } from 'next/headers';

// After line 221 (right after orderId = orderResult.id), BEFORE the buymeacoffee block:
// Set secure session cookie linking this browser session to this order
const cookieStore = await cookies();
cookieStore.set('takimia_checkout_session', JSON.stringify({
  orderId,
  productSlug: product.slug,
  createdAt: Date.now(),
}), {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax',
  maxAge: 60 * 60, // 1 hour
  path: '/',
});
```

**Verification:**
- Build: `npm run build`
- Test: Submit form, check browser DevTools → Application → Cookies → should see `takimia_checkout_session` with httpOnly flag

---

### Step 1.5: Add Rate Limiting & Session Validation to create-stripe-checkout

**File:** `src/app/api/create-stripe-checkout/route.ts`

**Lines to modify:** Lines 7-12 (start of POST handler)

**What to do:**
1. Add rate limiting (5 req/min per IP)
2. Validate the orderId in the request matches the cookie
3. Prevent session hijacking

**Implementation:**
```typescript
// At top of file (after existing imports):
import { checkRateLimit } from '@/lib/rateLimit';
import { cookies } from 'next/headers';

// Replace lines 7-12 (entire try block start) with:
export async function POST(request: NextRequest) {
  try {
    // Rate limiting: 5 requests per minute per IP
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 
               request.headers.get('x-real-ip') || 
               'unknown';
    const rateCheck = checkRateLimit(`create-stripe:${ip}`, 5, 60000);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: 'Too many payment initialization attempts. Please wait a moment.' },
        { 
          status: 429,
          headers: { 'Retry-After': String(rateCheck.retryAfter || 60) }
        }
      );
    }

    const body = await request.json();
    if (typeof body.productSlug !== 'string' || typeof body.checkoutId !== 'string') {
      return NextResponse.json({ error: 'This checkout has been updated. Please reload checkout.' }, { status: 400 });
    }
    
    // Session-based order ownership validation
    if (body.orderId) {
      const cookieStore = await cookies();
      const sessionCookie = cookieStore.get('takimia_checkout_session')?.value;
      
      if (!sessionCookie) {
        return NextResponse.json(
          { error: 'Your checkout session has expired. Please reload the page and try again.' },
          { status: 403 }
        );
      }
      
      try {
        const session = JSON.parse(sessionCookie);
        if (session.orderId !== body.orderId || session.productSlug !== body.productSlug) {
          console.warn(`⚠️ [Security] Order/session mismatch: cookie=${session.orderId}, request=${body.orderId}, ip=${ip}`);
          return NextResponse.json(
            { error: 'This order does not match your session. Please reload checkout and try again.' },
            { status: 403 }
          );
        }
        
        // Check session age (reject if > 1 hour old)
        if (Date.now() - session.createdAt > 60 * 60 * 1000) {
          return NextResponse.json(
            { error: 'Your checkout session has expired. Please start checkout again.' },
            { status: 403 }
          );
        }
      } catch {
        return NextResponse.json(
          { error: 'Invalid checkout session. Please reload the page.' },
          { status: 403 }
        );
      }
    }
    
    // ... rest of existing code (config fetch, stripe init, etc.)
```

**Verification:**
- Build: `npm run build`
- Test 1: Submit checkout with valid cookie → should succeed
- Test 2: Manually change orderId in browser request → should return 403
- Test 3: Delete cookie and try to pay → should return 403

---

## CRITICAL-2: Race Condition in Session/Order Metadata Linking

### Files to Modify
1. `src/lib/stripe/elementsSession.ts` (lines 72-108)

---

### Step 2.1: Set order_id in INITIAL Stripe Session Creation

**File:** `src/lib/stripe/elementsSession.ts`

**Lines to modify:** Line 72 (stripe.checkout.sessions.create call)

**Current code at line 72:**
```typescript
session = await stripe.checkout.sessions.create({
  ui_mode: 'custom',
  mode: 'payment',
  line_items: [{
    price_data: { currency, unit_amount: amount, product_data: { name: product.title } },
    quantity: 1,
  }],
  return_url: `${origin}/thankyou?session_id={CHECKOUT_SESSION_ID}&payment_method=stripe`,
  expires_at: expiresAt,
  shipping_address_collection: { allowed_countries: ['US'] },
  permissions: { update_shipping_details: 'server_only' },
  payment_intent_data: { metadata: { product_slug: product.slug, checkout_flow: 'stripe' } },
  metadata: { checkout_id: input.checkoutId, product_slug: product.slug, checkout_flow: 'stripe' },
}, { idempotencyKey: `takimia:elements:${input.checkoutId}` });
```

**Problem:** When orderId is provided, it's not set in the initial session creation. It's added later via update (line 86).

**What to change:**
Conditionally include `client_reference_id` and `metadata.order_id` in the INITIAL create call when `input.orderId` is available.

**New code (replace lines 68-82):**
```typescript
} else {
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + 31 * 60; // Always use current time + 31 minutes for new sessions
  
  // Build session metadata: include order_id from the start if available
  const sessionMetadata: Record<string, string> = {
    checkout_id: input.checkoutId,
    product_slug: product.slug,
    checkout_flow: 'stripe',
  };
  
  // Build PaymentIntent metadata: include order_id from the start if available
  const paymentIntentMetadata: Record<string, string> = {
    product_slug: product.slug,
    checkout_flow: 'stripe',
  };
  
  if (input.orderId) {
    sessionMetadata.order_id = input.orderId;
    paymentIntentMetadata.order_id = input.orderId;
  }
  
  session = await stripe.checkout.sessions.create({
    ui_mode: 'custom',
    mode: 'payment',
    line_items: [{
      price_data: { currency, unit_amount: amount, product_data: { name: product.title } },
      quantity: 1,
    }],
    return_url: `${origin}/thankyou?session_id={CHECKOUT_SESSION_ID}&payment_method=stripe`,
    expires_at: expiresAt,
    shipping_address_collection: { allowed_countries: ['US'] },
    permissions: { update_shipping_details: 'server_only' },
    client_reference_id: input.orderId, // Stripe-native order reference
    payment_intent_data: { metadata: paymentIntentMetadata },
    metadata: sessionMetadata,
  }, { idempotencyKey: `takimia:elements:${input.checkoutId}` });
}
```

**Verification:**
- Build: `npm run build`
- Test: Complete checkout flow, check Stripe Dashboard → Checkout Session → metadata should contain order_id
- Test: Check PaymentIntent metadata in Stripe Dashboard → should also contain order_id

---

### Step 2.2: Remove Redundant metadata.order_id Update

**File:** `src/lib/stripe/elementsSession.ts`

**Lines to modify:** Line 86 (stripe.checkout.sessions.update)

**Current code at line 86:**
```typescript
session = await stripe.checkout.sessions.update(session.id, {
  metadata: { order_id: order.id },
  collected_information: {
    // ... shipping details
  },
});
```

**What to change:**
Since we now set `metadata.order_id` in the INITIAL create (Step 2.1), the update call only needs to handle `collected_information` (shipping). Remove the metadata update.

**New code (replace lines 86-99):**
```typescript
session = await stripe.checkout.sessions.update(session.id, {
  collected_information: {
    shipping_details: {
      name: shipping.fullName || shipping.email,
      address: {
        line1: shipping.streetAddress,
        line2: shipping.addressLine2 || '',
        city: shipping.city,
        state: getRegionCode(shipping.countryCode, shipping.state),
        postal_code: shipping.zipCode,
        country: shipping.countryCode,
      },
    },
  },
});
```

**Verification:**
- Build: `npm run build`
- Test: Complete checkout, verify session.metadata.order_id is still present (set from create, not update)

---

### Step 2.3: Make PaymentIntent Metadata Update Synchronous with Idempotency

**File:** `src/lib/stripe/elementsSession.ts`

**Lines to modify:** Lines 100-108 (PaymentIntent metadata update block)

**Current code:**
```typescript
const linkedPaymentIntentId = intentId(session);
const updatePaymentIntent = stripe.paymentIntents?.update;
if (linkedPaymentIntentId && updatePaymentIntent) {
  try {
    await updatePaymentIntent.call(stripe.paymentIntents, linkedPaymentIntentId, {
      metadata: { order_id: order.id, product_slug: product.slug, checkout_flow: 'stripe' },
    });
  } catch (error) {
    console.warn('[Stripe Checkout] Could not attach order metadata to PaymentIntent; session reconciliation remains available.', error);
  }
}
```

**Problem:** No idempotency key, and it's in a try-catch that swallows errors.

**What to change:**
1. Since we already set PaymentIntent metadata in the initial create (Step 2.1), this block is now ONLY needed if the session was created WITHOUT an orderId and is being updated later.
2. Add idempotency key.
3. Remove try-catch (let errors propagate so we know about failures).

**New code (replace lines 100-108):**
```typescript
// Keep the PaymentIntent independently traceable. This update is now only
// needed if the session was created without an orderId initially (rare edge case).
const linkedPaymentIntentId = intentId(session);
const updatePaymentIntent = stripe.paymentIntents?.update;
if (linkedPaymentIntentId && updatePaymentIntent && !session.metadata?.order_id) {
  await updatePaymentIntent.call(stripe.paymentIntents, linkedPaymentIntentId, {
    metadata: { order_id: order.id, product_slug: product.slug, checkout_flow: 'stripe' },
  }, {
    idempotencyKey: `takimia:pi-meta:${order.id}:${linkedPaymentIntentId}`,
  });
}
```

**Verification:**
- Build: `npm run build`
- Test: Create session, pay immediately → PaymentIntent should have order_id from initial create
- Test: Webhook event arrives → should find order via PaymentIntent metadata

---

## CRITICAL-3: Multi-Tab Session Corruption

### Files to Modify
1. `src/app/checkout/page.tsx` (lines 38, 607, 638)
2. `src/lib/stripe/elementsSession.ts` (lines 59-65, session reuse validation)

---

### Step 3.1: Add Tab-Scoped Session Identifier

**File:** `src/app/checkout/page.tsx`

**Lines to modify:** Line 38 (ref declarations)

**Current code at line 38:**
```typescript
const stripeSession = useRef<{ checkoutId: string; sessionId: string; clientSecret: string; expiresAt: number } | null>(null);
```

**What to do:**
Add a `tabId` ref that's initialized once per component mount with a unique UUID. This prevents session sharing across tabs.

**New code (add after line 38):**
```typescript
const stripeSession = useRef<{ checkoutId: string; sessionId: string; clientSecret: string; expiresAt: number } | null>(null);
const tabId = useRef<string | null>(null);

// Initialize tabId once on mount
if (typeof window !== 'undefined' && !tabId.current) {
  tabId.current = crypto.randomUUID();
}
```

**Verification:**
- Build: `npm run build`
- Test: Open 2 tabs, check console → each should have different tabId

---

### Step 3.2: Update Session Storage Key to Include Tab ID

**File:** `src/app/checkout/page.tsx`

**Current state:** The audit report mentions `sessionStorage.setItem` at line 638, but the current code uses React refs instead of sessionStorage. The stripeSession is stored in `stripeSession.current` and is NOT persisted across page reloads.

**Discovery:** The code was ALREADY refactored away from sessionStorage (mentioned in audit as commit 715d9ef). The multi-tab issue is ALREADY FIXED in the current implementation because each tab has its own component instance with its own `stripeSession.current` ref.

**What to verify:**
Confirm that `stripeSession.current` is NOT shared across tabs (it's component-scoped, not browser-storage-scoped).

**No code changes needed for Step 3.2** — the refactoring already fixed this.

**Verification:**
- Build: `npm run build`
- Test: Open checkout in Tab 1, start payment flow (creates session in stripeSession.current)
- Test: Duplicate tab (Tab 2), change address, continue to payment
- Confirm: Tab 2 creates a NEW session (stripeSession.current is tab-local)

---

### Step 3.3: Add Server-Side Session Reuse Validation

**File:** `src/lib/stripe/elementsSession.ts`

**Lines to modify:** Lines 59-65 (session reuse block)

**Current code at line 59:**
```typescript
let session: Stripe.Checkout.Session;
if (input.sessionId) {
  session = await stripe.checkout.sessions.retrieve(input.sessionId);
  const secretMismatched = typeof session.client_secret === 'string' && session.client_secret !== input.clientSecret;
  if (!input.clientSecret || secretMismatched ||
    session.metadata?.checkout_id !== input.checkoutId || session.metadata?.product_slug !== product.slug ||
    session.metadata?.checkout_flow !== 'stripe' || session.ui_mode !== 'custom') {
    throw new ElementsSessionError('This checkout does not match your session. Please restart secure payment.', 403);
  }
}
```

**What to add:**
Check if the session's `metadata.order_id` is set and differs from `input.orderId`. This detects when a cached session is being reused with a different order (cross-order payment attempt).

**New code (replace lines 59-68):**
```typescript
let session: Stripe.Checkout.Session;
if (input.sessionId) {
  session = await stripe.checkout.sessions.retrieve(input.sessionId);
  const secretMismatched = typeof session.client_secret === 'string' && session.client_secret !== input.clientSecret;
  if (!input.clientSecret || secretMismatched ||
    session.metadata?.checkout_id !== input.checkoutId || session.metadata?.product_slug !== product.slug ||
    session.metadata?.checkout_flow !== 'stripe' || session.ui_mode !== 'custom') {
    throw new ElementsSessionError('This checkout does not match your session. Please restart secure payment.', 403);
  }
  
  // CRITICAL: Prevent cross-order payment when session is reused with different orderId
  if (input.orderId && session.metadata?.order_id && session.metadata.order_id !== input.orderId) {
    console.warn(`⚠️ [Security] Session reuse with different order: session has ${session.metadata.order_id}, request has ${input.orderId}`);
    throw new ElementsSessionError('This session is assigned to a different order. Please reload checkout and try again.', 403);
  }
}
```

**Verification:**
- Build: `npm run build`
- Test: Create order A, capture sessionId
- Test: Create order B, call create-stripe-checkout with order B's orderId but order A's sessionId
- Confirm: Returns 403 with "assigned to a different order" message

---

## CRITICAL-4: Missing Webhook Secret

### Files to Modify
1. `.env.local`

---

### Step 4.1: Add Webhook Secret Placeholder and Instructions

**File:** `.env.local`

**Lines to modify:** After line 15 (after STRIPE_SECRET_KEY)

**What to do:**
Add a commented-out STRIPE_WEBHOOK_SECRET with clear setup instructions so it's not overlooked during deployment.

**New code (add after line 15):**
```bash
STRIPE_SECRET_KEY=sk_live_REDACTED

# ⚠️ CRITICAL: Webhook Secret is REQUIRED for payment confirmation
# Without this, the webhook endpoint will return 503 and payments cannot be verified.
# 
# Setup instructions:
# 1. Go to Stripe Dashboard: https://dashboard.stripe.com/webhooks
# 2. Click "Add endpoint"
# 3. Enter endpoint URL: https://takimia.com/api/webhooks/stripe
# 4. Select events: checkout.session.completed, payment_intent.succeeded, payment_intent.payment_failed
# 5. Copy the "Signing secret" (starts with whsec_)
# 6. Uncomment the line below and paste the signing secret
# 7. Add this to Vercel Environment Variables for production deployment
#
# STRIPE_WEBHOOK_SECRET=whsec_YOUR_SIGNING_SECRET_HERE

# TODO: Set up webhook endpoint and add the secret above before going live
```

**Verification:**
- Commit check: Ensure `.env.local` is in `.gitignore` (it should be)
- Manual: Read the instructions and verify webhook setup process is clear

---

## TypeScript Compilation Strategy

After each fix, verify TypeScript compilation with this sequence:

### Per-File Verification
After modifying each file:
```bash
npm run build
```

Expected output:
- ✓ Compiled successfully
- No type errors in modified files

### Common Type Errors to Watch For

1. **Import errors:**
   - `checkRateLimit` not found → ensure `src/lib/rateLimit.ts` is created
   - `cookies` not found → ensure `import { cookies } from 'next/headers'` is at top of file

2. **Type mismatches:**
   - `metadata` object → ensure all values are `string` type (Stripe requirement)
   - `orderId` checks → ensure `input.orderId` is checked with `typeof` before use

3. **Missing types:**
   - Rate limit return type → `{ allowed: boolean; retryAfter?: number }`
   - Cookie value type → `string | undefined`

### Full Build Verification
After all 4 critical fixes:
```bash
# Clean build
rm -rf .next
npm run build
```

Expected: No TypeScript errors across entire project.

### Runtime Verification Checklist

1. **Rate Limiting:**
   - Submit checkout form 4 times in 1 minute → 4th succeeds, 5th returns 429
   - Wait 1 minute → next request succeeds

2. **Session Cookie:**
   - Submit form → Check browser DevTools → Application → Cookies → `takimia_checkout_session` exists
   - Cookie has `httpOnly: true` and `secure: true` (in production)

3. **Stripe Metadata:**
   - Complete a test checkout
   - Check Stripe Dashboard → Checkout Session → metadata contains `order_id`
   - Check Stripe Dashboard → PaymentIntent → metadata contains `order_id`

4. **Multi-Tab:**
   - Open checkout in 2 tabs
   - Start payment in Tab 1
   - Duplicate tab (Tab 2)
   - Verify: Tab 2 creates a NEW session (not shared with Tab 1)

5. **Webhook:**
   - Deploy to production with STRIPE_WEBHOOK_SECRET set
   - Complete a test payment
   - Check `/api/webhooks/stripe` logs → should NOT return 503

---

## Existing Helper Functions Found

### Product Fetch
- **Function:** `getProductBySlug(slug: string): Promise<Product | null>`
- **Location:** `src/lib/supabase/products.ts`
- **Usage:** Already used in send-shipping-email.ts line 161

### Supabase Client
- **Client:** `supabaseAdmin`
- **Location:** `src/lib/supabase/server.ts`
- **Usage:** Already used throughout checkout APIs

### Cookie Helpers
- **Function:** `cookies()` from `next/headers` (async in Next.js 15)
- **Pattern:** `const cookieStore = await cookies(); cookieStore.get('name')?.value`
- **Example:** See `src/lib/supabase/auth-server.ts:23`

---

## Dependencies Confirmation

**No new npm packages required.** All implementations use:
- Native Next.js APIs (`cookies()`, `headers()`)
- Native JavaScript (`Map`, `crypto.randomUUID()`)
- Existing project dependencies (Stripe SDK, Supabase)

---

## File-by-File Summary

| File | Lines Changed | Changes |
|------|---------------|---------|
| `src/lib/rateLimit.ts` | 42 (new) | In-memory rate limiter module |
| `src/app/api/send-shipping-email/route.ts` | +30 lines | Rate limit, price validation, session cookie |
| `src/app/api/create-stripe-checkout/route.ts` | +55 lines | Rate limit, session validation |
| `src/lib/stripe/elementsSession.ts` | ~15 lines modified | Metadata in initial create, reuse validation |
| `src/app/checkout/page.tsx` | +5 lines | Tab ID ref (optional, already fixed) |
| `.env.local` | +18 lines | Webhook secret instructions |

**Total:** ~165 lines added/modified across 6 files.

---

## Post-Implementation Testing Plan

### Manual Test Scenarios

1. **Normal Checkout Flow:**
   - Add product to cart → Checkout → Fill form → Continue to payment → Pay → Verify order marked paid

2. **Rate Limit Boundary:**
   - Submit form 3 times rapidly → all succeed
   - Submit 4th time → fails with 429
   - Wait 60 seconds → next request succeeds

3. **Price Tampering Attempt:**
   - Open DevTools → localStorage → change product price to $0.01
   - Submit checkout → order saves with DB price, log shows warning

4. **Session Hijacking Attempt:**
   - Complete checkout → capture orderId from network tab
   - Open new incognito window → manually craft POST to `/api/create-stripe-checkout` with stolen orderId
   - Verify: Returns 403 (no cookie)

5. **Cross-Order Payment Attempt:**
   - Create order A → capture sessionId
   - Create order B → call create-stripe-checkout with order B orderId + order A sessionId
   - Verify: Returns 403 "assigned to a different order"

6. **Multi-Tab Isolation:**
   - Open checkout Tab 1 → start payment flow
   - Duplicate to Tab 2 → change address → continue to payment
   - Verify: Each tab has independent session (no corruption)

---

## Notes for Implementer

1. **Order of implementation matters:** Create `rateLimit.ts` FIRST before modifying API routes.

2. **Cookie security:** The `httpOnly` and `secure` flags prevent XSS/MITM attacks. Never remove these.

3. **Rate limit thresholds:** 3 req/min for send-shipping-email, 5 req/min for create-stripe-checkout are starting points. Monitor production logs and adjust if legitimate users are blocked.

4. **Webhook secret:** The instructions in `.env.local` MUST be followed before production deployment. Without it, payments will succeed in Stripe but orders won't be marked paid in the database.

5. **Backward compatibility:** These changes do NOT break existing incomplete orders. Old sessions (pre-fix) will simply expire and users will create new ones.

6. **Logging:** The security warnings (price mismatch, session mismatch) MUST remain in production. They provide forensic evidence of attack attempts.

---

## Success Criteria

All 4 CRITICAL issues are resolved when:

- [ ] Rate limiting blocks >3 req/min on send-shipping-email
- [ ] Rate limiting blocks >5 req/min on create-stripe-checkout
- [ ] Server-side price validation logs tampering attempts
- [ ] Session cookie prevents cross-user order hijacking
- [ ] Stripe session metadata includes `order_id` from creation (not update)
- [ ] PaymentIntent metadata includes `order_id` from creation
- [ ] Multi-tab sessions are isolated (no cross-tab corruption)
- [ ] Server rejects session reuse with different orderId
- [ ] `.env.local` has webhook secret setup instructions
- [ ] TypeScript compiles without errors
- [ ] All manual test scenarios pass

---

**END OF PLAN**
