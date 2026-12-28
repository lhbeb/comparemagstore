# Takimia Square Make Scenario

Create a **new, dedicated scenario** for Square. Keep the live Stripe scenario unchanged. The Square scenario accepts only a short-lived Takimia ticket; Square secrets come from the restricted database worker function, never from the browser request.

Leave **sequential processing disabled** for this scenario: Make does not support sequential processing with the synchronous webhook response this checkout requires. It shares the existing restricted Make database connection and does not edit or add modules to Stripe's scenario.

## Scenario modules

1. **Custom webhook** — receive `{"action":"square-checkout","ticket":"..."}` from Takimia. Reject other actions and missing tickets.
2. **PostgreSQL: execute query** — `select * from takimia_make.prepare_square($1)` with the webhook ticket as `$1`. Configure the existing restricted `takimia_make_checkout` database connection. The query returns `square_access_token`, `square_api_base_url`, `square_request`, and `idempotency_key` only for the current unexpired ticket and enabled environment.
3. **HTTP: make a request** — `POST {{square_api_base_url}}/v2/online-checkout/payment-links`; headers `Authorization: Bearer {{square_access_token}}`, `Content-Type: application/json`, `Square-Version: 2026-11-18`; request body is the `square_request` JSON returned by the SQL function. Do not configure a retry with a new idempotency key. Square's idempotency key is already stable for the saved order.
4. **PostgreSQL: execute query** — `select * from takimia_make.finish_square($1,$2::jsonb)` with ticket and the complete HTTP response body. This validates the returned URL/order identifiers and binds the Square payment link and order to the Takimia order.
5. **Webhook response** — return HTTP 200 with JSON `{"checkout_url":"{{checkout_url}}"}` from the `finish_square` result. Return a non-2xx response on any prior module failure. Do not include Square tokens in logs, email, or webhook responses.

Square's `redirect_url` must use the existing Make browser-return webhook (`Takimia Hosted Checkout Browser Return`), not the store URL. Pass `result=success` and an opaque `session_id` in the form `square:<order_id>:<receipt-token>`. That scenario already responds with a 303 to Takimia's thank-you page; the page decodes the value and verifies the Square payment. Keep Stripe return behavior unchanged. Square receives a generic line-item name (`<customer name> - Invoice`) and the current invoice date in hidden order metadata; do not send the product title or slug.

## Payment confirmation and Square privacy

Square's `redirect_url` must use the existing Make browser-return webhook (`Takimia Hosted Checkout Browser Return`), never a Takimia URL. Make sends the customer to the thank-you page with the opaque order receipt token. The thank-you page calls Takimia's verifier, which validates that token, retrieves the Square order and completed payment with the saved server-side credentials, checks account/location/amount/currency, records the payment, and sends the admin success email. The verifier retries while Square is still finalizing the payment.

Do not register a Square payment notification subscription. This keeps the store host out of Square's notification logs. Saving Square credentials removes any old Takimia-owned notification subscriptions. Admin payment status is reconciled when the buyer returns through Make, like the Stripe hosted return flow. If a buyer pays but closes Square before the return redirect, the automatic return-based confirmation will not run; reconcile that payment from Square account history or have the buyer reopen the confirmation link.

## Enable checklist

1. Apply `database/migrations/20261125_add_square_checkout.sql` to the Takimia Supabase project.
2. Provision the existing Make PostgreSQL connection role as described by `20261123_make_sandbox_checkout.sql`; grant it access only through the Square worker functions.
3. Create and activate the separate Make scenario above. Its webhook URL is already stored in Square settings.
4. Enter the Square Sandbox Application ID, personal access token, and Location ID. Saving removes any old Takimia payment notification subscriptions and enables Square. Run a sandbox test order and confirm the paid status after the Make return.
5. Save the Production credentials. Assign a test product to `Square Checkout` and complete a test payment before using production.

Current Takimia checkout has no configured tax calculator or paid shipping charge. Square therefore receives the saved product total and zero additional shipping/tax. Configure tax/shipping policy explicitly before selling products that require those charges.
