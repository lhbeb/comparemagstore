BEGIN;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS stripe_payment_notification_status text,
  ADD COLUMN IF NOT EXISTS stripe_payment_notification_updated_at timestamptz;

CREATE OR REPLACE FUNCTION public.claim_stripe_payment_notification(p_order_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  affected_rows integer := 0;
BEGIN
  UPDATE public.orders
  SET stripe_payment_notification_status = 'sending',
      stripe_payment_notification_updated_at = now(),
      updated_at = now()
  WHERE id = p_order_id
    AND checkout_flow = 'stripe'
    AND status = 'paid'
    AND (
      stripe_payment_notification_status IS NULL
      OR stripe_payment_notification_status = 'failed'
      OR (
        stripe_payment_notification_status = 'sending'
        AND stripe_payment_notification_updated_at < now() - interval '10 minutes'
      )
    );

  GET DIAGNOSTICS affected_rows = ROW_COUNT;
  RETURN affected_rows > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_stripe_payment_notification(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_stripe_payment_notification(uuid) TO service_role;

COMMIT;
