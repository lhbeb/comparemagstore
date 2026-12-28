begin;

alter table public.orders
  add column if not exists square_payment_notification_status text,
  add column if not exists square_payment_notification_updated_at timestamptz;

create or replace function public.claim_square_payment_notification(p_order_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  affected_rows integer := 0;
begin
  update public.orders
  set square_payment_notification_status = 'sending',
      square_payment_notification_updated_at = now(),
      updated_at = now()
  where id = p_order_id
    and checkout_flow = 'square-checkout'
    and status = 'paid'
    and square_payment_status = 'COMPLETED'
    and (
      square_payment_notification_status is null
      or square_payment_notification_status = 'failed'
      or (
        square_payment_notification_status = 'sending'
        and square_payment_notification_updated_at < now() - interval '10 minutes'
      )
    );

  get diagnostics affected_rows = row_count;
  return affected_rows > 0;
end;
$$;

revoke all on function public.claim_square_payment_notification(uuid) from public, anon, authenticated;
grant execute on function public.claim_square_payment_notification(uuid) to service_role;

commit;
