# Stripe Checkout Flow Audit Plan

## Workdir Confirmation
**Workdir:** `c:/Users/mehdi/OneDrive/Desktop/my websites all/takimia.com`

## File Inventory (11/11 files found)
All files from the brief were successfully located:

| File | Status | Absolute Path |
|------|--------|--------------|
| `.env.local` | ✓ FOUND | `c:\Users\mehdi\OneDrive\Desktop\my websites all\takimia.com\.env.local` |
| `src/lib/supabase/payment-settings.ts` | ✓ FOUND | `c:\Users\mehdi\OneDrive\Desktop\my websites all\takimia.com\src\lib\supabase\payment-settings.ts` |
| `src/config/stripe.ts` | ✓ FOUND | `c:\Users\mehdi\OneDrive\Desktop\my websites all\takimia.com\src\config\stripe.ts` |
| `src/lib/stripe/elementsSession.ts` | ✓ FOUND | `c:\Users\mehdi\OneDrive\Desktop\my websites all\takimia.com\src\lib\stripe\elementsSession.ts` |
| `src/app/api/create-stripe-checkout/route.ts` | ✓ FOUND | `c:\Users\mehdi\OneDrive\Desktop\my websites all\takimia.com\src\app\api\create-stripe-checkout\route.ts` |
| `src/app/checkout/page.tsx` | ✓ FOUND | `c:\Users\mehdi\OneDrive\Desktop\my websites all\takimia.com\src\app\checkout\page.tsx` |
| `src/components/StripeElementsCheckout.tsx` | ✓ FOUND | `c:\Users\mehdi\OneDrive\Desktop\my websites all\takimia.com\src\components\StripeElementsCheckout.tsx` |
| `src/app/api/verify-payment/route.ts` | ✓ FOUND | `c:\Users\mehdi\OneDrive\Desktop\my websites all\takimia.com\src\app\api\verify-payment\route.ts` |
| `src/app/thankyou/page.tsx` | ✓ FOUND | `c:\Users\mehdi\OneDrive\Desktop\my websites all\takimia.com\src\app\thankyou\page.tsx` |
| `src/lib/supabase/orders.ts` | ✓ FOUND | `c:\Users\mehdi\OneDrive\Desktop\my websites all\takimia.com\src\lib\supabase\orders.ts` |
| `src/app/api/webhooks/stripe/route.ts` | ✓ FOUND | `c:\Users\mehdi\OneDrive\Desktop\my websites all\takimia.com\src\app\api\webhooks\stripe\route.ts` |

## Parallel Audit Branches

### Branch A: Configuration & Environment Audit
**Owner:** Configuration Auditor  
**Files:**
- `.env.local`
- `src/lib/supabase/payment-settings.ts`
- `src/config/stripe.ts`

**Focus:**
- Stripe API key sources and precedence (env vs DB)
- Environment variable validation and fallback logic
- Security of sensitive data storage
- Configuration loading resilience

### Branch B: Checkout Session Management Audit
**Owner:** Session Management Auditor  
**Files:**
- `src/lib/stripe/elementsSession.ts`
- `src/app/api/create-stripe-checkout/route.ts`
- `src/app/checkout/page.tsx`
- `src/components/StripeElementsCheckout.tsx`

**Focus:**
- Session creation parameters and validation
- Cart/line item data integrity
- Session expiration handling
- User experience flow correctness
- Client-side Stripe Elements initialization

### Branch C: Payment Verification & Order Management Audit
**Owner:** Payment Verification Auditor  
**Files:**
- `src/app/api/verify-payment/route.ts`
- `src/app/thankyou/page.tsx`
- `src/lib/supabase/orders.ts`

**Focus:**
- Payment verification logic (client-side polling)
- Order creation and status updates in Supabase
- Thank you page conversion tracking
- Order data consistency between Stripe and DB

### Branch D: Error Handling & UX Audit
**Owner:** Error Handling Auditor  
**Files:**
- `src/app/api/webhooks/stripe/route.ts`
- All files for error boundary inspection

**Focus:**
- Webhook signature verification
- Webhook event processing resilience
- Error recovery mechanisms
- User-facing error messages
- Graceful degradation under failure

## Shared Sub-Report Format

Each branch must produce a sub-report with this exact format:

```
## [Branch Name] Audit Results

### Checked Items
[PASS|FAIL] Item description - [file:line-numbers] - Risk note - [BLOCKER|HIGH|MEDIUM|LOW]

Example:
FAIL Stripe secret key missing fallback - .env.local:5 - No DB fallback for production keys - BLOCKER

### Sub-verdict
**Overall status:** [PASS|FAIL|PARTIAL]
**Critical issues:** [number]
**High-priority issues:** [number]
**Blockers to production:** [list of file:issue pairs]
**Recommendations:** [bullet list]
```

## Cross-Component Seams Verification

The final aggregator must verify these end-to-end seams. Each branch must record the raw facts for their domain:

### Seam 1: Return URL Consistency
**Fact:** `return_url` string used across three points must match exactly
- **Branch B** records: Session creation `return_url` from `create-stripe-checkout/route.ts`
- **Branch C** records: `verify-payment` route URL parsing
- **Branch C** records: `thankyou` page URL parameter expectations

### Seam 2: Conversion Tracking Events
**Fact:** Conversion pixels must fire exactly once per successful purchase with deduplication
- **Branch C** records: Google Ads purchase event in `thankyou/page.tsx`
- **Branch C** records: Meta Pixel event in `thankyou/page.tsx`
- **Branch C** records: Deduplication mechanism (cookie/localStorage/DB flag)

### Seam 3: Order Status Reconciliation
**Fact:** Order status must be consistent between client verification and webhook paths
- **Branch C** records: Client-side verification status update logic
- **Branch D** records: Webhook order status update logic
- **Both** record: Conflict resolution strategy if both paths trigger

### Seam 4: Stripe Key Source Precedence
**Fact:** Runtime key loading must follow correct precedence (DB > env > fallback)
- **Branch A** records: Key loading precedence from `payment-settings.ts` and `stripe.ts`
- **All branches** record: Any direct key usage bypassing the standard loading

### Seam 5: Session Expiration Handling
**Fact:** Session expiration value must be consistent and provide adequate UX
- **Branch B** records: Session expiration from `elementsSession.ts` or checkout creation
- **Branch C** records: Client-side polling timeout alignment
- **Branch D** records: Webhook processing window alignment

## Existing Test Suites for Signal

Branches should run these test suites to gather signal about production readiness:

### Stripe Reconciliation Tests
```bash
npm run test:stripe
```
**Tests:** `tests/stripe-reconciliation.test.ts`
**Purpose:** Verifies order data consistency between Stripe and Supabase

### Stripe Checker Tests
```bash
npm run test:stripe-checker
```
**Tests:** `tests/stripe-checker.test.ts`
**Purpose:** Validates Stripe configuration and API connectivity

### Stripe UI Tests
```bash
npm run test:stripe-ui
```
**Tests:** `tests/stripe-checkout-ui.test.cjs` (Playwright)
**Purpose:** End-to-end UI flow testing with real browser interaction

## Audit Execution Notes

1. **Read-only audit:** No code modifications allowed
2. **Evidence-based:** All findings must reference specific file lines
3. **Production mindset:** Evaluate for ad-scale resilience (high traffic, potential race conditions)
4. **Devil details:** Check edge cases, error recovery, logging, monitoring
5. **Cross-branch coordination:** Share findings on shared files through the aggregator
6. **Test evidence:** Include test suite results in sub-report verification

## Expected Output Structure
```
.agents/tasks/stripe-audit/
├── audit-plan.md (this file)
├── branch-a-config.md
├── branch-b-session.md
├── branch-c-payment.md
├── branch-d-error.md
└── final-aggregated-report.md
```