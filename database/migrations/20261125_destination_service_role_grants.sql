-- Run this on the NEW Takimia Supabase project after applying
-- full-current-schema-2026-11-25.sql. The consolidated schema currently grants
-- service_role access to newer tables but omits several baseline tables.
-- This grants only the trusted server-side service role; it does not broaden
-- anon or authenticated access or disable RLS.
GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL PRIVILEGES ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL PRIVILEGES ON SEQUENCES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO service_role;

-- Preserve the next order number after importing historical orders.
SELECT setval(
  'public.orders_order_number_seq',
  COALESCE((SELECT MAX(order_number) FROM public.orders), 9010),
  EXISTS (SELECT 1 FROM public.orders)
);
