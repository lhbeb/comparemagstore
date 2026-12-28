# Stripe confirmation without webhooks

## Optional Recovery Job

This document describes an optional background recovery job, not a requirement
for embedded checkout or session expiration. Do not activate it when cron jobs
are unwanted. The current embedded checkout uses Checkout Sessions with Stripe's
native 31-minute expiry and the existing database Stripe keys. No webhook secret
or scheduler secret is required for that flow.

Delivery details are intentionally saved before payment. The verified thank-you
return marks a matching payment paid and sends the separate payment-confirmed
admin email without a webhook. If the buyer never returns, unattended database
updates require an optional webhook or recovery job. Stripe still expires an
unpaid session independently; expiry does not delete its historical record.

## Background Recovery

The recurring reconciliation job reads Stripe directly. It does not depend on a
buyer returning to `/thankyou` or on Stripe delivering webhook events.

Delivery details are saved as `pending_payment`, and the initial order email is
attempted before payment is enabled. A matching `succeeded` PaymentIntent marks
the order `paid`. The separate payment-confirmed email uses the existing atomic
notification claim; failed notifications remain eligible for retry. If the
initial email failed, it is retried before the payment-confirmed email is sent.
The Payment Element remains visible on page load. Only its Pay button is disabled
until the delivery address is saved and the PaymentIntent is linked to that order.
The linking API verifies the saved address, product, amount, and currency.

## Activation

1. Apply `database/migrations/20261022_stripe_payment_notifications.sql`, then
   `database/migrations/20261022_stripe_reconciliation.sql` in Takimia's Supabase.
2. Deploy this code. The production server must have `CRON_SECRET` configured.
3. In Supabase Vault, create `takimia_stripe_reconciliation_token` with that same
   secret. Run `database/setup/stripe-reconciliation-cron.sql`. This creates the
   one-minute Supabase Cron job; no Vercel Pro subscription is required.

The scheduled request is:

```http
POST https://www.takimia.com/api/cron/reconcile-stripe-payments
Authorization: Bearer <CRON_SECRET>
```

Other schedulers can call the same endpoint. The secret is required, including
for Vercel cron callers; the `x-vercel-cron` header alone is not accepted.
Never commit the token or paste it into the setup SQL file.

## Recovery and observability

- Due unresolved orders are revisited without an age cutoff. Separate paid-order
  checks retry notifications independently of the original order email status.
- A bounded, paginated Stripe PaymentIntent history sweep runs alongside order
  checks. Server metadata or a matching Checkout Session can recover a local
  payment link that failed to persist. Unrelated Stripe payments are ignored.
- Every fully inspected payment checkpoints its cursor. An interrupted job
  resumes at the next payment. Once the sweep finishes, it starts again to catch
  older PaymentIntents that succeeded after the previous inspection. This avoids
  relying on Stripe's 30-day Events API retention window.
- A database lease prevents overlapping jobs. A crashed worker's lease expires
  after two minutes; already sent payment emails remain deduplicated.
- `orders.stripe_reconciliation_error` records amount/reference mismatches for
  review. They never mark an order paid. `stripe_reconciliation_state` records
  the cursor, last attempt, last successful run, last completed sweep, and errors.
- Inspect Supabase Cron's run history and the HTTP response for scheduler errors.
  Healthy operation requires recurring successful requests. After deployment,
  confirm `last_success_at` advances every few minutes.

Supabase documents this scheduler pattern at
https://supabase.com/docs/guides/functions/schedule-functions.

Ordinary confirmation should arrive on the next scheduled check. Scheduler or
provider outages delay confirmation; saved progress and repeated sweeps allow
recovery after service returns. No polling system can promise zero delay or
unconditional delivery while its scheduler, database, Stripe, or email provider
is unavailable.

This job confirms orders and sends admin emails. Google Ads browser conversion
events still require the customer's browser to load the thank-you page; uploading
offline conversions would require a separate Google Ads API integration.

## Validation

Run `npm run test:stripe` and `npm run build`. Tests use synthetic payment records
and injected email/database effects; they do not charge cards or send emails.
