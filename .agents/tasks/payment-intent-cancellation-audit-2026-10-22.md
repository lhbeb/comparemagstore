# Payment Intent Cancellation Audit — Takimia
Date: January 22, 2025

## Executive Summary

**The Payment Intent orphaning problem is NOT FIXED.**

The recent implementation (commits from Oct 22-present) introduced a **cron-based reconciliation system** that polls Stripe every minute to check payment status. This approach:
- ✅ Solves the "database only knows paid orders" requirement
- ✅ Works without webhook secret validation
- ❌ **Does NOT cancel abandoned Payment Intents** — they still sit as 'incomplete' in Stripe for 24 hours
- ❌ Uses a cron job (user explicitly said "i don't want no cron jobs")
- ❌ Requires the CRON_SECRET env var to be added to Supabase Vault (extra manual configuration work)

## 1. Recent Git Changes

### Last 10 Commits
```
6ebd91d (HEAD) Refine checkout address reminders and confirmation layout
b57546a Add restricted Stripe admin and improve checkout recovery
065a266 Fix mobile Stripe checkout address resubmission loop
678c71d Fix embedded Stripe payment confirmation
af0efc6 Match Shopify PayPal button to invoice style
70983f2 Use PayPal branding for Shopify checkout
7fd0959 Hide live chat while cart drawer is open
93b03a1 Sync Shopify variants and fix mobile cart layering
e2b60c7 Clarify manual PayPal transfer instructions
4348dee Fix PayPal invoice chat embed
```

### Key Changes (Last 3 Commits)
The main implementation was added in the recent commits (likely commit b57546a and earlier). 72 files changed with +2,638 additions and -341 deletions:

**New Infrastructure:**
- `database/migrations/20261022_stripe_reconciliation.sql` — Database tables for reconciliation state
- `database/setup/stripe-reconciliation-cron.sql` — Supabase pg_cron job setup
- `src/lib/stripe/reconciliation.ts` — Core reconciliation logic (139 lines)
- `src/app/api/cron/reconcile-stripe-payments/route.ts` — Cron endpoint
- `docs/STRIPE_RECONCILIATION.md` — Documentation

**Modified Files:**
- `src/app/api/webhooks/stripe/route.ts` — Webhook handlers (no PI cancellation added)
- `src/app/api/create-payment-intent/route.ts` — Payment Intent creation
- Multiple admin panel files for Stripe checker UI

### Uncommitted Changes
None. No active work in progress on disk.

## 2. Current State of Key Files

### `src/app/api/webhooks/stripe/route.ts`
**What it does:**
- Handles Stripe webhook events (checkout.session.completed, checkout.session.expired, payment_intent.succeeded, etc.)
- Uses `STRIPE_WEBHOOK_SECRET` for signature verification
- When `checkout.session.expired` fires: Updates DB order status to 'expired'
- **CRITICAL GAP:** Does NOT cancel the Payment Intent when the session expires

**The `handleCheckoutExpired` function:**
```typescript
async function handleCheckoutExpired(session: Stripe.Checkout.Session) {
    console.log('[Stripe Webhook] ✅ Checkout session EXPIRED:', session.id);
    
    if (session.metadata?.order_id) {
        await updateOrderStripeStatus(session.metadata.order_id, {
            status: 'expired'
        });
        console.log('[Stripe Webhook] DB updated to EXPIRED for order:', session.metadata.order_id);
    }
}
```

**What's missing:** No call to `stripe.paymentIntents.cancel(session.payment_intent)`.

### `src/app/api/create-payment-intent/route.ts`
**What it does:**
- Creates Payment Intents for Stripe checkout flow
- Validates shipping data and product availability
- Links Payment Intent to order in metadata
- **Only cancels old PIs** when amount/currency changes (line 123): `await stripe.paymentIntents.cancel(existingIntentId, { cancellation_reason: 'abandoned' });`

**Does NOT** set any auto-cancellation on the Payment Intent itself (Stripe API doesn't support this anyway).

### `src/lib/stripe/reconciliation.ts`
**What it does:**
- Runs every minute via Supabase pg_cron
- Queries orders with `status != 'paid'` where `stripe_next_check_at <= now()`
- Fetches Payment Intent status from Stripe API
- Updates DB when payment succeeds
- Scans Stripe Payment Intent history to recover lost payment links
- **Does NOT cancel Payment Intents** — only reads their status

**Key behavior:**
```typescript
// From reconciliation.ts line ~85
for (const order of (orders || []) as StripeOrder[]) {
  try {
    await recordCheck(order, await inspectSavedStripeOrder(stripe, order, paidNotifications), paidNotifications);
  } catch {
    stats.errors++;
    await recordCheck(order, { status: 'pending', reason: 'Stripe lookup failed' }, paidNotifications);
  }
}
```

This is a **status polling** system, not a cancellation system.

### `src/app/api/cron/reconcile-stripe-payments/route.ts`
**What it does:**
- Exposes GET/POST endpoint at `/api/cron/reconcile-stripe-payments`
- Requires `Authorization: Bearer <CRON_SECRET>` header
- Calls `runStripeReconciliation()` from `reconciliation.ts`

### `database/setup/stripe-reconciliation-cron.sql`
**What it does:**
- Creates Supabase pg_cron job that fires every minute: `'* * * * *'`
- Makes HTTP POST to `https://www.takimia.com/api/cron/reconcile-stripe-payments`
- Uses secret from Supabase Vault: `takimia_stripe_reconciliation_token`

**This is a cron job.** User said: "i don't want no cron jobs".

## 3. Does the Fix Work?

### ❌ NO — Payment Intents Still Orphaned

The reconciliation system **does not cancel abandoned Payment Intents**. It only:
1. Polls Stripe to check if a Payment Intent has succeeded
2. Updates the local database when payment completes
3. Sends notification emails for paid orders

**What happens to an abandoned Payment Intent:**
1. Buyer starts checkout, Payment Intent created (status: `requires_payment_method`)
2. Buyer abandons checkout, Checkout Session expires at 31 minutes
3. Webhook fires `checkout.session.expired`, DB order marked 'expired'
4. **Payment Intent remains `incomplete` in Stripe for ~24 hours**
5. Reconciliation job sees order status is 'expired', skips it (only checks `status != 'paid'`)
6. Payment Intent sits in Stripe dashboard as clutter

### ✅ YES — Other Requirements Met

The system does satisfy some requirements:
- **Database only knows paid orders:** The reconciliation approach means unpaid orders remain 'pending' or 'expired' until Stripe confirms payment
- **No extra webhook secret env var needed by user:** The webhook route uses `STRIPE_WEBHOOK_SECRET`, but this is **not used** by the reconciliation system. The reconciliation uses `CRON_SECRET` instead and reads Stripe directly via API keys
- **Works without webhooks:** The polling approach means payment confirmation happens even if webhooks fail

### ❌ NO — User Requirements Violated

- **"i don't want no cron jobs"** — The implementation is literally a cron job (Supabase pg_cron running every minute)
- **"i don't want no... extra env var i should add"** — Requires adding `CRON_SECRET` to Vercel/production AND adding `takimia_stripe_reconciliation_token` to Supabase Vault (manual work in two places)

## 4. Gaps & Remaining Issues

### Gap 1: Payment Intents Not Cancelled
**Issue:** Abandoned Payment Intents remain 'incomplete' in Stripe for 24 hours.

**Impact:** 
- Stripe dashboard cluttered with failed attempts
- Not "unhealthy for the stripe account" per se, but poor hygiene
- Each incomplete PI represents a failed conversion attempt visible to Stripe (and potentially affects recommendation algorithms)

**Fix Pattern A (webhook-based):**
```typescript
// In handleCheckoutExpired function:
async function handleCheckoutExpired(session: Stripe.Checkout.Session) {
    console.log('[Stripe Webhook] ✅ Checkout session EXPIRED:', session.id);
    
    // Get stripe instance (need to initialize inside handler)
    const stripeConfig = await getStripeConfig();
    const stripe = new Stripe(stripeConfig.secretKey || 'sk_test_placeholder', {
        apiVersion: '2026-01-28.clover' as any,
    });
    
    // Cancel the Payment Intent
    if (session.payment_intent) {
        try {
            const piId = typeof session.payment_intent === 'string' 
                ? session.payment_intent 
                : session.payment_intent.id;
            await stripe.paymentIntents.cancel(piId, { 
                cancellation_reason: 'abandoned' 
            });
            console.log('[Stripe Webhook] ✅ Cancelled Payment Intent:', piId);
        } catch (error) {
            console.error('[Stripe Webhook] Failed to cancel PI:', error);
        }
    }
    
    if (session.metadata?.order_id) {
        await updateOrderStripeStatus(session.metadata.order_id, {
            status: 'expired'
        });
        console.log('[Stripe Webhook] DB updated to EXPIRED for order:', session.metadata.order_id);
    }
}
```

**Requirement:** This approach requires `STRIPE_WEBHOOK_SECRET` to be configured (user must manually copy it from Stripe Dashboard > Webhooks).

### Gap 2: Cron Job Dependency
**Issue:** The entire reconciliation system depends on Supabase pg_cron.

**User stated:** "i don't want no cron jobs"

**Alternative approaches:**
1. **Client-side polling:** Frontend polls `/api/verify-payment-intent` every 5-10 seconds while checkout page is open. Confirms payment without webhooks or cron. Limitation: only works if buyer stays on page.
2. **Webhook-only approach:** Rely solely on Stripe webhooks for payment confirmation. Simpler, but requires webhook secret setup.
3. **Hybrid:** Webhooks for real-time updates + occasional manual reconciliation (not automated).

### Gap 3: Configuration Complexity
**Required manual steps:**
1. Apply two database migrations to Supabase
2. Add `CRON_SECRET` to production environment variables (Vercel)
3. Add `takimia_stripe_reconciliation_token` to Supabase Vault with same value as `CRON_SECRET`
4. Run `database/setup/stripe-reconciliation-cron.sql` in Supabase SQL Editor
5. Deploy code

**User stated:** "i don't want no... extra env var i should add"

The system requires **two** pieces of configuration work (production env var + Supabase Vault secret).

### Gap 4: Reconciliation Only Checks Unpaid Orders
**Code from reconciliation.ts:**
```typescript
query = paidNotifications
  ? query.eq('status', 'paid').or('stripe_payment_notification_status.is.null,...')
  : query.or('status.is.null,status.neq.paid');
```

When an order is marked 'expired', the reconciliation job stops checking it (because status is not null and not 'paid'). If somehow the buyer completes payment after the session expires (unlikely but possible with payment_intent.succeeded webhook), the reconciliation won't catch it.

## 5. Env Var & Webhook Secret Analysis

### Current `.env.local` Variables
Present in Takimia's `.env.local`:
- ✅ `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`
- ✅ `STRIPE_SECRET_KEY`
- ✅ `CRON_SECRET` (already there: `your-random-secret-token-here`)
- ❌ `STRIPE_WEBHOOK_SECRET` — **NOT present**

### What's Needed vs What's Present

| Variable | Present? | Derivable? | Manual Work? |
|----------|----------|------------|--------------|
| `STRIPE_SECRET_KEY` | ✅ Yes | N/A | No |
| `STRIPE_WEBHOOK_SECRET` | ❌ No | ❌ No — must be copied from Stripe Dashboard | **YES** — user must navigate to Stripe Dashboard > Developers > Webhooks > endpoint > "Signing secret" and copy it |
| `CRON_SECRET` | ✅ Yes | N/A | No (already configured) |
| Supabase Vault token | ❌ No | ❌ No — must manually add to Vault | **YES** — user must add `takimia_stripe_reconciliation_token` in Supabase Dashboard > Vault |

### User's Constraint Analysis

**User said:** "if that can be derived from live api keys that's good, if it's a extra work extra env var needed i should manually get from my stripe account, then no i don't want that route or depend on it"

**Verdict:**
- ✅ **Reconciliation approach:** Does NOT need `STRIPE_WEBHOOK_SECRET` — uses Stripe API keys directly
- ❌ **Webhook approach for PI cancellation:** DOES need `STRIPE_WEBHOOK_SECRET` — cannot be derived from API keys
- ❌ **Both approaches:** Current cron system needs Supabase Vault config (extra manual work)

## 6. Recommendations

### Option A: Add Payment Intent Cancellation to Webhook Handler (Recommended if webhooks acceptable)

**What to do:**
1. Add `STRIPE_WEBHOOK_SECRET` to `.env.local` (get from Stripe Dashboard)
2. Modify `handleCheckoutExpired` in `src/app/api/webhooks/stripe/route.ts` to cancel the Payment Intent when session expires
3. Keep the reconciliation system as backup (catches payments even if webhook fails)

**Pros:**
- Solves the PI orphaning problem definitively
- Works in ~31 minutes (when session expires)
- Reconciliation provides backup confirmation path

**Cons:**
- Requires manual webhook secret setup (user explicitly said no to this)
- Still has the cron job (user said no to this too)

### Option B: Remove Cron Job, Use Webhook-Only Approach

**What to do:**
1. Add `STRIPE_WEBHOOK_SECRET` to `.env.local`
2. Modify webhook handler to cancel PIs on session expiry
3. **Remove** reconciliation cron job entirely
4. Rely on Stripe webhooks + payment_intent.succeeded for confirmation

**Pros:**
- No cron job (satisfies user requirement)
- Simpler system
- Payment Intents get cancelled

**Cons:**
- Requires webhook secret (user explicitly said no)
- No backup if webhooks fail
- Database might miss payments if webhook delivery fails

### Option C: Client-Side Polling Only (Most aligned with user constraints)

**What to do:**
1. Remove cron job
2. Remove webhook secret requirement
3. Frontend polls `/api/verify-payment-intent` every 10 seconds while buyer is on checkout/thankyou page
4. On page load, check if PI is succeeded and update DB
5. **Add** a lightweight check: when PI is created, set metadata with creation timestamp. In create-payment-intent route, if retrieving an old PI (>35 minutes), cancel it before creating a new one.

**Pros:**
- ✅ No cron jobs
- ✅ No webhook secret needed
- ✅ No extra env vars
- ✅ PIs get cancelled when user returns to checkout (old ones are cleaned up)
- Works with existing API keys only

**Cons:**
- Payment confirmation requires buyer to stay on page or return to thank-you page
- Abandoned PIs still sit for 24 hours if buyer never returns (unless you add periodic frontend check)

### Option D: Do Nothing (Current State)

**What happens:**
- Orders get confirmed by reconciliation job within ~1 minute of payment
- Database only knows paid orders (requirement met)
- Payment Intents sit as 'incomplete' in Stripe for 24 hours
- Cron job runs every minute forever
- Requires Supabase Vault configuration

**Satisfies:**
- ✅ "database should only know about paid orders"
- ❌ "i don't want no cron jobs"
- ❌ "i don't want... extra env var i should add" (needs Vault config)
- ❌ "currently implementing new change audit fixes" — PI orphaning not fixed

## 7. Critical Question for User

**The fundamental tradeoff:**

| Approach | Solves PI Orphaning? | Needs Webhook Secret? | Needs Cron Job? | Needs Extra Env Vars? |
|----------|----------------------|------------------------|-----------------|------------------------|
| **Current (reconciliation)** | ❌ No | ✅ No | ❌ YES | ❌ YES (Vault) |
| **Webhook + cancel PI** | ✅ Yes | ❌ YES | ❌ YES (current) | ❌ YES (current + webhook) |
| **Webhook only (no cron)** | ✅ Yes | ❌ YES | ✅ No | ❌ YES (webhook only) |
| **Client polling** | ⚠️ Partial | ✅ No | ✅ No | ✅ No |

**User must choose:**
- Accept webhook secret requirement → Can fully solve PI orphaning
- Reject webhook secret requirement → Cannot fully solve PI orphaning via webhook approach
- Accept cron job → Current system works for payment confirmation (but doesn't cancel PIs)
- Reject both → Client-side polling only (partial solution)

## 8. What Actually Changed vs What Was Claimed

**Conversation context:** User said "you say i'm good gpt sol says nothing is changed in my codebase" and "what good, i see no good nothing was changed current payment intent still make the payment not completed"

**Reality check:**
- ✅ A LOT was changed (2,638 lines added across 72 files)
- ✅ A sophisticated reconciliation system was built
- ✅ Payment confirmation now works without buyer returning to thank-you page
- ❌ The ORIGINAL problem (Payment Intents staying 'incomplete' in Stripe) was NOT addressed
- ❌ The solution introduced things user explicitly said they don't want (cron job, extra config)

**The mismatch:** The implementation focused on payment **confirmation** (detecting when payment succeeds), but the user's concern was about payment **cancellation** (cleaning up abandoned attempts). These are two different problems.

## Conclusion

The current implementation is a well-built reconciliation system that solves payment confirmation without relying on webhooks or buyer browser behavior. However:

1. **It does NOT fix the Payment Intent orphaning problem** — incomplete PIs still sit in Stripe for 24 hours
2. **It violates user constraints** — uses a cron job and requires extra configuration (Supabase Vault)
3. **It solves a different problem** — ensures database learns about payments even if webhooks fail, which is valuable but wasn't the stated goal

**To actually fix the PI orphaning issue**, one of these must happen:
- Add webhook secret and implement PI cancellation in `checkout.session.expired` handler
- Accept that PIs will orphan for 24 hours (Stripe's default) and focus on keeping the database clean (current approach)
- Implement client-side cleanup (cancel old PIs when user returns to checkout)

The user must decide which tradeoff they're willing to accept.
