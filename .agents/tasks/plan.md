# Implementation Plan: Takimia Stripe Checkout Security Fixes

**Task**: Fix all 23 security and data integrity issues in the Stripe checkout flow
**Priority Order**: CRITICAL (3) → HIGH (8) → MEDIUM (12)

---

## Overview

This plan addresses the full audit report from `.agents/tasks/checkout-live-audit-findings.md`. The fixes are organized into 4 feature groups to enable isolated testing and rollback if needed.

**Dependencies**: No external packages required. All rate limiting uses in-memory Map. Session management uses jose (already in package.json).

---

## FEAT-001: CRITICAL Security Fixes

**Files to Create**:
- `src/lib/rateLimit.ts` - In-memory IP-based rate limiter
- `src/lib/session.ts` - HTTP-only cookie session manager

**Files to Modify**:
- `src/app/api/send-shipping-email/route.ts` - Add rate limiting (line 104), price validation (before line 214), session storage (after line 239)
- `src/app/api/create-stripe-checkout/route.ts` - Add rate limiting (line 6), session validation (line 10)
- `src/lib/stripe/elementsSession.ts` - Set metadata in initial session creation (line 72), move PaymentIntent update before return (lines 100-108), add session reuse rejection (line 86)
- `src/app/checkout/page.tsx` - Add tab ID to sessionStorage key (line 638), validate product slug on read
- `.env.local` - Add STRIPE_WEBHOOK_SECRET placeholder with comment

**Verification**:
```bash
# Build check
npm run build

# Rate limiting test
for i in {1..6}; do curl -X POST http://localhost:3000/api/create-stripe-checkout -H "Content-Type: application/json" -d '{"productSlug":"test","checkoutId":"test"}'; done
# Expect: 6th request returns 429

# Multi-tab test (manual)
# 1. Open checkout in 2 tabs
# 2. Fill different addresses
# 3. Verify sessionStorage keys have different tab IDs
# 4. Verify editing address in Tab 2 doesn't affect Tab 1
```

---

## FEAT-002: HIGH Priority Fixes

**Files to Modify**:
- `src/lib/stripe/paymentConfirmation.ts` - Make product_slug validation mandatory (line 68)
- `src/components/StripeElementsCheckout.tsx` - Add expiration check before payment (line 66), add countdown timer
- `src/app/checkout/page.tsx` - Clear session on address edit (line 218)
- `src/app/api/webhooks/stripe/route.ts` - Add route config for raw body access (top of file)
- `src/lib/stripe/elementsSession.ts` - Add idempotency key to PaymentIntent update (line 103)
- `src/app/thankyou/page.tsx` - Add AbortController and exponential backoff (lines 89-100)

**Verification**:
```bash
npm run build

# Expiration test (manual)
# 1. Create Stripe session
# 2. Wait 31+ minutes (or modify expiresAt for faster test)
# 3. Attempt payment
# Expect: "This secure payment session has expired" message

# Webhook test
stripe listen --forward-to localhost:3000/api/webhooks/stripe
# Trigger checkout.session.completed event
# Verify: Event processes successfully

# Address edit test (manual)
# 1. Create session
# 2. Edit address
# Expect: stripeElementsClientSecret becomes null, form resets to Step 1
```

---

## FEAT-003: MEDIUM Priority Fixes (1-6)

**Files to Modify**:
- `src/app/checkout/page.tsx` - Add product slug validation to sessionStorage reads (already in FEAT-001), reset expiration on retry (line 621)
- `src/lib/stripe/elementsSession.ts` - Add server-side shippingData validation (after line 59)
- `src/app/checkout/page.tsx`, `src/app/api/send-shipping-email/route.ts` - Remove console.log with PII (lines 481, 490, 502, 525, etc.)
- `src/app/api/verify-payment/route.ts` - Add rate limiting (line 10, 10 req/min)
- `src/lib/stripe/paymentConfirmation.ts`, `src/app/api/send-shipping-email/route.ts` - Add retry logic with exponential backoff for Supabase calls

**Verification**:
```bash
npm run build

# Email validation test
curl -X POST http://localhost:3000/api/create-stripe-checkout \
  -H "Content-Type: application/json" \
  -d '{"orderId":"test","productSlug":"test","checkoutId":"test","shippingData":{"email":"notanemail"}}'
# Expect: 400 "Invalid email address"

# Postal code validation test
curl -X POST http://localhost:3000/api/create-stripe-checkout \
  -H "Content-Type: application/json" \
  -d '{"orderId":"test","productSlug":"test","checkoutId":"test","shippingData":{"email":"test@test.com","zipCode":"00000","countryCode":"US"}}'
# Expect: 400 "Invalid US postal code"

# PII check
grep -r "console.log" src/ | grep -E "(email|address|streetAddress|fullName)"
# Expect: No matches with PII in output

# verify-payment rate limit
for i in {1..11}; do curl -X POST http://localhost:3000/api/verify-payment -H "Content-Type: application/json" -d '{"sessionId":"cs_test_123"}'; done
# Expect: 11th request returns 429
```

---

## FEAT-004: MEDIUM Priority Fixes (7-12) + LOW Fixes

**Files to Modify**:
- `src/app/checkout/CheckoutShippingStep.tsx` - Fix viewport remount (line 900: default to true)
- `src/app/api/webhooks/stripe/route.ts` - Differentiate transient/permanent errors (lines 56-58)
- `src/lib/shipping.ts` - Verify normalizeShippingData returns new object (no mutation)
- `src/app/api/send-shipping-email/route.ts` - Validate Google Ads attribution GCLID format (line 110)
- `src/lib/stripe/paymentConfirmation.ts` - Fix case-sensitive state matching (lines 33-37), handle Canadian postal codes (line 41)
- `src/lib/stripe/elementsSession.ts`, `src/lib/stripe/paymentConfirmation.ts` - Replace technical error messages with user-friendly messages

**Verification**:
```bash
npm run build

# Viewport remount test (manual)
# 1. Open checkout on desktop
# 2. Open React DevTools, watch for component mounts
# Expect: StripeElementsCheckout mounts once, not twice

# State matching test (manual)
# 1. Save order with state "California"
# 2. Create Stripe session with state "california"
# Expect: Address match succeeds (case-insensitive)

# Canadian postal code test (manual)
# 1. Save order with postal code "K1A 0B1"
# 2. Create session with postal code "K1A0B1"
# Expect: Address match succeeds (first 3 chars match)

# Error message check
grep -rE "(already paid|review for a duplicate)" src/lib/stripe/
# Expect: No matches (replaced with generic messages)
```

---

## Commit Strategy

**Commit 1: CRITICAL fixes** (FEAT-001)
- Message: "fix(checkout): address critical security issues - rate limiting, session auth, race conditions, multi-tab"
- Files: rateLimit.ts, session.ts, send-shipping-email/route.ts, create-stripe-checkout/route.ts, elementsSession.ts, checkout/page.tsx, .env.local

**Commit 2: HIGH fixes** (FEAT-002)
- Message: "fix(checkout): high priority issues - product validation, expiration, address invalidation, webhook config"
- Files: paymentConfirmation.ts, StripeElementsCheckout.tsx, checkout/page.tsx, webhooks/stripe/route.ts, elementsSession.ts, thankyou/page.tsx

**Commit 3: MEDIUM fixes** (FEAT-003, FEAT-004)
- Message: "fix(checkout): medium priority issues - validation, PII removal, error handling, address matching"
- Files: checkout/page.tsx, elementsSession.ts, verify-payment/route.ts, paymentConfirmation.ts, CheckoutShippingStep.tsx, webhooks/stripe/route.ts, shipping.ts, send-shipping-email/route.ts

---

## TypeScript Considerations

**Type Imports Needed**:
```typescript
// src/lib/rateLimit.ts
interface RateLimitRecord {
  count: number;
  resetAt: number;
}

// src/lib/session.ts
interface SessionData {
  orderId: string;
  productSlug: string;
  createdAt: number;
}

// Existing types from @/lib/shipping
import { ShippingData, normalizeShippingData, isPostalCodeValid } from '@/lib/shipping';
```

**No External Dependencies**: All implementations use Node.js built-ins, Next.js APIs, and existing project dependencies (jose for JWT).

---

## Implementation Order Summary

1. **FEAT-001 (CRITICAL)**: Blocks all other features. Must be implemented first to establish secure foundation.
2. **FEAT-002 (HIGH)**: Depends on FEAT-001 (uses session validation). Can be implemented immediately after FEAT-001.
3. **FEAT-003 (MEDIUM 1-6)**: Independent of FEAT-002, depends only on FEAT-001 for rate limiting infrastructure.
4. **FEAT-004 (MEDIUM 7-12 + LOW)**: Independent of all other features. Can be implemented in parallel with FEAT-003 if needed, but recommended sequential for easier debugging.

**Total Estimated Effort**: 4-6 hours for all features (1.5h FEAT-001, 1.5h FEAT-002, 1h FEAT-003, 1h FEAT-004).
