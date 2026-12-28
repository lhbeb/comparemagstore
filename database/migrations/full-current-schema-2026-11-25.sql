-- Takimia full current schema and forward migrations, consolidated 2026-11-25.

-- Built from complete-current-schema.sql (baseline through 2026-11-03) and the dated SQL files listed below.

-- This provisions schema/functions/RLS and the later Stripe, Make, and Square schema changes.

-- It does NOT copy product/order/customer data, API credentials, Supabase Auth users, Storage objects, or Vault/cron secrets. Migrate those separately.

-- Apply to a fresh Supabase project with standard Supabase roles and schemas available.

-- Historical data-only product checkout changes are intentionally not used as a substitute for importing current product rows.



-- ===== Baseline schema =====

-- Takimia — consolidated current database schema
--
-- This is the single migration for provisioning a new Supabase project from
-- the schema currently used by the application. It consolidates the local
-- migrations in database/migrations and database/setup without copying their
-- historical, conflicting ALTER statements.
--
-- It creates schema, indexes, functions, RLS, storage configuration, and the
-- Stripe reconciliation state used by the app. It does not copy product/order
-- data and it intentionally does not create admin accounts with placeholder
-- password hashes. Import data separately and create real admin credentials
-- through the admin provisioning flow.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- Reference/catalog tables
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.categories (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.brands (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sellers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE,
  bio TEXT,
  avatar_url TEXT,
  location TEXT,
  member_since TEXT,
  reviews JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS sellers_username_idx ON public.sellers (username);

-- ---------------------------------------------------------------------------
-- Products and checkout configuration
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.products (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  price NUMERIC(10, 2) NOT NULL,
  rating NUMERIC(3, 2) DEFAULT 0,
  review_count INTEGER DEFAULT 0,
  images TEXT[] NOT NULL,
  condition TEXT NOT NULL,
  category TEXT NOT NULL,
  brand TEXT NOT NULL,
  payee_email TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  checkout_link TEXT NOT NULL,
  checkout_flow TEXT NOT NULL DEFAULT 'buymeacoffee',
  reviews JSONB NOT NULL DEFAULT '[]'::jsonb,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  in_stock BOOLEAN NOT NULL DEFAULT true,
  is_featured BOOLEAN NOT NULL DEFAULT false,
  listed_by VARCHAR(50),
  collections TEXT[] NOT NULL DEFAULT '{}'::text[],
  seller_id UUID REFERENCES public.sellers(id) ON DELETE SET NULL,
  original_price NUMERIC(10, 2),
  published BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Keep this migration usable against an older Takimia database as well.
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS payee_email TEXT,
  ADD COLUMN IF NOT EXISTS currency TEXT DEFAULT 'USD',
  ADD COLUMN IF NOT EXISTS checkout_link TEXT,
  ADD COLUMN IF NOT EXISTS checkout_flow TEXT DEFAULT 'buymeacoffee',
  ADD COLUMN IF NOT EXISTS reviews JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS meta JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS in_stock BOOLEAN DEFAULT true,
  ADD COLUMN IF NOT EXISTS is_featured BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS listed_by VARCHAR(50),
  ADD COLUMN IF NOT EXISTS collections TEXT[] DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS seller_id UUID,
  ADD COLUMN IF NOT EXISTS original_price NUMERIC(10, 2),
  ADD COLUMN IF NOT EXISTS published BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();

DO $$
DECLARE
  constraint_name TEXT;
BEGIN
  FOR constraint_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = con.connamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'products'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%checkout_flow%'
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

CREATE INDEX IF NOT EXISTS idx_products_slug ON public.products (slug);
CREATE INDEX IF NOT EXISTS idx_products_category ON public.products (category);
CREATE INDEX IF NOT EXISTS idx_products_brand ON public.products (brand);
CREATE INDEX IF NOT EXISTS idx_products_created_at ON public.products (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_products_checkout_flow ON public.products (checkout_flow);
CREATE INDEX IF NOT EXISTS idx_products_collections ON public.products USING GIN (collections);
CREATE INDEX IF NOT EXISTS idx_products_published ON public.products (published);
CREATE INDEX IF NOT EXISTS idx_products_is_featured ON public.products (is_featured);
CREATE INDEX IF NOT EXISTS idx_products_in_stock ON public.products (in_stock);
CREATE INDEX IF NOT EXISTS idx_products_seller_id ON public.products (seller_id);

-- Add the seller foreign key when upgrading a database that pre-dates sellers.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'products_seller_id_fkey'
      AND conrelid = 'public.products'::regclass
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_seller_id_fkey
      FOREIGN KEY (seller_id) REFERENCES public.sellers(id) ON DELETE SET NULL;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Orders and payment lifecycle
-- ---------------------------------------------------------------------------

CREATE SEQUENCE IF NOT EXISTS public.orders_order_number_seq START WITH 9011;

CREATE TABLE IF NOT EXISTS public.orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_slug TEXT NOT NULL,
  product_title TEXT NOT NULL,
  product_price NUMERIC(10, 2) NOT NULL,
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  customer_phone TEXT,
  shipping_address TEXT NOT NULL,
  shipping_address_line_2 TEXT,
  shipping_city TEXT NOT NULL,
  shipping_state TEXT NOT NULL,
  shipping_zip TEXT NOT NULL,
  shipping_country TEXT,
  shipping_country_code TEXT,
  full_order_data JSONB NOT NULL,
  email_sent BOOLEAN NOT NULL DEFAULT false,
  email_error TEXT,
  email_retry_count INTEGER NOT NULL DEFAULT 0,
  next_retry_at TIMESTAMPTZ,
  checkout_flow TEXT,
  status TEXT NOT NULL DEFAULT 'pending_payment',
  payment_provider TEXT,
  stripe_checkout_session_id TEXT,
  stripe_payment_intent_id TEXT,
  stripe_payment_status TEXT,
  paid_at TIMESTAMPTZ,
  payment_last_error TEXT,
  checkout_expires_at TIMESTAMPTZ,
  is_converted BOOLEAN NOT NULL DEFAULT false,
  seller_payee_email TEXT,
  payout_status TEXT NOT NULL DEFAULT 'pending',
  payout_sent_at TIMESTAMPTZ,
  payout_batch_id TEXT,
  order_number INTEGER NOT NULL DEFAULT nextval('public.orders_order_number_seq'),
  stripe_last_checked_at TIMESTAMPTZ,
  stripe_next_check_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  stripe_reconciliation_error TEXT,
  stripe_payment_notification_status TEXT,
  stripe_payment_notification_updated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS shipping_address_line_2 TEXT,
  ADD COLUMN IF NOT EXISTS shipping_country TEXT,
  ADD COLUMN IF NOT EXISTS shipping_country_code TEXT,
  ADD COLUMN IF NOT EXISTS email_retry_count INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS next_retry_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS checkout_flow TEXT,
  ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'pending_payment',
  ADD COLUMN IF NOT EXISTS payment_provider TEXT,
  ADD COLUMN IF NOT EXISTS stripe_checkout_session_id TEXT,
  ADD COLUMN IF NOT EXISTS stripe_payment_intent_id TEXT,
  ADD COLUMN IF NOT EXISTS stripe_payment_status TEXT,
  ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS payment_last_error TEXT,
  ADD COLUMN IF NOT EXISTS checkout_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS is_converted BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS seller_payee_email TEXT,
  ADD COLUMN IF NOT EXISTS payout_status TEXT DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS payout_sent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS payout_batch_id TEXT,
  ADD COLUMN IF NOT EXISTS order_number INTEGER DEFAULT nextval('public.orders_order_number_seq'),
  ADD COLUMN IF NOT EXISTS stripe_last_checked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS stripe_next_check_at TIMESTAMPTZ DEFAULT now(),
  ADD COLUMN IF NOT EXISTS stripe_reconciliation_error TEXT,
  ADD COLUMN IF NOT EXISTS stripe_payment_notification_status TEXT,
  ADD COLUMN IF NOT EXISTS stripe_payment_notification_updated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'orders_stripe_checkout_session_id_key'
      AND conrelid = 'public.orders'::regclass
  ) THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_stripe_checkout_session_id_key UNIQUE (stripe_checkout_session_id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_orders_created_at ON public.orders (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_email_sent ON public.orders (email_sent);
CREATE INDEX IF NOT EXISTS idx_orders_customer_email ON public.orders (customer_email);
CREATE INDEX IF NOT EXISTS idx_orders_product_slug ON public.orders (product_slug);
CREATE INDEX IF NOT EXISTS idx_orders_next_retry_at ON public.orders (next_retry_at) WHERE next_retry_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_orders_is_converted ON public.orders (is_converted);
CREATE INDEX IF NOT EXISTS idx_orders_payout_status ON public.orders (payout_status);
CREATE INDEX IF NOT EXISTS idx_orders_checkout_flow_payout ON public.orders (checkout_flow, payout_status);
CREATE INDEX IF NOT EXISTS orders_stripe_next_check_idx
  ON public.orders (stripe_next_check_at, id)
  WHERE checkout_flow IN ('stripe', 'stripe-hosted');

-- ---------------------------------------------------------------------------
-- Checkout email capture and link rotation
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.checkout_email_leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_email TEXT NOT NULL,
  product_slug TEXT NOT NULL,
  product_title TEXT NOT NULL,
  product_price NUMERIC(10, 2) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  status TEXT NOT NULL DEFAULT 'captured'
    CHECK (status IN ('captured', 'checkout_started', 'completed')),
  order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  first_captured_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_captured_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (customer_email, product_slug)
);

CREATE INDEX IF NOT EXISTS idx_checkout_email_leads_status_time
  ON public.checkout_email_leads (status, last_captured_at DESC);

CREATE TABLE IF NOT EXISTS public.checkout_link_rotation_counters (
  product_slug TEXT PRIMARY KEY REFERENCES public.products(slug) ON DELETE CASCADE,
  next_index BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Admin RBAC, settings, and operational logs
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.admin_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('REGULAR_ADMIN', 'SUPER_ADMIN')),
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES public.admin_roles(id),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.admin_permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  permission_key TEXT NOT NULL UNIQUE,
  permission_name TEXT NOT NULL,
  description TEXT,
  required_role TEXT NOT NULL CHECK (required_role IN ('REGULAR_ADMIN', 'SUPER_ADMIN')),
  category TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.admin_audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id UUID REFERENCES public.admin_roles(id) ON DELETE SET NULL,
  admin_email TEXT NOT NULL,
  action TEXT NOT NULL,
  resource_type TEXT,
  resource_id TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address TEXT,
  user_agent TEXT,
  status TEXT CHECK (status IN ('SUCCESS', 'FAILED', 'DENIED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.payment_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider VARCHAR(50) NOT NULL DEFAULT 'stripe',
  publishable_key TEXT NOT NULL,
  secret_key TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  mode VARCHAR(20) NOT NULL DEFAULT 'live',
  payee_email TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by VARCHAR(255),
  UNIQUE (provider)
);

CREATE TABLE IF NOT EXISTS public.site_settings (
  key TEXT PRIMARY KEY,
  enabled BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT
);

CREATE TABLE IF NOT EXISTS public.error_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  type TEXT NOT NULL DEFAULT 'client',
  message TEXT NOT NULL,
  stack TEXT,
  url TEXT,
  route TEXT,
  context TEXT,
  user_agent TEXT,
  extra JSONB,
  resolved BOOLEAN NOT NULL DEFAULT false,
  resolved_at TIMESTAMPTZ,
  resolved_note TEXT
);

CREATE INDEX IF NOT EXISTS idx_admin_roles_email ON public.admin_roles (email);
CREATE INDEX IF NOT EXISTS idx_admin_roles_role ON public.admin_roles (role);
CREATE INDEX IF NOT EXISTS idx_admin_roles_is_active ON public.admin_roles (is_active);
CREATE INDEX IF NOT EXISTS idx_admin_permissions_required_role ON public.admin_permissions (required_role);
CREATE INDEX IF NOT EXISTS idx_admin_audit_log_admin_id ON public.admin_audit_log (admin_id);
CREATE INDEX IF NOT EXISTS idx_admin_audit_log_created_at ON public.admin_audit_log (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_log_action ON public.admin_audit_log (action);
CREATE INDEX IF NOT EXISTS error_logs_created_at_idx ON public.error_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS error_logs_resolved_idx ON public.error_logs (resolved);
CREATE INDEX IF NOT EXISTS error_logs_type_idx ON public.error_logs (type);

INSERT INTO public.site_settings (key, enabled)
VALUES ('clearance_banner_enabled', true)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.admin_permissions (permission_key, permission_name, description, required_role, category)
VALUES
  ('products.view', 'View Products', 'View product listings', 'REGULAR_ADMIN', 'products'),
  ('products.create', 'Create Products', 'Create new products', 'REGULAR_ADMIN', 'products'),
  ('products.edit', 'Edit Products', 'Edit existing products', 'REGULAR_ADMIN', 'products'),
  ('products.delete', 'Delete Products', 'Delete products', 'SUPER_ADMIN', 'products'),
  ('products.publish', 'Publish Products', 'Publish or unpublish products', 'REGULAR_ADMIN', 'products'),
  ('orders.view', 'View Orders', 'View order listings', 'REGULAR_ADMIN', 'orders'),
  ('orders.edit', 'Edit Orders', 'Edit order details', 'REGULAR_ADMIN', 'orders'),
  ('orders.cancel', 'Cancel Orders', 'Cancel orders', 'REGULAR_ADMIN', 'orders'),
  ('orders.refund', 'Refund Orders', 'Process refunds', 'SUPER_ADMIN', 'orders'),
  ('orders.delete', 'Delete Orders', 'Permanently delete orders', 'SUPER_ADMIN', 'orders'),
  ('users.view', 'View Users', 'View user listings', 'SUPER_ADMIN', 'users'),
  ('users.edit', 'Edit Users', 'Edit user details', 'SUPER_ADMIN', 'users'),
  ('users.delete', 'Delete Users', 'Delete user accounts', 'SUPER_ADMIN', 'users'),
  ('users.ban', 'Ban Users', 'Ban or unban users', 'SUPER_ADMIN', 'users'),
  ('admins.view', 'View Admins', 'View admin listings', 'SUPER_ADMIN', 'admins'),
  ('admins.create', 'Create Admins', 'Create admin accounts', 'SUPER_ADMIN', 'admins'),
  ('admins.edit', 'Edit Admins', 'Edit admin accounts', 'SUPER_ADMIN', 'admins'),
  ('admins.delete', 'Delete Admins', 'Delete admin accounts', 'SUPER_ADMIN', 'admins'),
  ('admins.change_role', 'Change Admin Roles', 'Promote or demote admins', 'SUPER_ADMIN', 'admins'),
  ('settings.view', 'View Settings', 'View system settings', 'SUPER_ADMIN', 'settings'),
  ('settings.edit', 'Edit Settings', 'Edit system settings', 'SUPER_ADMIN', 'settings'),
  ('settings.email', 'Email Settings', 'Configure email settings', 'SUPER_ADMIN', 'settings'),
  ('settings.payment', 'Payment Settings', 'Configure payment settings', 'SUPER_ADMIN', 'settings'),
  ('analytics.view', 'View Analytics', 'View analytics dashboard', 'REGULAR_ADMIN', 'analytics'),
  ('analytics.export', 'Export Analytics', 'Export analytics data', 'REGULAR_ADMIN', 'analytics'),
  ('reports.view', 'View Reports', 'View reports', 'REGULAR_ADMIN', 'reports'),
  ('reports.export', 'Export Reports', 'Export reports', 'SUPER_ADMIN', 'reports'),
  ('audit.view', 'View Audit Logs', 'View audit logs', 'SUPER_ADMIN', 'audit'),
  ('audit.export', 'Export Audit Logs', 'Export audit logs', 'SUPER_ADMIN', 'audit'),
  ('database.backup', 'Database Backup', 'Create database backups', 'SUPER_ADMIN', 'database'),
  ('database.restore', 'Database Restore', 'Restore database backups', 'SUPER_ADMIN', 'database'),
  ('database.export', 'Export Data', 'Export database data', 'SUPER_ADMIN', 'database')
ON CONFLICT (permission_key) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.stripe_reconciliation_state (
  scope TEXT PRIMARY KEY,
  cursor TEXT,
  sweep_before BIGINT NOT NULL DEFAULT (floor(extract(epoch FROM now()))::bigint - 1),
  lease_token UUID,
  lease_until TIMESTAMPTZ,
  last_started_at TIMESTAMPTZ,
  last_success_at TIMESTAMPTZ,
  last_sweep_completed_at TIMESTAMPTZ,
  last_error TEXT,
  stats JSONB NOT NULL DEFAULT '{}'::jsonb
);

-- ---------------------------------------------------------------------------
-- Stripe API abuse controls and durable webhook event ledger
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.api_rate_limits (
  key TEXT PRIMARY KEY,
  window_started_at TIMESTAMPTZ NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 0 CHECK (request_count >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.stripe_webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('processing', 'processed', 'failed')),
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ,
  last_error TEXT
);

-- ---------------------------------------------------------------------------
-- Functions and triggers
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- Preserve the helper names used by the earlier standalone schema files.
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_orders_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_admin_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_payment_settings_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DO $$
BEGIN
  DROP TRIGGER IF EXISTS products_set_updated_at ON public.products;
  CREATE TRIGGER products_set_updated_at BEFORE UPDATE ON public.products
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
  DROP TRIGGER IF EXISTS orders_set_updated_at ON public.orders;
  CREATE TRIGGER orders_set_updated_at BEFORE UPDATE ON public.orders
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
  DROP TRIGGER IF EXISTS sellers_set_updated_at ON public.sellers;
  CREATE TRIGGER sellers_set_updated_at BEFORE UPDATE ON public.sellers
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
  DROP TRIGGER IF EXISTS payment_settings_set_updated_at ON public.payment_settings;
  CREATE TRIGGER payment_settings_set_updated_at BEFORE UPDATE ON public.payment_settings
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
  DROP TRIGGER IF EXISTS admin_roles_set_updated_at ON public.admin_roles;
  CREATE TRIGGER admin_roles_set_updated_at BEFORE UPDATE ON public.admin_roles
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
  DROP TRIGGER IF EXISTS checkout_email_leads_set_updated_at ON public.checkout_email_leads;
  CREATE TRIGGER checkout_email_leads_set_updated_at BEFORE UPDATE ON public.checkout_email_leads
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
  DROP TRIGGER IF EXISTS site_settings_set_updated_at ON public.site_settings;
  CREATE TRIGGER site_settings_set_updated_at BEFORE UPDATE ON public.site_settings
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
END $$;

CREATE OR REPLACE FUNCTION public.sync_published_status()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.published IS DISTINCT FROM NEW.published THEN
    NEW.meta = COALESCE(NEW.meta, '{}'::jsonb) || jsonb_build_object('published', NEW.published);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sync_published_trigger ON public.products;
CREATE TRIGGER sync_published_trigger BEFORE UPDATE ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.sync_published_status();

CREATE OR REPLACE FUNCTION public.claim_checkout_link_rotation_index(p_product_slug TEXT)
RETURNS BIGINT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE claimed_index BIGINT;
BEGIN
  INSERT INTO public.checkout_link_rotation_counters (product_slug, next_index, updated_at)
  VALUES (p_product_slug, 1, now())
  ON CONFLICT (product_slug) DO UPDATE SET
    next_index = checkout_link_rotation_counters.next_index + 1,
    updated_at = now()
  RETURNING next_index - 1 INTO claimed_index;
  RETURN claimed_index;
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_stripe_payment_notification(p_order_id UUID)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE affected_rows INTEGER;
BEGIN
  UPDATE public.orders
  SET stripe_payment_notification_status = 'sending',
      stripe_payment_notification_updated_at = now(),
      updated_at = now()
  WHERE id = p_order_id
    AND checkout_flow IN ('stripe', 'stripe-hosted')
    AND status = 'paid'
    AND (stripe_payment_notification_status IS NULL
      OR stripe_payment_notification_status = 'failed'
      OR (stripe_payment_notification_status = 'sending'
          AND stripe_payment_notification_updated_at < now() - interval '10 minutes'));
  GET DIAGNOSTICS affected_rows = ROW_COUNT;
  RETURN affected_rows > 0;
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_stripe_reconciliation_run(p_scope TEXT, p_token UUID)
RETURNS SETOF public.stripe_reconciliation_state
LANGUAGE SQL SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.stripe_reconciliation_state (scope, lease_token, lease_until, last_started_at)
  VALUES (p_scope, p_token, now() + interval '2 minutes', now())
  ON CONFLICT (scope) DO UPDATE SET
    lease_token = EXCLUDED.lease_token,
    lease_until = EXCLUDED.lease_until,
    last_started_at = EXCLUDED.last_started_at
  WHERE stripe_reconciliation_state.lease_until IS NULL
     OR stripe_reconciliation_state.lease_until < now()
  RETURNING *;
$$;

CREATE OR REPLACE FUNCTION public.consume_api_rate_limit(
  p_key TEXT,
  p_limit INTEGER,
  p_window_seconds INTEGER
)
RETURNS TABLE(allowed BOOLEAN, retry_after INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  current_row public.api_rate_limits%ROWTYPE;
  now_at TIMESTAMPTZ := now();
  window_end TIMESTAMPTZ;
BEGIN
  IF p_key IS NULL OR length(p_key) = 0 OR p_limit < 1 OR p_window_seconds < 1 THEN
    RETURN QUERY SELECT false, p_window_seconds;
    RETURN;
  END IF;

  INSERT INTO public.api_rate_limits(key, window_started_at, request_count, updated_at)
  VALUES (p_key, now_at, 1, now_at)
  ON CONFLICT (key) DO UPDATE SET
    request_count = CASE
      WHEN public.api_rate_limits.window_started_at + make_interval(secs => p_window_seconds) <= now_at THEN 1
      WHEN public.api_rate_limits.request_count < p_limit THEN public.api_rate_limits.request_count + 1
      ELSE public.api_rate_limits.request_count
    END,
    window_started_at = CASE
      WHEN public.api_rate_limits.window_started_at + make_interval(secs => p_window_seconds) <= now_at THEN now_at
      ELSE public.api_rate_limits.window_started_at
    END,
    updated_at = now_at
  RETURNING * INTO current_row;

  window_end := current_row.window_started_at + make_interval(secs => p_window_seconds);
  RETURN QUERY SELECT
    current_row.request_count <= p_limit,
    greatest(1, ceil(extract(epoch FROM (window_end - now_at)))::INTEGER);
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_stripe_webhook_event(
  p_event_id TEXT,
  p_event_type TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE claimed BOOLEAN := false;
BEGIN
  INSERT INTO public.stripe_webhook_events(event_id, event_type, status)
  VALUES (p_event_id, p_event_type, 'processing')
  ON CONFLICT (event_id) DO UPDATE SET
    status = 'processing',
    received_at = now(),
    last_error = NULL
  WHERE public.stripe_webhook_events.status = 'failed'
     OR (public.stripe_webhook_events.status = 'processing'
         AND public.stripe_webhook_events.received_at < now() - interval '10 minutes')
  RETURNING true INTO claimed;
  RETURN coalesce(claimed, false);
END;
$$;

CREATE OR REPLACE FUNCTION public.finish_stripe_webhook_event(
  p_event_id TEXT,
  p_status TEXT,
  p_error TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE SQL SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.stripe_webhook_events
  SET status = p_status,
      processed_at = CASE WHEN p_status = 'processed' THEN now() ELSE processed_at END,
      last_error = p_error
  WHERE event_id = p_event_id;
$$;

CREATE OR REPLACE FUNCTION public.log_admin_action(
  p_admin_email TEXT,
  p_action TEXT,
  p_resource_type TEXT DEFAULT NULL,
  p_resource_id TEXT DEFAULT NULL,
  p_details JSONB DEFAULT '{}'::jsonb,
  p_ip_address TEXT DEFAULT NULL,
  p_user_agent TEXT DEFAULT NULL,
  p_status TEXT DEFAULT 'SUCCESS'
)
RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v_admin_id UUID; v_log_id UUID;
BEGIN
  SELECT id INTO v_admin_id FROM public.admin_roles WHERE email = p_admin_email;
  INSERT INTO public.admin_audit_log
    (admin_id, admin_email, action, resource_type, resource_id, details, ip_address, user_agent, status)
  VALUES
    (v_admin_id, p_admin_email, p_action, p_resource_type, p_resource_id,
     p_details, p_ip_address, p_user_agent, p_status)
  RETURNING id INTO v_log_id;
  RETURN v_log_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.check_admin_permission(p_admin_email TEXT, p_permission_key TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql AS $$
DECLARE v_admin_role TEXT; v_required_role TEXT;
BEGIN
  SELECT role INTO v_admin_role FROM public.admin_roles
  WHERE email = p_admin_email AND is_active = true;
  IF v_admin_role IS NULL THEN RETURN false; END IF;
  SELECT required_role INTO v_required_role FROM public.admin_permissions
  WHERE permission_key = p_permission_key;
  IF v_required_role IS NULL THEN RETURN false; END IF;
  RETURN v_admin_role = 'SUPER_ADMIN'
      OR (v_admin_role = 'REGULAR_ADMIN' AND v_required_role = 'REGULAR_ADMIN');
END;
$$;

-- ---------------------------------------------------------------------------
-- RLS policies
-- ---------------------------------------------------------------------------

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public read access for products" ON public.products;
DROP POLICY IF EXISTS "Allow public read access" ON public.products;
DROP POLICY IF EXISTS "Enable all access for service_role" ON public.products;
CREATE POLICY "Public read access for products" ON public.products
  FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Enable all access for service_role" ON public.products
  FOR ALL TO service_role USING (true) WITH CHECK (true);

ALTER TABLE public.sellers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public read on sellers" ON public.sellers;
DROP POLICY IF EXISTS "Allow service role all on sellers" ON public.sellers;
CREATE POLICY "Allow public read on sellers" ON public.sellers
  FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Allow service role all on sellers" ON public.sellers
  FOR ALL TO service_role USING (true) WITH CHECK (true);

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public insert access for orders" ON public.orders;
DROP POLICY IF EXISTS "Admin read access for orders" ON public.orders;
DROP POLICY IF EXISTS "Allow all updates for service role" ON public.orders;
DROP POLICY IF EXISTS "Allow all deletes for service role" ON public.orders;
CREATE POLICY "Public insert access for orders" ON public.orders
  FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "Allow all updates for service role" ON public.orders
  FOR UPDATE TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Allow all deletes for service role" ON public.orders
  FOR DELETE TO service_role USING (true);
CREATE POLICY "Allow service role read on orders" ON public.orders
  FOR SELECT TO service_role USING (true);

ALTER TABLE public.checkout_email_leads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.checkout_email_leads FROM anon, authenticated;

ALTER TABLE public.payment_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Service role full access on payment_settings" ON public.payment_settings;
DROP POLICY IF EXISTS "Deny all public access on payment_settings" ON public.payment_settings;
DROP POLICY IF EXISTS "Deny all authenticated access on payment_settings" ON public.payment_settings;
CREATE POLICY "Service role full access on payment_settings" ON public.payment_settings
  FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "Deny all public access on payment_settings" ON public.payment_settings
  FOR ALL TO anon USING (false) WITH CHECK (false);
CREATE POLICY "Deny all authenticated access on payment_settings" ON public.payment_settings
  FOR ALL TO authenticated USING (false) WITH CHECK (false);

ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Service role full access on site_settings" ON public.site_settings;
CREATE POLICY "Service role full access on site_settings" ON public.site_settings
  FOR ALL TO service_role USING (true) WITH CHECK (true);

ALTER TABLE public.error_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Anyone can insert error logs" ON public.error_logs;
CREATE POLICY "Anyone can insert error logs" ON public.error_logs
  FOR INSERT TO anon, authenticated WITH CHECK (true);

ALTER TABLE public.stripe_reconciliation_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.stripe_reconciliation_state FROM anon, authenticated;
GRANT ALL ON public.stripe_reconciliation_state TO service_role;

ALTER TABLE public.api_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.api_rate_limits FROM anon, authenticated;
GRANT ALL ON public.api_rate_limits TO service_role;

ALTER TABLE public.stripe_webhook_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.stripe_webhook_events FROM anon, authenticated;
GRANT ALL ON public.stripe_webhook_events TO service_role;

ALTER TABLE public.admin_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_log ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON public.admin_roles TO authenticated;
GRANT SELECT ON public.admin_permissions TO authenticated;
GRANT SELECT, INSERT ON public.admin_audit_log TO authenticated;

-- Sensitive RPCs are backend-only.
REVOKE ALL ON FUNCTION public.claim_checkout_link_rotation_index(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_checkout_link_rotation_index(TEXT) TO service_role;
REVOKE ALL ON FUNCTION public.claim_stripe_payment_notification(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_stripe_payment_notification(UUID) TO service_role;
REVOKE ALL ON FUNCTION public.claim_stripe_reconciliation_run(TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_stripe_reconciliation_run(TEXT, UUID) TO service_role;
REVOKE ALL ON FUNCTION public.consume_api_rate_limit(TEXT, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_api_rate_limit(TEXT, INTEGER, INTEGER) TO service_role;
REVOKE ALL ON FUNCTION public.claim_stripe_webhook_event(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_stripe_webhook_event(TEXT, TEXT) TO service_role;
REVOKE ALL ON FUNCTION public.finish_stripe_webhook_event(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_stripe_webhook_event(TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.log_admin_action(TEXT, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT, TEXT) TO service_role, authenticated;
GRANT EXECUTE ON FUNCTION public.check_admin_permission(TEXT, TEXT) TO service_role, authenticated;

-- ---------------------------------------------------------------------------
-- Supabase Storage
-- ---------------------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'product-images', 'product-images', true, 52428800,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/jpg', 'image/gif', 'image/avif', 'video/mp4']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Public read access for product images" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated uploads for product images" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated updates for product images" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated deletes for product images" ON storage.objects;
DROP POLICY IF EXISTS "Service role uploads for product images" ON storage.objects;
DROP POLICY IF EXISTS "Service role updates for product images" ON storage.objects;
CREATE POLICY "Public read access for product images" ON storage.objects
  FOR SELECT USING (bucket_id = 'product-images');
CREATE POLICY "Authenticated uploads for product images" ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (bucket_id = 'product-images');
CREATE POLICY "Authenticated updates for product images" ON storage.objects
  FOR UPDATE TO authenticated USING (bucket_id = 'product-images')
  WITH CHECK (bucket_id = 'product-images');
CREATE POLICY "Authenticated deletes for product images" ON storage.objects
  FOR DELETE TO authenticated USING (bucket_id = 'product-images');
CREATE POLICY "Service role uploads for product images" ON storage.objects
  FOR INSERT TO service_role WITH CHECK (bucket_id = 'product-images');
CREATE POLICY "Service role updates for product images" ON storage.objects
  FOR UPDATE TO service_role USING (bucket_id = 'product-images')
  WITH CHECK (bucket_id = 'product-images');

-- Safe defaults for rows created before this consolidated schema.
UPDATE public.products SET checkout_flow = 'buymeacoffee' WHERE checkout_flow IS NULL;
UPDATE public.products SET in_stock = true WHERE in_stock IS NULL;
UPDATE public.products SET meta = '{}'::jsonb WHERE meta IS NULL;
UPDATE public.products SET reviews = '[]'::jsonb WHERE reviews IS NULL;
UPDATE public.products SET collections = '{}'::text[] WHERE collections IS NULL;
UPDATE public.orders SET stripe_next_check_at = now() WHERE stripe_next_check_at IS NULL;
UPDATE public.payment_settings
SET payee_email = publishable_key
WHERE provider = 'paypal-unclaimed'
  AND (payee_email IS NULL OR payee_email = '')
  AND publishable_key IS NOT NULL
  AND publishable_key <> '';

COMMENT ON COLUMN public.products.collections IS 'Array of collection tags used by catalog sections.';
COMMENT ON COLUMN public.products.listed_by IS 'Identifier of the operator or seller who listed the product.';
COMMENT ON TABLE public.stripe_reconciliation_state IS 'Lease and cursor state for the Stripe reconciliation worker.';

COMMIT;

-- Optional production setup, deliberately separate from this transaction:
-- See database/setup/stripe-reconciliation-cron.sql after adding the
-- takimia_stripe_reconciliation_token secret to Supabase Vault.



-- ===== Source migration: 20261107_revoke_amine_admin.sql =====

-- Revoke the removed delegated admin account at the database layer as well.
UPDATE public.admin_roles
SET is_active = false,
    updated_at = now()
WHERE lower(email) = 'amine@takimia.com';



-- ===== Source migration: 20261123_make_sandbox_checkout.sql =====

-- Run in the Takimia project. A separate deployment step provisions the worker
-- login and its password. No browser or PostgREST role can retrieve credentials.
begin;

create schema if not exists takimia_make;
revoke all on schema takimia_make from public, anon, authenticated;
do $$ begin
  if not exists (select from pg_roles where rolname='takimia_make_checkout') then
    create role takimia_make_checkout nologin noinherit;
  end if;
end $$;

create table if not exists takimia_make.handoffs (
  order_id uuid primary key references public.orders(id) on delete cascade,
  ticket text not null unique,
  valid_until timestamptz not null,
  stripe_form text not null,
  payment_reference text not null,
  amount_cents bigint not null,
  currency text not null
);
revoke all on takimia_make.handoffs from public, anon, authenticated;
alter table takimia_make.handoffs enable row level security;

-- Only the storefront backend can issue a ticket, after validating the buyer's
-- saved delivery information. The form is immutable for a Stripe idempotency key.
create or replace function public.stage_takimia_make_checkout(
  p_order_id uuid, p_stripe_form text, p_amount_cents bigint, p_currency text
) returns text language plpgsql security definer set search_path = '' as $$
declare
  handoff takimia_make.handoffs;
  ref text := 'PAY-' || left(encode(sha256(convert_to('hosted-payment/' || p_order_id::text,'UTF8')),'hex'),24);
begin
  -- Sessions last up to 24 hours. Discard old tickets and their delivery
  -- snapshots once Stripe's retry window is over. Orders remain authoritative.
  delete from takimia_make.handoffs where valid_until < now()-interval '48 hours';
  if length(p_stripe_form) not between 1 and 16384 or p_stripe_form is null then
    raise exception 'Invalid checkout form';
  end if;
  perform 1 from public.orders o join public.products p on p.slug=o.product_slug
  where o.id=p_order_id and o.checkout_flow='stripe-hosted' and p.checkout_flow='stripe-hosted'
    and p.in_stock and coalesce(p.meta->>'published','true') <> 'false'
    and o.status in ('pending','pending_payment') and o.paid_at is null
    and o.product_price=p.price and round(p.price*100)=p_amount_cents and p_amount_cents>0
    and lower(coalesce(p.currency,'USD'))=p_currency and p_currency='usd'
    and o.customer_email<>'' and o.shipping_address<>'' and o.shipping_zip<>''
    and (o.stripe_checkout_session_id is null or exists (
      select 1 from takimia_make.handoffs h where h.order_id=o.id
      and o.stripe_checkout_session_id like 'cs\_test\_%' escape '\' and o.checkout_expires_at>now()
    )) for update of o;
  if not found then raise exception 'Order is not eligible for sandbox checkout'; end if;

  insert into takimia_make.handoffs as h
    (order_id,ticket,valid_until,stripe_form,payment_reference,amount_cents,currency)
  values (p_order_id,replace(gen_random_uuid()::text || gen_random_uuid()::text,'-',''),
          now()+interval '5 minutes',p_stripe_form,ref,p_amount_cents,p_currency)
  on conflict(order_id) do update
    set ticket=case when h.valid_until<=now() then excluded.ticket else h.ticket end,
        valid_until=case when h.valid_until<=now() then excluded.valid_until else h.valid_until end
    where h.stripe_form=excluded.stripe_form and h.amount_cents=excluded.amount_cents
      and h.currency=excluded.currency
  returning * into handoff;
  if not found then raise exception 'Checkout details changed; start a new order'; end if;
  return handoff.ticket;
end; $$;
revoke all on function public.stage_takimia_make_checkout(uuid,text,bigint,text) from public, anon, authenticated;
grant execute on function public.stage_takimia_make_checkout(uuid,text,bigint,text) to service_role;

-- This function is in a private schema and can only be called by the Make
-- database worker. Pin the approved sandbox's publishable key independently
-- of the secret, so rotating the secret takes effect on the next checkout.
create or replace function takimia_make.prepare(p_ticket text)
returns table(stripe_key text, stripe_form text, idempotency_key text)
language plpgsql security definer stable set search_path = '' as $$
begin
  return query select btrim(s.secret_key),h.stripe_form,'takimia-sandbox/' || h.order_id::text
  from takimia_make.handoffs h
  join public.orders o on o.id=h.order_id
  join public.products p on p.slug=o.product_slug
  join public.payment_settings s on s.provider='stripe' and s.is_active and s.mode='test'
  where h.ticket=p_ticket and h.valid_until>now()
    and o.paid_at is null and o.status in ('pending','pending_payment')
    and o.checkout_flow='stripe-hosted' and p.checkout_flow='stripe-hosted' and p.in_stock
    and coalesce(p.meta->>'published','true')<>'false'
    and round(p.price*100)=h.amount_cents and o.product_price=p.price and lower(p.currency)=h.currency
    and left(btrim(s.secret_key),8) in ('sk_test_','rk_test_')
    and encode(sha256(convert_to(btrim(s.publishable_key),'UTF8')),'hex')=
      'a5c0412cbc198bad678c3ec2ed0d18543c621e1d19729b6b3c3d91f18d1457c3';
  if not found then raise exception 'Invalid or expired sandbox checkout ticket'; end if;
end;
$$;

-- Bind the Stripe response before releasing the payment URL. A replay may
-- confirm the same session, but cannot replace it or reset a completed order.
create or replace function takimia_make.link_session(
  p_ticket text, p_session_id text, p_reference text, p_amount bigint,
  p_currency text, p_livemode boolean, p_expires_at bigint
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_livemode is distinct from false or p_session_id is null
     or p_session_id !~ '^cs_test_[A-Za-z0-9]+$' or p_expires_at is null
     or p_expires_at not between extract(epoch from now()) and extract(epoch from now()+interval '25 hours')
  then raise exception 'Invalid Stripe sandbox session'; end if;
  update public.orders o set stripe_checkout_session_id=p_session_id,
    checkout_expires_at=to_timestamp(p_expires_at),updated_at=now()
  from takimia_make.handoffs h where h.order_id=o.id and h.ticket=p_ticket
    and h.valid_until>now() and h.amount_cents=p_amount and h.currency=p_currency
    and round(o.product_price*100)=p_amount and h.payment_reference=p_reference
    and o.checkout_flow='stripe-hosted' and o.status in ('pending','pending_payment')
    and o.paid_at is null and (o.stripe_checkout_session_id is null or o.stripe_checkout_session_id=p_session_id);
  if not found then raise exception 'Stripe session does not match the pending checkout'; end if;
  return true;
end; $$;

create or replace function takimia_make.finish(p_ticket text,p_session text)
returns table(checkout_url text) language plpgsql security definer set search_path = '' as $$
declare
  s jsonb := p_session::jsonb;
begin
  if (s->>'object') is distinct from 'checkout.session' or (s->>'status') is distinct from 'open'
     or (s->>'mode') is distinct from 'payment' or coalesce(s->>'url','') !~ '^https://checkout[.]stripe[.]com/(c|g)/pay/'
  then raise exception 'Unexpected Stripe checkout response'; end if;
  perform takimia_make.link_session(p_ticket,s->>'id',s->>'client_reference_id',
    (s->>'amount_total')::bigint,s->>'currency',(s->>'livemode')::boolean,(s->>'expires_at')::bigint);
  return query select s->>'url';
end; $$;
revoke all on all functions in schema takimia_make from public, anon, authenticated;
grant usage on schema takimia_make to takimia_make_checkout;
grant execute on function takimia_make.prepare(text), takimia_make.finish(text,text) to takimia_make_checkout;
revoke execute on function takimia_make.link_session(text,text,text,bigint,text,boolean,bigint) from takimia_make_checkout;
notify pgrst,'reload schema';
commit;



-- ===== Source migration: 20261124_make_checkout_idempotency.sql =====

-- A Stripe idempotency key must identify the exact request. The handoff form
-- is immutable for each ticket, so its digest makes retries stable while a
-- changed form gets a distinct key.
begin;

create or replace function takimia_make.prepare(p_ticket text)
returns table(stripe_key text, stripe_form text, idempotency_key text)
language plpgsql security definer stable set search_path = '' as $$
begin
  return query select btrim(s.secret_key), h.stripe_form,
    'takimia-hosted/' || h.stripe_mode || '/' || h.order_id::text || '/' ||
      encode(sha256(convert_to(h.stripe_form,'UTF8')),'hex')
  from takimia_make.handoffs h
  join public.orders o on o.id=h.order_id
  join public.products p on p.slug=o.product_slug
  join public.payment_settings s on s.provider='stripe' and s.is_active and s.mode=h.stripe_mode
  where h.ticket=p_ticket and h.valid_until>now()
    and o.paid_at is null and o.status in ('pending','pending_payment')
    and o.checkout_flow='stripe-hosted' and p.checkout_flow='stripe-hosted' and p.in_stock
    and coalesce(p.meta->>'published','true')<>'false'
    and round(p.price*100)=h.amount_cents and o.product_price=p.price and lower(p.currency)=h.currency
    and ((h.stripe_mode='test' and btrim(s.secret_key) ~ '^(sk|rk)_test_' and btrim(s.publishable_key) like 'pk_test_%')
      or (h.stripe_mode='live' and btrim(s.secret_key) ~ '^(sk|rk)_live_' and btrim(s.publishable_key) like 'pk_live_%'));
  if not found then raise exception 'Invalid or expired hosted checkout ticket'; end if;
end;
$$;

revoke all on function takimia_make.prepare(text) from public, anon, authenticated;
grant execute on function takimia_make.prepare(text) to takimia_make_checkout;
notify pgrst,'reload schema';
commit;



-- ===== Source migration: 20261124_make_test_and_live_checkout.sql =====

-- Extend the existing Make hosted-checkout worker to support whichever Stripe
-- mode is active in payment_settings. The browser never receives the secret.
begin;

alter table takimia_make.handoffs
  add column if not exists stripe_mode text not null default 'test';
alter table takimia_make.handoffs
  drop constraint if exists handoffs_stripe_mode_check;
alter table takimia_make.handoffs
  add constraint handoffs_stripe_mode_check check (stripe_mode in ('test','live'));

create or replace function public.stage_takimia_make_checkout(
  p_order_id uuid, p_stripe_form text, p_amount_cents bigint, p_currency text
) returns text language plpgsql security definer set search_path = '' as $$
declare
  handoff takimia_make.handoffs;
  active_mode text;
  ref text := 'PAY-' || left(encode(sha256(convert_to('hosted-payment/' || p_order_id::text,'UTF8')),'hex'),24);
begin
  delete from takimia_make.handoffs where valid_until < now()-interval '48 hours';
  if p_stripe_form is null or length(p_stripe_form) not between 1 and 16384 then
    raise exception 'Invalid checkout form';
  end if;

  select s.mode into active_mode
  from public.payment_settings s
  where s.provider='stripe' and s.is_active
    and s.mode in ('test','live')
    and ((s.mode='test' and btrim(s.secret_key) ~ '^(sk|rk)_test_' and btrim(s.publishable_key) like 'pk_test_%')
      or (s.mode='live' and btrim(s.secret_key) ~ '^(sk|rk)_live_' and btrim(s.publishable_key) like 'pk_live_%'))
  order by s.updated_at desc limit 1;
  if active_mode is null then raise exception 'No valid active Stripe key pair'; end if;

  perform 1 from public.orders o join public.products p on p.slug=o.product_slug
  where o.id=p_order_id and o.checkout_flow='stripe-hosted' and p.checkout_flow='stripe-hosted'
    and p.in_stock and coalesce(p.meta->>'published','true') <> 'false'
    and o.status in ('pending','pending_payment') and o.paid_at is null
    and o.product_price=p.price and round(p.price*100)=p_amount_cents and p_amount_cents>0
    and lower(coalesce(p.currency,'USD'))=p_currency and p_currency='usd'
    and o.customer_email<>'' and o.shipping_address<>'' and o.shipping_zip<>''
    and (o.stripe_checkout_session_id is null or exists (
      select 1 from takimia_make.handoffs h where h.order_id=o.id
        and h.stripe_mode=active_mode and o.stripe_checkout_session_id ~ ('^cs_' || active_mode || '_')
        and o.checkout_expires_at>now()
    )) for update of o;
  if not found then raise exception 'Order is not eligible for hosted checkout'; end if;

  insert into takimia_make.handoffs as h
    (order_id,ticket,valid_until,stripe_form,payment_reference,amount_cents,currency,stripe_mode)
  values (p_order_id,replace(gen_random_uuid()::text || gen_random_uuid()::text,'-',''),
          now()+interval '5 minutes',p_stripe_form,ref,p_amount_cents,p_currency,active_mode)
  on conflict(order_id) do update
    set ticket=case when h.valid_until<=now() or h.stripe_mode<>excluded.stripe_mode then excluded.ticket else h.ticket end,
        valid_until=case when h.valid_until<=now() or h.stripe_mode<>excluded.stripe_mode then excluded.valid_until else h.valid_until end,
        stripe_mode=case when h.valid_until<=now() or h.stripe_mode<>excluded.stripe_mode then excluded.stripe_mode else h.stripe_mode end
    where h.stripe_form=excluded.stripe_form and h.amount_cents=excluded.amount_cents
      and h.currency=excluded.currency
  returning * into handoff;
  if not found then raise exception 'Checkout details or Stripe mode changed; start a new order'; end if;
  return handoff.ticket;
end; $$;
revoke all on function public.stage_takimia_make_checkout(uuid,text,bigint,text) from public, anon, authenticated;
grant execute on function public.stage_takimia_make_checkout(uuid,text,bigint,text) to service_role;

create or replace function takimia_make.prepare(p_ticket text)
returns table(stripe_key text, stripe_form text, idempotency_key text)
language plpgsql security definer stable set search_path = '' as $$
begin
  return query select btrim(s.secret_key),h.stripe_form,'takimia-hosted/' || h.stripe_mode || '/' || h.order_id::text
  from takimia_make.handoffs h
  join public.orders o on o.id=h.order_id
  join public.products p on p.slug=o.product_slug
  join public.payment_settings s on s.provider='stripe' and s.is_active and s.mode=h.stripe_mode
  where h.ticket=p_ticket and h.valid_until>now()
    and o.paid_at is null and o.status in ('pending','pending_payment')
    and o.checkout_flow='stripe-hosted' and p.checkout_flow='stripe-hosted' and p.in_stock
    and coalesce(p.meta->>'published','true')<>'false'
    and round(p.price*100)=h.amount_cents and o.product_price=p.price and lower(p.currency)=h.currency
    and ((h.stripe_mode='test' and btrim(s.secret_key) ~ '^(sk|rk)_test_' and btrim(s.publishable_key) like 'pk_test_%')
      or (h.stripe_mode='live' and btrim(s.secret_key) ~ '^(sk|rk)_live_' and btrim(s.publishable_key) like 'pk_live_%'));
  if not found then raise exception 'Invalid or expired hosted checkout ticket'; end if;
end;
$$;

create or replace function takimia_make.link_session(
  p_ticket text, p_session_id text, p_reference text, p_amount bigint,
  p_currency text, p_livemode boolean, p_expires_at bigint
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.orders o set stripe_checkout_session_id=p_session_id,
    checkout_expires_at=to_timestamp(p_expires_at),updated_at=now()
  from takimia_make.handoffs h where h.order_id=o.id and h.ticket=p_ticket
    and h.valid_until>now() and h.amount_cents=p_amount and h.currency=p_currency
    and round(o.product_price*100)=p_amount and h.payment_reference=p_reference
    and p_session_id ~ ('^cs_' || h.stripe_mode || '_[A-Za-z0-9]+$')
    and p_livemode is not distinct from (h.stripe_mode='live')
    and p_expires_at between extract(epoch from now()) and extract(epoch from now()+interval '25 hours')
    and o.checkout_flow='stripe-hosted' and o.status in ('pending','pending_payment')
    and o.paid_at is null and (o.stripe_checkout_session_id is null or o.stripe_checkout_session_id=p_session_id);
  if not found then raise exception 'Stripe session does not match the pending checkout'; end if;
  return true;
end; $$;

create or replace function takimia_make.finish(p_ticket text,p_session text)
returns table(checkout_url text) language plpgsql security definer set search_path = '' as $$
declare s jsonb := p_session::jsonb;
begin
  if (s->>'object') is distinct from 'checkout.session' or (s->>'status') is distinct from 'open'
     or (s->>'mode') is distinct from 'payment' or coalesce(s->>'url','') !~ '^https://checkout[.]stripe[.]com/(c|g)/pay/'
  then raise exception 'Unexpected Stripe checkout response'; end if;
  perform takimia_make.link_session(p_ticket,s->>'id',s->>'client_reference_id',
    (s->>'amount_total')::bigint,s->>'currency',(s->>'livemode')::boolean,(s->>'expires_at')::bigint);
  return query select s->>'url';
end; $$;

revoke all on all functions in schema takimia_make from public, anon, authenticated;
grant usage on schema takimia_make to takimia_make_checkout;
grant execute on function takimia_make.prepare(text), takimia_make.finish(text,text) to takimia_make_checkout;
revoke execute on function takimia_make.link_session(text,text,text,bigint,text,boolean,bigint) from takimia_make_checkout;
notify pgrst,'reload schema';
commit;



-- ===== Source migration: 20261124_record_verified_stripe_payments.sql =====

-- Treat verified Stripe payments as conversions in Takimia's order reporting.
begin;

update public.orders
set is_converted = true,
    updated_at = now()
where checkout_flow in ('stripe', 'stripe-hosted')
  and status = 'paid'
  and stripe_payment_status = 'succeeded'
  and paid_at is not null
  and is_converted is distinct from true;

commit;



-- ===== Source migration: 20261124_stripe_account_history.sql =====

-- Keep an encrypted, admin-revealed history of Stripe key links and attach
-- each Stripe checkout to the exact linked credential record that created it.
begin;

create table if not exists public.stripe_account_links (
  id uuid primary key default gen_random_uuid(),
  stripe_account_id text not null,
  account_label text not null,
  mode text not null check (mode in ('test','live')),
  publishable_key text not null,
  secret_key_ciphertext text not null,
  secret_key_iv text not null,
  secret_key_tag text not null,
  secret_key_masked text not null,
  key_fingerprint text not null,
  linked_by text,
  linked_at timestamptz not null default now(),
  last_linked_at timestamptz not null default now(),
  linked_count integer not null default 1,
  last_revealed_at timestamptz,
  last_revealed_by text
);

create unique index if not exists stripe_account_links_key_unique
  on public.stripe_account_links (mode, key_fingerprint);
create index if not exists stripe_account_links_account_idx
  on public.stripe_account_links (stripe_account_id, linked_at desc);

alter table public.payment_settings
  add column if not exists stripe_account_link_id uuid
    references public.stripe_account_links(id) on delete set null;
alter table public.orders
  add column if not exists stripe_account_link_id uuid
    references public.stripe_account_links(id) on delete set null;
alter table takimia_make.handoffs
  add column if not exists stripe_account_link_id uuid
    references public.stripe_account_links(id) on delete set null;

alter table public.stripe_account_links enable row level security;
revoke all on public.stripe_account_links from public, anon, authenticated;
grant all on public.stripe_account_links to service_role;

create or replace function public.stage_takimia_make_checkout(
  p_order_id uuid, p_stripe_form text, p_amount_cents bigint, p_currency text
) returns text language plpgsql security definer set search_path = '' as $$
declare
  handoff takimia_make.handoffs;
  active_mode text;
  active_account_link_id uuid;
  ref text := 'PAY-' || left(encode(sha256(convert_to('hosted-payment/' || p_order_id::text,'UTF8')),'hex'),24);
begin
  delete from takimia_make.handoffs where valid_until < now()-interval '48 hours';
  if p_stripe_form is null or length(p_stripe_form) not between 1 and 16384 then
    raise exception 'Invalid checkout form';
  end if;

  select s.mode,s.stripe_account_link_id into active_mode,active_account_link_id
  from public.payment_settings s
  where s.provider='stripe' and s.is_active
    and s.mode in ('test','live')
    and ((s.mode='test' and btrim(s.secret_key) ~ '^(sk|rk)_test_' and btrim(s.publishable_key) like 'pk_test_%')
      or (s.mode='live' and btrim(s.secret_key) ~ '^(sk|rk)_live_' and btrim(s.publishable_key) like 'pk_live_%'))
  order by s.updated_at desc limit 1;
  if active_mode is null then
    raise exception 'No valid active Stripe key is configured';
  end if;

  perform 1 from public.orders o
  where o.id=p_order_id and o.stripe_account_link_id is not null
    and o.stripe_account_link_id<>active_account_link_id and o.paid_at is null;
  if found then raise exception 'This pending order belongs to a different Stripe account; start a new order'; end if;

  perform 1 from public.orders o join public.products p on p.slug=o.product_slug
  where o.id=p_order_id and o.checkout_flow='stripe-hosted' and p.checkout_flow='stripe-hosted'
    and p.in_stock and coalesce(p.meta->>'published','true') <> 'false'
    and o.status in ('pending','pending_payment') and o.paid_at is null
    and o.product_price=p.price and round(p.price*100)=p_amount_cents and p_amount_cents>0
    and lower(coalesce(p.currency,'USD'))=p_currency and p_currency='usd'
    and o.customer_email<>'' and o.shipping_address<>'' and o.shipping_zip<>''
    and (o.stripe_checkout_session_id is null or exists (
      select 1 from takimia_make.handoffs h where h.order_id=o.id
        and h.stripe_mode=active_mode
        and (h.stripe_account_link_id is null or h.stripe_account_link_id=active_account_link_id)
        and o.stripe_checkout_session_id ~ ('^cs_' || active_mode || '_')
        and o.checkout_expires_at>now()
    )) for update of o;
  if not found then raise exception 'Order is not eligible for hosted checkout'; end if;

  insert into takimia_make.handoffs as h
    (order_id,ticket,valid_until,stripe_form,payment_reference,amount_cents,currency,stripe_mode,stripe_account_link_id)
  values (p_order_id,replace(gen_random_uuid()::text || gen_random_uuid()::text,'-',''),
          now()+interval '5 minutes',p_stripe_form,ref,p_amount_cents,p_currency,active_mode,active_account_link_id)
  on conflict(order_id) do update
    set ticket=case when h.valid_until<=now() or h.stripe_mode<>excluded.stripe_mode
        or h.stripe_account_link_id is null then excluded.ticket else h.ticket end,
        valid_until=case when h.valid_until<=now() or h.stripe_mode<>excluded.stripe_mode
        or h.stripe_account_link_id is null then excluded.valid_until else h.valid_until end,
        stripe_mode=case when h.valid_until<=now() or h.stripe_mode<>excluded.stripe_mode
        or h.stripe_account_link_id is null then excluded.stripe_mode else h.stripe_mode end,
        stripe_account_link_id=coalesce(h.stripe_account_link_id,excluded.stripe_account_link_id)
    where (h.stripe_account_link_id is null or h.stripe_account_link_id=excluded.stripe_account_link_id)
      and h.stripe_form=excluded.stripe_form and h.amount_cents=excluded.amount_cents
      and h.currency=excluded.currency
  returning * into handoff;
  if not found then raise exception 'Checkout details or Stripe account changed; start a new order'; end if;
  return handoff.ticket;
end; $$;
revoke all on function public.stage_takimia_make_checkout(uuid,text,bigint,text) from public, anon, authenticated;
grant execute on function public.stage_takimia_make_checkout(uuid,text,bigint,text) to service_role;

create or replace function takimia_make.prepare(p_ticket text)
returns table(stripe_key text, stripe_form text, idempotency_key text)
language plpgsql security definer stable set search_path = '' as $$
begin
  return query select btrim(s.secret_key),h.stripe_form,
    'takimia-hosted/' || h.stripe_mode || '/' || h.order_id::text || '/' ||
      encode(sha256(convert_to(h.stripe_form,'UTF8')),'hex')
  from takimia_make.handoffs h
  join public.orders o on o.id=h.order_id
  join public.products p on p.slug=o.product_slug
  join public.payment_settings s on s.provider='stripe' and s.is_active and s.mode=h.stripe_mode
    and (h.stripe_account_link_id is null or s.stripe_account_link_id=h.stripe_account_link_id)
  where h.ticket=p_ticket and h.valid_until>now()
    and o.paid_at is null and o.status in ('pending','pending_payment')
    and o.checkout_flow='stripe-hosted' and p.checkout_flow='stripe-hosted' and p.in_stock
    and coalesce(p.meta->>'published','true')<>'false'
    and round(p.price*100)=h.amount_cents and o.product_price=p.price and lower(p.currency)=h.currency
    and ((h.stripe_mode='test' and btrim(s.secret_key) ~ '^(sk|rk)_test_' and btrim(s.publishable_key) like 'pk_test_%')
      or (h.stripe_mode='live' and btrim(s.secret_key) ~ '^(sk|rk)_live_' and btrim(s.publishable_key) like 'pk_live_%'));
  if not found then raise exception 'Invalid or expired hosted checkout ticket'; end if;
end;
$$;
revoke all on function takimia_make.prepare(text) from public, anon, authenticated;
grant execute on function takimia_make.prepare(text) to takimia_make_checkout;

create or replace function takimia_make.link_session(
  p_ticket text, p_session_id text, p_reference text, p_amount bigint,
  p_currency text, p_livemode boolean, p_expires_at bigint
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.orders o set stripe_checkout_session_id=p_session_id,
    stripe_account_link_id=coalesce(h.stripe_account_link_id,o.stripe_account_link_id),
    checkout_expires_at=to_timestamp(p_expires_at),updated_at=now()
  from takimia_make.handoffs h where h.order_id=o.id and h.ticket=p_ticket
    and h.valid_until>now()
    and h.amount_cents=p_amount and h.currency=p_currency
    and round(o.product_price*100)=p_amount and h.payment_reference=p_reference
    and p_session_id ~ ('^cs_' || h.stripe_mode || '_[A-Za-z0-9]+$')
    and p_livemode is not distinct from (h.stripe_mode='live')
    and p_expires_at between extract(epoch from now()) and extract(epoch from now()+interval '25 hours')
    and o.checkout_flow='stripe-hosted' and o.status in ('pending','pending_payment')
    and o.paid_at is null and (o.stripe_checkout_session_id is null or o.stripe_checkout_session_id=p_session_id)
    and (h.stripe_account_link_id is null or o.stripe_account_link_id is null or o.stripe_account_link_id=h.stripe_account_link_id);
  if not found then raise exception 'Stripe session does not match the pending order or account'; end if;
  return true;
end; $$;
revoke all on function takimia_make.link_session(text,text,text,bigint,text,boolean,bigint) from public, anon, authenticated;
grant execute on function takimia_make.link_session(text,text,text,bigint,text,boolean,bigint) to takimia_make_checkout;

commit;



-- ===== Source migration: 20261125_add_square_checkout.sql =====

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



-- ===== Source migration: 20261125_square_account_history.sql =====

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



-- ===== Source migration: 20261125_square_payment_notifications.sql =====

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
