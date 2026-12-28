-- A Stripe idempotency key must identify the exact request. The handoff form
-- is immutable for each ticket, so its digest makes retries stable while a
-- changed form gets a distinct key.
begin;

create or replace function takimia_make.prepare(p_ticket text)
returns table(stripe_key text, stripe_form text, idempotency_key text)
language plpgsql security definer stable set search_path = '' as $$
begin
  return query select btrim(s.secret_key), h.stripe_form,
    'takimia-hosted/' || h.stripe_mode || '/' || h.order_id::text || '/' ||
      encode(sha256(convert_to(h.stripe_form,'UTF8')),'hex')
  from takimia_make.handoffs h
  join public.orders o on o.id=h.order_id
  join public.products p on p.slug=o.product_slug
  join public.payment_settings s on s.provider='stripe' and s.is_active and s.mode=h.stripe_mode
  where h.ticket=p_ticket and h.valid_until>now()
    and o.paid_at is null and o.status in ('pending','pending_payment')
    and o.checkout_flow='stripe-hosted' and p.checkout_flow='stripe-hosted' and p.in_stock
    and coalesce(p.meta->>'published','true')<>'false'
    and round(p.price*100)=h.amount_cents and o.product_price=p.price and lower(p.currency)=h.currency
    and ((h.stripe_mode='test' and btrim(s.secret_key) ~ '^(sk|rk)_test_' and btrim(s.publishable_key) like 'pk_test_%')
      or (h.stripe_mode='live' and btrim(s.secret_key) ~ '^(sk|rk)_live_' and btrim(s.publishable_key) like 'pk_live_%'));
  if not found then raise exception 'Invalid or expired hosted checkout ticket'; end if;
end;
$$;

revoke all on function takimia_make.prepare(text) from public, anon, authenticated;
grant execute on function takimia_make.prepare(text) to takimia_make_checkout;
notify pgrst,'reload schema';
commit;
