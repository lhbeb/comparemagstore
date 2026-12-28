-- Separate Square hosted checkout flow and dedicated Make handoff.
begin;

create table if not exists public.square_checkout_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  mode text not null default 'sandbox' check (mode in ('sandbox','production')),
  make_webhook_url text,
  updated_at timestamptz not null default now(),
  updated_by text
);
insert into public.square_checkout_settings (id) values (true) on conflict (id) do nothing;

create table if not exists public.square_credentials (
  mode text primary key check (mode in ('sandbox','production')),
  application_id text not null,
  access_token text not null,
  location_id text not null,
  webhook_signature_key text not null,
  webhook_url text not null,
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table public.square_checkout_settings enable row level security;
alter table public.square_credentials enable row level security;
revoke all on public.square_checkout_settings, public.square_credentials from public, anon, authenticated;
grant all on public.square_checkout_settings, public.square_credentials to service_role;

alter table public.products drop constraint if exists products_checkout_flow_check;
alter table public.products add constraint products_checkout_flow_check check (checkout_flow is null or checkout_flow in (
  'buymeacoffee','kofi','external','stripe','stripe-hosted','shopify','paypal-invoice','paypal-unclaimed',
  'paypal-direct','paypal-api','lemon-squeezy','square-checkout'
));

alter table public.orders
  add column if not exists square_mode text,
  add column if not exists square_checkout_idempotency_key text,
  add column if not exists square_payment_link_id text,
  add column if not exists square_payment_link_url text,
  add column if not exists square_order_id text,
  add column if not exists square_payment_id text,
  add column if not exists square_payment_status text,
  add column if not exists square_paid_at timestamptz,
  add column if not exists square_payment_notification_status text;
create unique index if not exists orders_square_payment_id_unique on public.orders(square_payment_id) where square_payment_id is not null;
create index if not exists orders_square_order_id_idx on public.orders(square_order_id) where square_order_id is not null;

create schema if not exists takimia_make;
revoke all on schema takimia_make from public, anon, authenticated;
create table if not exists takimia_make.square_handoffs (
  order_id uuid primary key references public.orders(id) on delete cascade,
  ticket text not null unique,
  valid_until timestamptz not null,
  mode text not null check (mode in ('sandbox','production')),
  request_body jsonb not null,
  idempotency_key text not null,
  amount_cents bigint not null,
  currency text not null,
  payment_reference text not null,
  return_token_hash text not null,
  created_at timestamptz not null default now()
);
revoke all on takimia_make.square_handoffs from public, anon, authenticated;
alter table takimia_make.square_handoffs enable row level security;

create or replace function public.stage_takimia_make_square_checkout(
  p_order_id uuid, p_mode text, p_request_body jsonb, p_amount_cents bigint,
  p_currency text, p_payment_reference text, p_return_token_hash text
) returns text language plpgsql security definer set search_path = '' as $$
declare h takimia_make.square_handoffs; enabled boolean; active_mode text; key text;
begin
  select s.enabled,s.mode into enabled,active_mode from public.square_checkout_settings s where s.id=true;
  if enabled is distinct from true or active_mode is distinct from p_mode then raise exception 'Square checkout is disabled or its environment changed'; end if;
  if p_mode not in ('sandbox','production') or p_currency <> 'USD' or p_amount_cents < 1
     or p_request_body->'order' is null or p_payment_reference is null
     or p_return_token_hash is null then raise exception 'Invalid Square checkout request'; end if;
  delete from takimia_make.square_handoffs where valid_until < now()-interval '48 hours';
  perform 1 from public.orders o join public.products p on p.slug=o.product_slug
  where o.id=p_order_id and o.checkout_flow='square-checkout' and p.checkout_flow='square-checkout'
    and p.in_stock and coalesce(p.meta->>'published','true')<>'false'
    and o.status in ('pending','pending_payment') and o.paid_at is null
    and round(o.product_price*100)=p_amount_cents and round(p.price*100) > 0
    and round(p.price*100) * (p_request_body#>>'{order,line_items,0,quantity}')::integer = p_amount_cents
    and lower(coalesce(p.currency,'USD'))=lower(p_currency)
    and o.customer_email<>'' and o.shipping_address<>'' and o.shipping_zip<>''
    and (coalesce(o.full_order_data->'product'->>'quantity','1')::integer between 1 and 99)
    for update of o;
  if not found then raise exception 'Order is not eligible for Square checkout'; end if;
  select coalesce(square_checkout_idempotency_key,'tk-sq-' || p_order_id::text) into key
    from public.orders where id=p_order_id;
  update public.orders set square_checkout_idempotency_key=key, square_mode=p_mode, updated_at=now()
    where id=p_order_id and square_checkout_idempotency_key is null;
  insert into takimia_make.square_handoffs as old
    (order_id,ticket,valid_until,mode,request_body,idempotency_key,amount_cents,currency,payment_reference,return_token_hash)
  values (p_order_id,replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''),now()+interval '5 minutes',
    p_mode,p_request_body,key,p_amount_cents,p_currency,p_payment_reference,p_return_token_hash)
  on conflict(order_id) do update set
    ticket=case when old.valid_until<=now() or old.mode<>excluded.mode then excluded.ticket else old.ticket end,
    valid_until=case when old.valid_until<=now() or old.mode<>excluded.mode then excluded.valid_until else old.valid_until end,
    mode=case when old.valid_until<=now() or old.mode<>excluded.mode then excluded.mode else old.mode end
  where old.request_body=excluded.request_body and old.idempotency_key=excluded.idempotency_key
  returning * into h;
  if not found then raise exception 'Square checkout details changed; start a new order'; end if;
  return h.ticket;
end; $$;
revoke all on function public.stage_takimia_make_square_checkout(uuid,text,jsonb,bigint,text,text,text) from public,anon,authenticated;
grant execute on function public.stage_takimia_make_square_checkout(uuid,text,jsonb,bigint,text,text,text) to service_role;

create or replace function takimia_make.prepare_square(p_ticket text)
returns table(square_access_token text, square_api_base_url text, square_request jsonb, idempotency_key text)
language plpgsql security definer stable set search_path = '' as $$
begin
  return query select c.access_token,
    case when h.mode='sandbox' then 'https://connect.squareupsandbox.com' else 'https://connect.squareup.com' end,
    h.request_body,h.idempotency_key
  from takimia_make.square_handoffs h join public.orders o on o.id=h.order_id
  join public.products p on p.slug=o.product_slug
  join public.square_checkout_settings s on s.id=true and s.enabled and s.mode=h.mode
  join public.square_credentials c on c.mode=h.mode
  where h.ticket=p_ticket and h.valid_until>now() and o.checkout_flow='square-checkout'
    and o.paid_at is null and o.status in ('pending','pending_payment')
    and p.checkout_flow='square-checkout' and p.in_stock and coalesce(p.meta->>'published','true')<>'false'
    and o.square_checkout_idempotency_key=h.idempotency_key
    and round(o.product_price*100)=h.amount_cents and lower(coalesce(p.currency,'USD'))=lower(h.currency);
  if not found then raise exception 'Invalid or expired Square checkout ticket'; end if;
end; $$;

create or replace function takimia_make.finish_square(p_ticket text,p_response jsonb)
returns table(checkout_url text, square_order_id text, payment_link_id text)
language plpgsql security definer set search_path = '' as $$
declare h takimia_make.square_handoffs; s jsonb; order_total bigint; order_currency text; url text; oid text; lid text;
begin
  select * into h from takimia_make.square_handoffs where ticket=p_ticket and valid_until>now();
  if not found then raise exception 'Invalid or expired Square checkout ticket'; end if;
  s:=p_response->'payment_link'; url:=s->>'url'; oid:=s->>'order_id'; lid:=s->>'id';
  if coalesce(p_response->'errors','[]'::jsonb)<>'[]'::jsonb or lid is null or oid is null or url is null
    or url !~ '^https://(sandbox[.]square[.]link|square[.]link|checkout[.]square[.]site)/' then
    raise exception 'Square did not return a valid hosted payment link'; end if;
  select (r->'total_money'->>'amount')::bigint, r->'total_money'->>'currency'
    into order_total,order_currency from jsonb_array_elements(coalesce(p_response->'related_resources'->'orders','[]'::jsonb)) r
    where r->>'id'=oid limit 1;
  if order_total is not null and (order_total<>h.amount_cents or lower(order_currency) is distinct from lower(h.currency)) then
    raise exception 'Square order total does not match the saved order'; end if;
  update public.orders o set square_payment_link_id=lid,square_payment_link_url=url,square_order_id=oid,
    square_mode=h.mode,status='pending_payment',updated_at=now()
  where o.id=h.order_id and o.checkout_flow='square-checkout' and o.paid_at is null
    and o.square_checkout_idempotency_key=h.idempotency_key and (o.square_order_id is null or o.square_order_id=oid);
  if not found then raise exception 'Square link does not match the saved order'; end if;
  return query select url,oid,lid;
end; $$;

revoke all on all functions in schema takimia_make from public,anon,authenticated;
grant usage on schema takimia_make to takimia_make_checkout;
grant execute on function takimia_make.prepare_square(text),takimia_make.finish_square(text,jsonb) to takimia_make_checkout;
notify pgrst,'reload schema';
commit;
