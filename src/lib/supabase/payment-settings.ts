import { supabaseAdmin } from './server';
import { isLocalTestMode } from '@/lib/localTest';

export interface StripeConfig {
    publishableKey: string;
    secretKey: string;
    webhookSecret?: string;
    mode: 'live' | 'test';
    isActive: boolean;
}

/**
 * Fetches the active Stripe configuration from the database.
 * If not configured in the DB, it falls back to environment variables.
 * Caches the result in memory for 1 minute to prevent hammering the DB.
 */
let cachedConfig: StripeConfig | null = null;
let lastFetchTime = 0;

let cachedPaypalConfig: PaypalConfig | null = null;
let lastPaypalFetchTime = 0;

let cachedPaypalApiConfig: PaypalApiConfig | null = null;
let lastPaypalApiFetchTime = 0;

// Keep rotations responsive without querying Supabase on every request.
const CACHE_TTL = 10_000;

function stripeKeyMode(publishableKey: string, secretKey: string): 'live' | 'test' | null {
    const pKey = publishableKey.trim();
    const sKey = secretKey.trim();
    const publishableMode = pKey.startsWith('pk_live_') ? 'live'
        : pKey.startsWith('pk_test_') ? 'test' : null;
    const secretMode = sKey.startsWith('sk_live_') || sKey.startsWith('rk_live_') ? 'live'
        : sKey.startsWith('sk_test_') || sKey.startsWith('rk_test_') ? 'test' : null;
    return publishableMode && publishableMode === secretMode ? publishableMode : null;
}

function normalizeStripeConfig(input: {
    publishableKey?: string | null;
    secretKey?: string | null;
    webhookSecret?: string | null;
    mode?: string | null;
    isActive?: boolean | null;
}): StripeConfig {
    const publishableKey = (input.publishableKey || '').trim();
    const secretKey = (input.secretKey || '').trim();
    const webhookSecret = (input.webhookSecret || process.env.STRIPE_WEBHOOK_SECRET || '').trim();
    const keyMode = stripeKeyMode(publishableKey, secretKey);
    const requestedMode = input.mode === 'live' || input.mode === 'test' ? input.mode : keyMode;
    const isActive = Boolean(input.isActive && keyMode && requestedMode === keyMode);

    if (input.isActive && !isActive) {
        console.error('[Payment Settings] Stripe configuration is inactive because its key pair or mode is invalid.');
    }

    return {
        publishableKey,
        secretKey,
        webhookSecret,
        mode: requestedMode || (process.env.NODE_ENV === 'production' ? 'live' : 'test'),
        isActive,
    };
}

function localTestStripeConfig(): StripeConfig | null {
    if (!isLocalTestMode()) return null;
    const config = normalizeStripeConfig({
        publishableKey: process.env.LOCAL_STRIPE_PUBLISHABLE_KEY || '',
        secretKey: process.env.LOCAL_STRIPE_SECRET_KEY || '',
        webhookSecret: process.env.LOCAL_STRIPE_WEBHOOK_SECRET || '',
        mode: 'test',
        isActive: true,
    });
    if (!config.isActive) throw new Error('LOCAL_TEST_MODE needs LOCAL_STRIPE_PUBLISHABLE_KEY and LOCAL_STRIPE_SECRET_KEY test keys in .env.local');
    return config;
}

export async function getStripeConfig(): Promise<StripeConfig> {
    const localConfig = localTestStripeConfig();
    if (localConfig) return localConfig;
    const now = Date.now();
    
    // Return cached config if it's still valid
    if (cachedConfig && (now - lastFetchTime) < CACHE_TTL) {
        return cachedConfig;
    }

    try {
        let { data, error } = await supabaseAdmin
            .from('payment_settings')
            .select('publishable_key, secret_key, webhook_secret, mode, is_active')
            .eq('provider', 'stripe')
            .eq('is_active', true)
            .order('updated_at', { ascending: false })
            .limit(1)
            .maybeSingle();

        if (error && (error.code === '42703' || error.code === 'PGRST204')) {
            const fallbackResult = await supabaseAdmin
                .from('payment_settings')
                .select('publishable_key, secret_key, mode, is_active')
                .eq('provider', 'stripe')
                .eq('is_active', true)
                .order('updated_at', { ascending: false })
                .limit(1)
                .maybeSingle();
            data = fallbackResult.data as any;
            error = fallbackResult.error;
        }

        if (!error && data) {
            cachedConfig = normalizeStripeConfig({
                publishableKey: data.publishable_key,
                secretKey: data.secret_key,
                webhookSecret: (data as any).webhook_secret,
                mode: data.mode as 'live' | 'test',
                isActive: data.is_active
            });
            lastFetchTime = now;
            return cachedConfig;
        }
        
        // If row not found (PGRST116), log explicitly
        if (error && error.code === 'PGRST116') {
             console.warn('⚠️ [Payment Settings] No active Stripe configuration found in Supabase. Falling back to environment variables.');
        } else if (error) {
             console.error('❌ [Payment Settings] Error fetching Stripe config:', error);
        }
    } catch (err) {
        console.error('❌ [Payment Settings] Unexpected error fetching Stripe config:', err);
    }

    // Fallback to environment variables
    const fallbackConfig = normalizeStripeConfig({
        publishableKey: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || '',
        secretKey: process.env.STRIPE_SECRET_KEY || '',
        webhookSecret: process.env.STRIPE_WEBHOOK_SECRET || '',
        mode: undefined,
        isActive: true,
    });

    if (!fallbackConfig.secretKey) {
         console.warn('⚠️ [Payment Settings] Both Supabase and environment variables are missing Stripe Secret Key!');
    }

    // Cache the fallback so we don't spam the DB when things are intentionally left as env variables
    cachedConfig = fallbackConfig;
    lastFetchTime = now;

    return fallbackConfig;
}

/** Return valid Stripe key pairs retained in the database for in-flight orders. */
export async function getStripeConfigCandidates(): Promise<StripeConfig[]> {
    const localConfig = localTestStripeConfig();
    if (localConfig) return [localConfig];
    try {
        let result = await supabaseAdmin
            .from('payment_settings')
            .select('publishable_key, secret_key, webhook_secret, mode')
            .eq('provider', 'stripe')
            .order('updated_at', { ascending: false });
        if (result.error && (result.error.code === '42703' || result.error.code === 'PGRST204')) {
            result = await supabaseAdmin
                .from('payment_settings')
                .select('publishable_key, secret_key, mode')
                .eq('provider', 'stripe')
                .order('updated_at', { ascending: false }) as typeof result;
        }
        return (result.data || [])
            .map((row: any) => normalizeStripeConfig({
                publishableKey: row.publishable_key,
                secretKey: row.secret_key,
                webhookSecret: row.webhook_secret,
                mode: row.mode,
                // Historical rows are intentionally eligible only for lookup;
                // checkout creation still uses getStripeConfig().
                isActive: true,
            }))
            .filter((config) => config.isActive && Boolean(config.secretKey));
    } catch (error) {
        console.error('[Payment Settings] Could not load Stripe key candidates:', error);
        return [];
    }
}

export interface PaypalConfig {
    payeeEmail: string;
}

export interface PaypalApiConfig {
    clientId: string;
    clientSecret: string;
    merchantEmail: string;
    mode: 'sandbox' | 'live';
    isActive: boolean;
}

/**
 * Fetches the global PayPal Direct Checkout configuration from the database.
 */
export async function getPaypalDirectConfig(): Promise<PaypalConfig> {
    const now = Date.now();
    
    if (cachedPaypalConfig && (now - lastPaypalFetchTime) < CACHE_TTL) {
        return cachedPaypalConfig;
    }

    let payeeEmail = '';

    try {
        // Fetch PayPal Direct Checkout email
        const primaryResult = await supabaseAdmin
            .from('payment_settings')
            .select('payee_email, publishable_key')
            .eq('provider', 'paypal-direct')
            .eq('is_active', true)
            .single();

        if (!primaryResult.error && primaryResult.data) {
            payeeEmail = primaryResult.data.payee_email || primaryResult.data.publishable_key || '';
        } else if (primaryResult.error && primaryResult.error.code === '42703') {
            const fallbackResult = await supabaseAdmin
                .from('payment_settings')
                .select('publishable_key')
                .eq('provider', 'paypal-direct')
                .eq('is_active', true)
                .single();
            if (!fallbackResult.error && fallbackResult.data) {
                payeeEmail = fallbackResult.data.publishable_key || '';
            }
        }
    } catch (err) {
        console.error('❌ [Payment Settings] Unexpected error fetching PayPal config:', err);
    }

    cachedPaypalConfig = { payeeEmail };
    lastPaypalFetchTime = now;
    return cachedPaypalConfig;
}

/**
 * Backward-compatible alias.
 * @deprecated Use getPaypalDirectConfig instead.
 */
export const getPaypalUnclaimedConfig = getPaypalDirectConfig;

/**
 * Fetches PayPal Orders API credentials. This function is server-only because
 * the service-role Supabase client and PayPal Client Secret must never reach the browser.
 */
export async function getPaypalApiConfig(): Promise<PaypalApiConfig> {
    const now = Date.now();

    if (cachedPaypalApiConfig && (now - lastPaypalApiFetchTime) < CACHE_TTL) {
        return cachedPaypalApiConfig;
    }

    const emptyConfig: PaypalApiConfig = {
        clientId: '',
        clientSecret: '',
        merchantEmail: '',
        mode: 'sandbox',
        isActive: false,
    };

    try {
        const { data, error } = await supabaseAdmin
            .from('payment_settings')
            .select('publishable_key, secret_key, payee_email, mode, is_active')
            .eq('provider', 'paypal-api')
            .eq('is_active', true)
            .maybeSingle();

        if (error) {
            console.error('[Payment Settings] Error fetching PayPal API config:', error);
            return emptyConfig;
        }

        if (data) {
            cachedPaypalApiConfig = {
                clientId: data.publishable_key || '',
                clientSecret: data.secret_key || '',
                merchantEmail: data.payee_email || '',
                mode: data.mode === 'live' ? 'live' : 'sandbox',
                isActive: Boolean(data.is_active),
            };
            lastPaypalApiFetchTime = now;
            return cachedPaypalApiConfig;
        }
    } catch (error) {
        console.error('[Payment Settings] Unexpected error fetching PayPal API config:', error);
    }

    return emptyConfig;
}

/**
 * Force invalidate the Stripe config cache.
 */
export function invalidateStripeConfigCache() {
    cachedConfig = null;
    lastFetchTime = 0;
}

export function invalidatePaypalConfigCache() {
    cachedPaypalConfig = null;
    lastPaypalFetchTime = 0;
}

export function invalidatePaypalApiConfigCache() {
    cachedPaypalApiConfig = null;
    lastPaypalApiFetchTime = 0;
}
