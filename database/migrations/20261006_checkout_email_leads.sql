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
  first_captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (customer_email, product_slug)
);

CREATE INDEX IF NOT EXISTS idx_checkout_email_leads_status_time
  ON public.checkout_email_leads (status, last_captured_at DESC);

ALTER TABLE public.checkout_email_leads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.checkout_email_leads FROM anon, authenticated;
