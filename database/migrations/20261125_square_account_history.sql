begin;

create table if not exists public.square_account_links (
  id uuid primary key default gen_random_uuid(),
  merchant_id text not null,
  account_label text not null,
  mode text not null check (mode in ('sandbox','production')),
  application_id text not null,
  location_id text not null,
  webhook_url text not null,
  access_token_ciphertext text not null,
  access_token_iv text not null,
  access_token_tag text not null,
  access_token_masked text not null,
  webhook_signature_ciphertext text not null,
  webhook_signature_iv text not null,
  webhook_signature_tag text not null,
  key_fingerprint text not null,
  linked_by text,
  linked_at timestamptz not null default now(),
  last_linked_at timestamptz not null default now(),
  linked_count integer not null default 1,
  last_revealed_at timestamptz,
  last_revealed_by text
);
create unique index if not exists square_account_links_key_unique on public.square_account_links(mode,key_fingerprint);
create index if not exists square_account_links_merchant_idx on public.square_account_links(merchant_id,linked_at desc);
alter table public.square_account_links enable row level security;
revoke all on public.square_account_links from public,anon,authenticated;
grant all on public.square_account_links to service_role;

alter table public.square_credentials
  add column if not exists square_account_link_id uuid references public.square_account_links(id) on delete set null;
alter table public.orders
  add column if not exists square_account_link_id uuid references public.square_account_links(id) on delete set null;
create index if not exists orders_square_account_link_idx on public.orders(square_account_link_id,created_at desc) where square_account_link_id is not null;

create or replace function public.link_square_account_to_order(p_order_id uuid, p_mode text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare active_link_id uuid; order_link_id uuid; enabled boolean; active_mode text;
begin
  select s.enabled,s.mode into enabled,active_mode from public.square_checkout_settings s where s.id=true;
  if enabled is distinct from true or active_mode is distinct from p_mode then return false; end if;
  select c.square_account_link_id into active_link_id from public.square_credentials c where c.mode=p_mode;
  if active_link_id is null then return false; end if;
  select o.square_account_link_id into order_link_id from public.orders o
    where o.id=p_order_id and o.checkout_flow='square-checkout' and o.status in ('pending','pending_payment') and o.paid_at is null
    for update;
  if not found or (order_link_id is not null and order_link_id<>active_link_id) then return false; end if;
  update public.orders set square_account_link_id=active_link_id,square_mode=p_mode,updated_at=now()
    where id=p_order_id and square_account_link_id is null;
  return true;
end; $$;
revoke all on function public.link_square_account_to_order(uuid,text) from public,anon,authenticated;
grant execute on function public.link_square_account_to_order(uuid,text) to service_role;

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
  join public.square_credentials c on c.mode=h.mode and c.square_account_link_id=o.square_account_link_id
  where h.ticket=p_ticket and h.valid_until>now() and o.checkout_flow='square-checkout'
    and o.paid_at is null and o.status in ('pending','pending_payment')
    and p.checkout_flow='square-checkout' and p.in_stock and coalesce(p.meta->>'published','true')<>'false'
    and o.square_checkout_idempotency_key=h.idempotency_key
    and round(o.product_price*100)=h.amount_cents and lower(coalesce(p.currency,'USD'))=lower(h.currency);
  if not found then raise exception 'Invalid, expired, or account-mismatched Square checkout ticket'; end if;
end; $$;
revoke all on function takimia_make.prepare_square(text) from public,anon,authenticated;
grant execute on function takimia_make.prepare_square(text) to takimia_make_checkout;

notify pgrst,'reload schema';
commit;
