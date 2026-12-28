-- Keep an encrypted, admin-revealed history of Stripe key links and attach
-- each Stripe checkout to the exact linked credential record that created it.
begin;

create table if not exists public.stripe_account_links (
  id uuid primary key default gen_random_uuid(),
  stripe_account_id text not null,
  account_label text not null,
  mode text not null check (mode in ('test','live')),
  publishable_key text not null,
  secret_key_ciphertext text not null,
  secret_key_iv text not null,
  secret_key_tag text not null,
  secret_key_masked text not null,
  key_fingerprint text not null,
  linked_by text,
  linked_at timestamptz not null default now(),
  last_linked_at timestamptz not null default now(),
  linked_count integer not null default 1,
  last_revealed_at timestamptz,
  last_revealed_by text
);

create unique index if not exists stripe_account_links_key_unique
  on public.stripe_account_links (mode, key_fingerprint);
create index if not exists stripe_account_links_account_idx
  on public.stripe_account_links (stripe_account_id, linked_at desc);

alter table public.payment_settings
  add column if not exists stripe_account_link_id uuid
    references public.stripe_account_links(id) on delete set null;
alter table public.orders
  add column if not exists stripe_account_link_id uuid
    references public.stripe_account_links(id) on delete set null;
alter table takimia_make.handoffs
  add column if not exists stripe_account_link_id uuid
    references public.stripe_account_links(id) on delete set null;

alter table public.stripe_account_links enable row level security;
revoke all on public.stripe_account_links from public, anon, authenticated;
grant all on public.stripe_account_links to service_role;

create or replace function public.stage_takimia_make_checkout(
  p_order_id uuid, p_stripe_form text, p_amount_cents bigint, p_currency text
) returns text language plpgsql security definer set search_path = '' as $$
declare
  handoff takimia_make.handoffs;
  active_mode text;
  active_account_link_id uuid;
  ref text := 'PAY-' || left(encode(sha256(convert_to('hosted-payment/' || p_order_id::text,'UTF8')),'hex'),24);
begin
  delete from takimia_make.handoffs where valid_until < now()-interval '48 hours';
  if p_stripe_form is null or length(p_stripe_form) not between 1 and 16384 then
    raise exception 'Invalid checkout form';
  end if;

  select s.mode,s.stripe_account_link_id into active_mode,active_account_link_id
  from public.payment_settings s
  where s.provider='stripe' and s.is_active
    and s.mode in ('test','live')
    and ((s.mode='test' and btrim(s.secret_key) ~ '^(sk|rk)_test_' and btrim(s.publishable_key) like 'pk_test_%')
      or (s.mode='live' and btrim(s.secret_key) ~ '^(sk|rk)_live_' and btrim(s.publishable_key) like 'pk_live_%'))
  order by s.updated_at desc limit 1;
  if active_mode is null then
    raise exception 'No valid active Stripe key is configured';
  end if;

  perform 1 from public.orders o
  where o.id=p_order_id and o.stripe_account_link_id is not null
    and o.stripe_account_link_id<>active_account_link_id and o.paid_at is null;
  if found then raise exception 'This pending order belongs to a different Stripe account; start a new order'; end if;

  perform 1 from public.orders o join public.products p on p.slug=o.product_slug
  where o.id=p_order_id and o.checkout_flow='stripe-hosted' and p.checkout_flow='stripe-hosted'
    and p.in_stock and coalesce(p.meta->>'published','true') <> 'false'
    and o.status in ('pending','pending_payment') and o.paid_at is null
    and o.product_price=p.price and round(p.price*100)=p_amount_cents and p_amount_cents>0
    and lower(coalesce(p.currency,'USD'))=p_currency and p_currency='usd'
    and o.customer_email<>'' and o.shipping_address<>'' and o.shipping_zip<>''
    and (o.stripe_checkout_session_id is null or exists (
      select 1 from takimia_make.handoffs h where h.order_id=o.id
        and h.stripe_mode=active_mode
        and (h.stripe_account_link_id is null or h.stripe_account_link_id=active_account_link_id)
        and o.stripe_checkout_session_id ~ ('^cs_' || active_mode || '_')
        and o.checkout_expires_at>now()
    )) for update of o;
  if not found then raise exception 'Order is not eligible for hosted checkout'; end if;

  insert into takimia_make.handoffs as h
    (order_id,ticket,valid_until,stripe_form,payment_reference,amount_cents,currency,stripe_mode,stripe_account_link_id)
  values (p_order_id,replace(gen_random_uuid()::text || gen_random_uuid()::text,'-',''),
          now()+interval '5 minutes',p_stripe_form,ref,p_amount_cents,p_currency,active_mode,active_account_link_id)
  on conflict(order_id) do update
    set ticket=case when h.valid_until<=now() or h.stripe_mode<>excluded.stripe_mode
        or h.stripe_account_link_id is null then excluded.ticket else h.ticket end,
        valid_until=case when h.valid_until<=now() or h.stripe_mode<>excluded.stripe_mode
        or h.stripe_account_link_id is null then excluded.valid_until else h.valid_until end,
        stripe_mode=case when h.valid_until<=now() or h.stripe_mode<>excluded.stripe_mode
        or h.stripe_account_link_id is null then excluded.stripe_mode else h.stripe_mode end,
        stripe_account_link_id=coalesce(h.stripe_account_link_id,excluded.stripe_account_link_id)
    where (h.stripe_account_link_id is null or h.stripe_account_link_id=excluded.stripe_account_link_id)
      and h.stripe_form=excluded.stripe_form and h.amount_cents=excluded.amount_cents
      and h.currency=excluded.currency
  returning * into handoff;
  if not found then raise exception 'Checkout details or Stripe account changed; start a new order'; end if;
  return handoff.ticket;
end; $$;
revoke all on function public.stage_takimia_make_checkout(uuid,text,bigint,text) from public, anon, authenticated;
grant execute on function public.stage_takimia_make_checkout(uuid,text,bigint,text) to service_role;

create or replace function takimia_make.prepare(p_ticket text)
returns table(stripe_key text, stripe_form text, idempotency_key text)
language plpgsql security definer stable set search_path = '' as $$
begin
  return query select btrim(s.secret_key),h.stripe_form,
    'takimia-hosted/' || h.stripe_mode || '/' || h.order_id::text || '/' ||
      encode(sha256(convert_to(h.stripe_form,'UTF8')),'hex')
  from takimia_make.handoffs h
  join public.orders o on o.id=h.order_id
  join public.products p on p.slug=o.product_slug
  join public.payment_settings s on s.provider='stripe' and s.is_active and s.mode=h.stripe_mode
    and (h.stripe_account_link_id is null or s.stripe_account_link_id=h.stripe_account_link_id)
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

create or replace function takimia_make.link_session(
  p_ticket text, p_session_id text, p_reference text, p_amount bigint,
  p_currency text, p_livemode boolean, p_expires_at bigint
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.orders o set stripe_checkout_session_id=p_session_id,
    stripe_account_link_id=coalesce(h.stripe_account_link_id,o.stripe_account_link_id),
    checkout_expires_at=to_timestamp(p_expires_at),updated_at=now()
  from takimia_make.handoffs h where h.order_id=o.id and h.ticket=p_ticket
    and h.valid_until>now()
    and h.amount_cents=p_amount and h.currency=p_currency
    and round(o.product_price*100)=p_amount and h.payment_reference=p_reference
    and p_session_id ~ ('^cs_' || h.stripe_mode || '_[A-Za-z0-9]+$')
    and p_livemode is not distinct from (h.stripe_mode='live')
    and p_expires_at between extract(epoch from now()) and extract(epoch from now()+interval '25 hours')
    and o.checkout_flow='stripe-hosted' and o.status in ('pending','pending_payment')
    and o.paid_at is null and (o.stripe_checkout_session_id is null or o.stripe_checkout_session_id=p_session_id)
    and (h.stripe_account_link_id is null or o.stripe_account_link_id is null or o.stripe_account_link_id=h.stripe_account_link_id);
  if not found then raise exception 'Stripe session does not match the pending order or account'; end if;
  return true;
end; $$;
revoke all on function takimia_make.link_session(text,text,text,bigint,text,boolean,bigint) from public, anon, authenticated;
grant execute on function takimia_make.link_session(text,text,text,bigint,text,boolean,bigint) to takimia_make_checkout;

commit;
