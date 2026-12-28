-- Takimia / Supabase complete read-only migration inventory
-- Run in the CURRENT Supabase SQL Editor before migrating. All executable
-- statements are SELECT-only. Never select secret values from Vault or keys.

-- 1. Database identity/version
SELECT current_database() AS database_name,
       current_user AS database_user,
       current_setting('server_version') AS postgres_version,
       now() AS inspected_at;

-- 2. Installed extensions
SELECT extname, extversion FROM pg_extension ORDER BY extname;

-- 3. Schemas and owners (system schemas are intentionally excluded)
SELECT nspname AS schema_name, pg_get_userbyid(nspowner) AS owner
FROM pg_namespace
WHERE nspname NOT LIKE 'pg_%' AND nspname <> 'information_schema'
ORDER BY nspname;

-- 4. Relations, RLS state, estimated rows, and total on-disk size
SELECT n.nspname AS schema_name, c.relname AS object_name,
       CASE c.relkind WHEN 'r' THEN 'table' WHEN 'p' THEN 'partitioned table'
         WHEN 'v' THEN 'view' WHEN 'm' THEN 'materialized view'
         WHEN 'S' THEN 'sequence' WHEN 'f' THEN 'foreign table' END AS object_type,
       c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS rls_forced,
       c.reltuples::bigint AS estimated_rows,
       pg_size_pretty(pg_total_relation_size(c.oid)) AS total_size
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname IN ('public', 'takimia_make', 'auth', 'storage')
  AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
ORDER BY n.nspname, object_type, c.relname;

-- 5. Columns, defaults, nullability, identity, and generated status
SELECT table_schema, table_name, ordinal_position, column_name, data_type,
       udt_name, is_nullable, column_default, is_identity, identity_generation,
       is_generated, generation_expression
FROM information_schema.columns
WHERE table_schema IN ('public', 'takimia_make')
ORDER BY table_schema, table_name, ordinal_position;

-- 6. Primary/unique/foreign/check/exclusion constraints
SELECT n.nspname AS schema_name, c.relname AS table_name,
       con.conname AS constraint_name,
       CASE con.contype WHEN 'p' THEN 'PRIMARY KEY' WHEN 'u' THEN 'UNIQUE'
         WHEN 'f' THEN 'FOREIGN KEY' WHEN 'c' THEN 'CHECK'
         WHEN 'x' THEN 'EXCLUDE' END AS constraint_type,
       pg_get_constraintdef(con.oid, true) AS definition
FROM pg_constraint con JOIN pg_class c ON c.oid = con.conrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname IN ('public', 'takimia_make')
ORDER BY n.nspname, c.relname, constraint_type, con.conname;

-- 7. Index definitions
SELECT schemaname AS schema_name, tablename AS table_name,
       indexname AS index_name, indexdef AS definition
FROM pg_indexes WHERE schemaname IN ('public', 'takimia_make')
ORDER BY schemaname, tablename, indexname;

-- 8. Row-level security policies
SELECT schemaname AS schema_name, tablename AS table_name,
       policyname AS policy_name, permissive, roles, cmd, qual, with_check
FROM pg_policies WHERE schemaname IN ('public', 'takimia_make')
ORDER BY schemaname, tablename, policyname;

-- 9. Explicit table grants
SELECT table_schema, table_name, grantee, privilege_type, is_grantable
FROM information_schema.role_table_grants
WHERE table_schema IN ('public', 'takimia_make')
ORDER BY table_schema, table_name, grantee, privilege_type;

-- 10. Functions/procedures (includes security-definer status and source)
SELECT n.nspname AS schema_name, p.proname AS routine_name,
       pg_get_function_identity_arguments(p.oid) AS identity_arguments,
       pg_get_function_result(p.oid) AS result_type, l.lanname AS language,
       p.prosecdef AS security_definer, p.provolatile AS volatility,
       pg_get_functiondef(p.oid) AS definition
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
JOIN pg_language l ON l.oid = p.prolang
WHERE n.nspname IN ('public', 'takimia_make')
ORDER BY n.nspname, p.proname, identity_arguments;

-- 11. Non-internal triggers
SELECT n.nspname AS schema_name, c.relname AS table_name,
       t.tgname AS trigger_name, pg_get_triggerdef(t.oid, true) AS definition,
       t.tgenabled AS enabled_state
FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE NOT t.tgisinternal AND n.nspname IN ('public', 'takimia_make')
ORDER BY n.nspname, c.relname, t.tgname;

-- 12. Sequences and custom enum/domain types
SELECT sequence_schema AS schema_name, sequence_name, data_type, start_value,
       minimum_value, maximum_value, increment, cycle_option
FROM information_schema.sequences
WHERE sequence_schema IN ('public', 'takimia_make')
ORDER BY sequence_schema, sequence_name;

SELECT n.nspname AS schema_name, t.typname AS type_name,
       t.typtype AS type_kind, e.enumsortorder, e.enumlabel
FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
LEFT JOIN pg_enum e ON e.enumtypid = t.oid
WHERE n.nspname IN ('public', 'takimia_make') AND t.typtype IN ('e', 'd')
ORDER BY n.nspname, t.typname, e.enumsortorder;

-- 13. Exact row counts for every application table, including private Make handoffs
SELECT 'public.admin_audit_log' AS table_name, count(*) AS row_count FROM public.admin_audit_log
UNION ALL SELECT 'public.admin_permissions', count(*) FROM public.admin_permissions
UNION ALL SELECT 'public.admin_roles', count(*) FROM public.admin_roles
UNION ALL SELECT 'public.api_rate_limits', count(*) FROM public.api_rate_limits
UNION ALL SELECT 'public.brands', count(*) FROM public.brands
UNION ALL SELECT 'public.categories', count(*) FROM public.categories
UNION ALL SELECT 'public.checkout_email_leads', count(*) FROM public.checkout_email_leads
UNION ALL SELECT 'public.checkout_link_rotation_counters', count(*) FROM public.checkout_link_rotation_counters
UNION ALL SELECT 'public.error_logs', count(*) FROM public.error_logs
UNION ALL SELECT 'public.orders', count(*) FROM public.orders
UNION ALL SELECT 'public.payment_settings', count(*) FROM public.payment_settings
UNION ALL SELECT 'public.products', count(*) FROM public.products
UNION ALL SELECT 'public.sellers', count(*) FROM public.sellers
UNION ALL SELECT 'public.site_settings', count(*) FROM public.site_settings
UNION ALL SELECT 'public.square_account_links', count(*) FROM public.square_account_links
UNION ALL SELECT 'public.square_checkout_settings', count(*) FROM public.square_checkout_settings
UNION ALL SELECT 'public.square_credentials', count(*) FROM public.square_credentials
UNION ALL SELECT 'public.stripe_account_links', count(*) FROM public.stripe_account_links
UNION ALL SELECT 'public.stripe_reconciliation_state', count(*) FROM public.stripe_reconciliation_state
UNION ALL SELECT 'public.stripe_webhook_events', count(*) FROM public.stripe_webhook_events
UNION ALL SELECT 'takimia_make.handoffs', count(*) FROM takimia_make.handoffs
UNION ALL SELECT 'takimia_make.square_handoffs', count(*) FROM takimia_make.square_handoffs
ORDER BY table_name;

-- 14. Supabase Auth and Storage contents (counts/metadata only; no identities or object names)
SELECT count(*) AS auth_user_count FROM auth.users;

SELECT id, public, file_size_limit, allowed_mime_types,
       created_at, updated_at
FROM storage.buckets ORDER BY id;

SELECT bucket_id, count(*) AS object_count,
       sum(COALESCE((metadata ->> 'size')::bigint, 0)) AS total_bytes,
       min(created_at) AS oldest_object, max(created_at) AS newest_object
FROM storage.objects GROUP BY bucket_id ORDER BY bucket_id;

-- 15. Scheduled-job inventory. This returns no command text or secret values.
SELECT jobid, jobname, schedule, active FROM cron.job ORDER BY jobid;

-- Vault secret names only; never read vault.decrypted_secrets here.
SELECT name, created_at, updated_at FROM vault.secrets ORDER BY name;

-- 16. Realtime publications (publication contents are not copied by the schema snapshot)
SELECT pubname, schemaname, tablename
FROM pg_publication_tables
WHERE schemaname IN ('public', 'takimia_make')
ORDER BY pubname, schemaname, tablename;

-- 17. Data integrity checks for relationships not fully constrained in production
SELECT count(*) AS products_without_seller
FROM public.products WHERE seller_id IS NULL;

SELECT count(*) AS products_with_unknown_seller
FROM public.products p LEFT JOIN public.sellers s ON s.id = p.seller_id
WHERE p.seller_id IS NOT NULL AND s.id IS NULL;

SELECT count(*) AS order_products_without_current_product
FROM public.orders o LEFT JOIN public.products p ON p.slug = o.product_slug
WHERE p.slug IS NULL;
