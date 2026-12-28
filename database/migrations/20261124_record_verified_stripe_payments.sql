-- Treat verified Stripe payments as conversions in Takimia's order reporting.
begin;

update public.orders
set is_converted = true,
    updated_at = now()
where checkout_flow in ('stripe', 'stripe-hosted')
  and status = 'paid'
  and stripe_payment_status = 'succeeded'
  and paid_at is not null
  and is_converted is distinct from true;

commit;
