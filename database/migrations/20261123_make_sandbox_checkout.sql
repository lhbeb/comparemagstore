-- Run in the Takimia project. A separate deployment step provisions the worker
-- login and its password. No browser or PostgREST role can retrieve credentials.
begin;

create schema if not exists takimia_make;
revoke all on schema takimia_make from public, anon, authenticated;
do $$ begin
  if not exists (select from pg_roles where rolname='takimia_make_checkout') then
    create role takimia_make_checkout nologin noinherit;
  end if;
end $$;

create table if not exists takimia_make.handoffs (
  order_id uuid primary key references public.orders(id) on delete cascade,
  ticket text not null unique,
  valid_until timestamptz not null,
  stripe_form text not null,
  payment_reference text not null,
  amount_cents bigint not null,
  currency text not null
);
revoke all on takimia_make.handoffs from public, anon, authenticated;
alter table takimia_make.handoffs enable row level security;

-- Only the storefront backend can issue a ticket, after validating the buyer's
-- saved delivery information. The form is immutable for a Stripe idempotency key.
create or replace function public.stage_takimia_make_checkout(
  p_order_id uuid, p_stripe_form text, p_amount_cents bigint, p_currency text
) returns text language plpgsql security definer set search_path = '' as $$
declare
  handoff takimia_make.handoffs;
  ref text := 'PAY-' || left(encode(sha256(convert_to('hosted-payment/' || p_order_id::text,'UTF8')),'hex'),24);
begin
  -- Sessions last up to 24 hours. Discard old tickets and their delivery
  -- snapshots once Stripe's retry window is over. Orders remain authoritative.
  delete from takimia_make.handoffs where valid_until < now()-interval '48 hours';
  if length(p_stripe_form) not between 1 and 16384 or p_stripe_form is null then
    raise exception 'Invalid checkout form';
  end if;
  perform 1 from public.orders o join public.products p on p.slug=o.product_slug
  where o.id=p_order_id and o.checkout_flow='stripe-hosted' and p.checkout_flow='stripe-hosted'
    and p.in_stock and coalesce(p.meta->>'published','true') <> 'false'
    and o.status in ('pending','pending_payment') and o.paid_at is null
    and o.product_price=p.price and round(p.price*100)=p_amount_cents and p_amount_cents>0
    and lower(coalesce(p.currency,'USD'))=p_currency and p_currency='usd'
    and o.customer_email<>'' and o.shipping_address<>'' and o.shipping_zip<>''
    and (o.stripe_checkout_session_id is null or exists (
      select 1 from takimia_make.handoffs h where h.order_id=o.id
      and o.stripe_checkout_session_id like 'cs\_test\_%' escape '\' and o.checkout_expires_at>now()
    )) for update of o;
  if not found then raise exception 'Order is not eligible for sandbox checkout'; end if;

  insert into takimia_make.handoffs as h
    (order_id,ticket,valid_until,stripe_form,payment_reference,amount_cents,currency)
  values (p_order_id,replace(gen_random_uuid()::text || gen_random_uuid()::text,'-',''),
          now()+interval '5 minutes',p_stripe_form,ref,p_amount_cents,p_currency)
  on conflict(order_id) do update
    set ticket=case when h.valid_until<=now() then excluded.ticket else h.ticket end,
        valid_until=case when h.valid_until<=now() then excluded.valid_until else h.valid_until end
    where h.stripe_form=excluded.stripe_form and h.amount_cents=excluded.amount_cents
      and h.currency=excluded.currency
  returning * into handoff;
  if not found then raise exception 'Checkout details changed; start a new order'; end if;
  return handoff.ticket;
end; $$;
revoke all on function public.stage_takimia_make_checkout(uuid,text,bigint,text) from public, anon, authenticated;
grant execute on function public.stage_takimia_make_checkout(uuid,text,bigint,text) to service_role;

-- This function is in a private schema and can only be called by the Make
-- database worker. Pin the approved sandbox's publishable key independently
-- of the secret, so rotating the secret takes effect on the next checkout.
create or replace function takimia_make.prepare(p_ticket text)
returns table(stripe_key text, stripe_form text, idempotency_key text)
language plpgsql security definer stable set search_path = '' as $$
begin
  return query select btrim(s.secret_key),h.stripe_form,'takimia-sandbox/' || h.order_id::text
  from takimia_make.handoffs h
  join public.orders o on o.id=h.order_id
  join public.products p on p.slug=o.product_slug
  join public.payment_settings s on s.provider='stripe' and s.is_active and s.mode='test'
  where h.ticket=p_ticket and h.valid_until>now()
    and o.paid_at is null and o.status in ('pending','pending_payment')
    and o.checkout_flow='stripe-hosted' and p.checkout_flow='stripe-hosted' and p.in_stock
    and coalesce(p.meta->>'published','true')<>'false'
    and round(p.price*100)=h.amount_cents and o.product_price=p.price and lower(p.currency)=h.currency
    and left(btrim(s.secret_key),8) in ('sk_test_','rk_test_')
    and encode(sha256(convert_to(btrim(s.publishable_key),'UTF8')),'hex')=
      'a5c0412cbc198bad678c3ec2ed0d18543c621e1d19729b6b3c3d91f18d1457c3';
  if not found then raise exception 'Invalid or expired sandbox checkout ticket'; end if;
end;
$$;

-- Bind the Stripe response before releasing the payment URL. A replay may
-- confirm the same session, but cannot replace it or reset a completed order.
create or replace function takimia_make.link_session(
  p_ticket text, p_session_id text, p_reference text, p_amount bigint,
  p_currency text, p_livemode boolean, p_expires_at bigint
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_livemode is distinct from false or p_session_id is null
     or p_session_id !~ '^cs_test_[A-Za-z0-9]+$' or p_expires_at is null
     or p_expires_at not between extract(epoch from now()) and extract(epoch from now()+interval '25 hours')
  then raise exception 'Invalid Stripe sandbox session'; end if;
  update public.orders o set stripe_checkout_session_id=p_session_id,
    checkout_expires_at=to_timestamp(p_expires_at),updated_at=now()
  from takimia_make.handoffs h where h.order_id=o.id and h.ticket=p_ticket
    and h.valid_until>now() and h.amount_cents=p_amount and h.currency=p_currency
    and round(o.product_price*100)=p_amount and h.payment_reference=p_reference
    and o.checkout_flow='stripe-hosted' and o.status in ('pending','pending_payment')
    and o.paid_at is null and (o.stripe_checkout_session_id is null or o.stripe_checkout_session_id=p_session_id);
  if not found then raise exception 'Stripe session does not match the pending checkout'; end if;
  return true;
end; $$;

create or replace function takimia_make.finish(p_ticket text,p_session text)
returns table(checkout_url text) language plpgsql security definer set search_path = '' as $$
declare
  s jsonb := p_session::jsonb;
begin
  if (s->>'object') is distinct from 'checkout.session' or (s->>'status') is distinct from 'open'
     or (s->>'mode') is distinct from 'payment' or coalesce(s->>'url','') !~ '^https://checkout[.]stripe[.]com/(c|g)/pay/'
  then raise exception 'Unexpected Stripe checkout response'; end if;
  perform takimia_make.link_session(p_ticket,s->>'id',s->>'client_reference_id',
    (s->>'amount_total')::bigint,s->>'currency',(s->>'livemode')::boolean,(s->>'expires_at')::bigint);
  return query select s->>'url';
end; $$;
revoke all on all functions in schema takimia_make from public, anon, authenticated;
grant usage on schema takimia_make to takimia_make_checkout;
grant execute on function takimia_make.prepare(text), takimia_make.finish(text,text) to takimia_make_checkout;
revoke execute on function takimia_make.link_session(text,text,text,bigint,text,boolean,bigint) from takimia_make_checkout;
notify pgrst,'reload schema';
commit;
