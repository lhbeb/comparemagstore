-- Shared abuse controls for Stripe-facing routes and durable webhook delivery.
-- Run this migration in the Takimia Supabase project before relying on the
-- distributed limiter/event ledger in production.

create table if not exists public.api_rate_limits (
  key text primary key,
  window_started_at timestamptz not null,
  request_count integer not null default 0 check (request_count >= 0),
  updated_at timestamptz not null default now()
);

alter table public.api_rate_limits enable row level security;

create or replace function public.consume_api_rate_limit(
  p_key text,
  p_limit integer,
  p_window_seconds integer
)
returns table(allowed boolean, retry_after integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  current_row public.api_rate_limits%rowtype;
  now_at timestamptz := now();
  window_end timestamptz;
begin
  if p_key is null or length(p_key) = 0 or p_limit < 1 or p_window_seconds < 1 then
    return query select false, p_window_seconds;
    return;
  end if;

  insert into public.api_rate_limits(key, window_started_at, request_count, updated_at)
  values (p_key, now_at, 1, now_at)
  on conflict (key) do update set
    request_count = case
      when public.api_rate_limits.window_started_at + make_interval(secs => p_window_seconds) <= now_at then 1
      when public.api_rate_limits.request_count < p_limit then public.api_rate_limits.request_count + 1
      else public.api_rate_limits.request_count
    end,
    window_started_at = case
      when public.api_rate_limits.window_started_at + make_interval(secs => p_window_seconds) <= now_at then now_at
      else public.api_rate_limits.window_started_at
    end,
    updated_at = now_at
  returning * into current_row;

  window_end := current_row.window_started_at + make_interval(secs => p_window_seconds);
  return query select
    current_row.request_count <= p_limit,
    greatest(1, ceil(extract(epoch from (window_end - now_at)))::integer);
end;
$$;

revoke all on table public.api_rate_limits from anon, authenticated;
grant all on table public.api_rate_limits to service_role;
revoke all on function public.consume_api_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_api_rate_limit(text, integer, integer) to service_role;

create table if not exists public.stripe_webhook_events (
  event_id text primary key,
  event_type text not null,
  status text not null check (status in ('processing', 'processed', 'failed')),
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  last_error text
);

alter table public.stripe_webhook_events enable row level security;
revoke all on table public.stripe_webhook_events from anon, authenticated;
grant all on table public.stripe_webhook_events to service_role;

create or replace function public.claim_stripe_webhook_event(
  p_event_id text,
  p_event_type text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  claimed boolean := false;
begin
  insert into public.stripe_webhook_events(event_id, event_type, status)
  values (p_event_id, p_event_type, 'processing')
  on conflict (event_id) do update set
    status = 'processing',
    received_at = now(),
    last_error = null
  where public.stripe_webhook_events.status = 'failed'
     or public.stripe_webhook_events.status = 'processing'
        and public.stripe_webhook_events.received_at < now() - interval '10 minutes'
  returning true into claimed;
  return coalesce(claimed, false);
end;
$$;

create or replace function public.finish_stripe_webhook_event(
  p_event_id text,
  p_status text,
  p_error text default null
)
returns void
language sql
security definer
set search_path = public
as $$
  update public.stripe_webhook_events
  set status = p_status,
      processed_at = case when p_status = 'processed' then now() else processed_at end,
      last_error = p_error
  where event_id = p_event_id;
$$;

revoke all on function public.claim_stripe_webhook_event(text, text) from public, anon, authenticated;
grant execute on function public.claim_stripe_webhook_event(text, text) to service_role;
revoke all on function public.finish_stripe_webhook_event(text, text, text) from public, anon, authenticated;
grant execute on function public.finish_stripe_webhook_event(text, text, text) to service_role;
