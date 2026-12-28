-- Restore the existing Shopify checkout flow after the Stripe constraint update.
-- Safe to run against databases that already have the current constraint.

DO $$
DECLARE
  constraint_name TEXT;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'products'
  ) THEN
    RAISE EXCEPTION 'Table public.products does not exist';
  END IF;

  FOR constraint_name IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.products'::regclass
      AND contype = 'c'
      AND (
        conname = 'products_checkout_flow_check'
        OR pg_get_constraintdef(oid) ILIKE '%checkout_flow%'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.products DROP CONSTRAINT %I', constraint_name);
  END LOOP;

  ALTER TABLE public.products
    ADD CONSTRAINT products_checkout_flow_check
    CHECK (checkout_flow IS NULL OR checkout_flow IN (
      'buymeacoffee', 'kofi', 'external', 'stripe', 'stripe-hosted', 'shopify',
      'paypal-invoice', 'paypal-unclaimed', 'paypal-direct', 'paypal-api',
      'lemon-squeezy'
    ));
END $$;
