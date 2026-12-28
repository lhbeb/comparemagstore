import 'server-only';
import { supabaseAdmin } from '@/lib/supabase/server';
import type { StripeConfig } from '@/lib/supabase/payment-settings';

export interface StoredStripeWebhookConfig {
  secret_key: string;
  publishable_key: string;
  mode: string;
  is_active: boolean;
}

type ActiveConfig = Pick<StripeConfig, 'publishableKey' | 'mode' | 'isActive'> & { webhookSecret?: string };

function isSigningSecret(value: unknown): value is string {
  return typeof value === 'string' && /^whsec_[A-Za-z0-9]+$/.test(value);
}

export function selectStripeWebhookSecret(
  stripe: ActiveConfig,
  stored: StoredStripeWebhookConfig | null,
  environmentSecret?: string,
): string | null {
  if (!stripe.isActive) return null;
  // Bind the stored signing secret to the same key pair/environment used to
  // retrieve payments. A stale row from another account must not be trusted.
  if (stored?.is_active && stored.mode === stripe.mode &&
    stored.publishable_key === stripe.publishableKey && isSigningSecret(stored.secret_key)) {
    return stored.secret_key;
  }
  if (stripe.webhookSecret && isSigningSecret(stripe.webhookSecret)) {
    return stripe.webhookSecret;
  }
  return isSigningSecret(environmentSecret) ? environmentSecret : null;
}

export async function getStripeWebhookSecret(
  stripe: ActiveConfig,
  loadStored: () => Promise<StoredStripeWebhookConfig | null> = async () => {
    const { data, error } = await supabaseAdmin.from('payment_settings')
      .select('secret_key, publishable_key, mode, is_active')
      .eq('provider', 'stripe-webhook').eq('is_active', true).maybeSingle();
    if (error) throw new Error('Could not read Stripe webhook configuration');
    return data;
  },
  environmentSecret = process.env.STRIPE_WEBHOOK_SECRET,
): Promise<string | null> {
  try {
    return selectStripeWebhookSecret(stripe, await loadStored(), environmentSecret);
  } catch {
    // Existing environment deployments remain available during a transient DB
    // error; signature verification still fails closed without a valid secret.
    return selectStripeWebhookSecret(stripe, null, environmentSecret);
  }
}
