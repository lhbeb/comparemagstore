# Stripe Checkout Session confirmation audit — 2026-10-23

## Reproduced with the real Stripe SDK

A local harness mounted the repository's actual StripeElementsCheckout component
with a fresh unpaid live Checkout Session, displayed Stripe's session total,
and synchronized a fictional QA shipping address. No card information was entered,
no order emails were sent, and no payment was made.

1. The first confirmation returned:
   `You cannot provide returnUrl to confirm() when return_url was already provided when creating the Checkout Session.`
2. Removing that duplicate exposed a second integration rejection:
   `You passed billingAddress.name to confirm(), but Payment Element may also be collecting this field.`
3. After removing the duplicate returnUrl and disabling Stripe's duplicate
   name/email/address fields, the same confirmation reached normal card validation:
   `Your card number is incomplete.` The Pay button became available for retry.

These were frontend integration failures before payment submission, so an unpaid
Session or a PaymentIntent without an error does not establish customer abandonment.
The two successful legacy PaymentIntents do not validate the newer Session flow.

## Related fixes

- Render only the viewport's Payment Element instead of two CSS-hidden instances.
- Record sanitized caught errors by configuration, loading, shipping-refresh,
  and confirmation stage in the existing error log. No addresses, card fields,
  API keys, or client secrets are included.
- Add current Checkout Sessions to the admin checker, with saved shipping and
  order linkage, and display actual decline/cancellation codes.
- Register the active account's missing webhook endpoint through the setup script;
  keep its signing secret in the server-only protected payment settings table,
  bound to the active publishable key and environment.
- Resolve PaymentIntent webhook order references through their Checkout Session
  when the intent was created after shipping was saved.

## Limits of verification

The real SDK test proves these configuration rejections are removed and card
validation is reachable. It does not prove a complete charge, 3DS challenge,
return, order update, and paid notification. A matching Stripe test-mode key pair
or an authorized real purchase is still required to verify that full sequence.
