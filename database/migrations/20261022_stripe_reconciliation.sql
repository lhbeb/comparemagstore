BEGIN;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS stripe_last_checked_at timestamptz,
  ADD COLUMN IF NOT EXISTS stripe_next_check_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS stripe_reconciliation_error text;

CREATE INDEX IF NOT EXISTS orders_stripe_next_check_idx ON public.orders (stripe_next_check_at, id)
  WHERE checkout_flow IN ('stripe', 'stripe-hosted');

CREATE TABLE IF NOT EXISTS public.stripe_reconciliation_state (
  scope text PRIMARY KEY,
  cursor text,
  sweep_before bigint NOT NULL DEFAULT (floor(extract(epoch FROM now()))::bigint - 1),
  lease_token uuid,
  lease_until timestamptz,
  last_started_at timestamptz,
  last_success_at timestamptz,
  last_sweep_completed_at timestamptz,
  last_error text,
  stats jsonb NOT NULL DEFAULT '{}'::jsonb
);

ALTER TABLE public.stripe_reconciliation_state ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.stripe_reconciliation_state TO service_role;
REVOKE ALL ON public.stripe_reconciliation_state FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.claim_stripe_reconciliation_run(p_scope text, p_token uuid)
RETURNS SETOF public.stripe_reconciliation_state
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO public.stripe_reconciliation_state (scope, lease_token, lease_until, last_started_at)
  VALUES (p_scope, p_token, now() + interval '2 minutes', now())
  ON CONFLICT (scope) DO UPDATE
    SET lease_token = EXCLUDED.lease_token,
        lease_until = EXCLUDED.lease_until,
        last_started_at = EXCLUDED.last_started_at
    WHERE stripe_reconciliation_state.lease_until IS NULL OR stripe_reconciliation_state.lease_until < now()
  RETURNING *;
$$;

REVOKE ALL ON FUNCTION public.claim_stripe_reconciliation_run(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_stripe_reconciliation_run(text, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.claim_stripe_payment_notification(p_order_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE affected_rows integer;
BEGIN
  UPDATE public.orders
  SET stripe_payment_notification_status = 'sending',
      stripe_payment_notification_updated_at = now(),
      updated_at = now()
  WHERE id = p_order_id AND checkout_flow IN ('stripe', 'stripe-hosted') AND status = 'paid'
    AND (stripe_payment_notification_status IS NULL OR stripe_payment_notification_status = 'failed'
      OR (stripe_payment_notification_status = 'sending'
        AND stripe_payment_notification_updated_at < now() - interval '10 minutes'));
  GET DIAGNOSTICS affected_rows = ROW_COUNT;
  RETURN affected_rows > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_stripe_payment_notification(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_stripe_payment_notification(uuid) TO service_role;

COMMIT;
