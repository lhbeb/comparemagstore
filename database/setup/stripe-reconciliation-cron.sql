-- Run after deploying the reconciliation route and applying both Stripe migrations.
-- In Supabase Vault, first add `takimia_stripe_reconciliation_token` with the same
-- value as Takimia's production CRON_SECRET. No Stripe webhook secret is used.
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'takimia_stripe_reconciliation_token') THEN
    RAISE EXCEPTION 'Add takimia_stripe_reconciliation_token to Supabase Vault first';
  END IF;
END;
$$;

SELECT cron.schedule(
  'takimia-stripe-reconciliation',
  '* * * * *',
  $job$
    SELECT net.http_post(
      url := 'https://www.takimia.com/api/cron/reconcile-stripe-payments',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (
          SELECT decrypted_secret FROM vault.decrypted_secrets
          WHERE name = 'takimia_stripe_reconciliation_token' LIMIT 1
        )
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 55000
    );
  $job$
);
