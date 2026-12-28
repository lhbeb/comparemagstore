// In-memory IP-based rate limiter for API routes
// Module-level state survives across requests in same Node process

const rateLimitStore = new Map<string, { count: number; resetAt: number }>();

import { supabaseAdmin } from '@/lib/supabase/server';

export function checkRateLimit(
  identifier: string,
  maxRequests: number,
  windowMs: number = 60000
): { allowed: boolean; retryAfter?: number } {
  const now = Date.now();
  const key = identifier;
  const bucket = rateLimitStore.get(key);

  // Clean expired entries (basic garbage collection)
  if (bucket && now > bucket.resetAt) {
    rateLimitStore.delete(key);
  }

  const current = rateLimitStore.get(key);

  if (!current) {
    rateLimitStore.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true };
  }

  if (current.count >= maxRequests) {
    return { allowed: false, retryAfter: Math.ceil((current.resetAt - now) / 1000) };
  }

  current.count++;
  return { allowed: true };
}

/**
 * Use the shared Supabase limiter for Stripe-facing routes. The local bucket
 * remains a safe fallback until the migration is applied, and also protects
 * the process during a transient database outage.
 */
export async function checkDurableRateLimit(
  identifier: string,
  maxRequests: number,
  windowMs: number = 60000,
): Promise<{ allowed: boolean; retryAfter?: number }> {
  try {
    const { data, error } = await supabaseAdmin.rpc('consume_api_rate_limit', {
      p_key: identifier,
      p_limit: maxRequests,
      p_window_seconds: Math.max(1, Math.ceil(windowMs / 1000)),
    });
    if (!error && data) {
      const result = Array.isArray(data) ? data[0] : data;
      if (result && typeof result.allowed === 'boolean') {
        return {
          allowed: result.allowed,
          ...(result.retry_after ? { retryAfter: Number(result.retry_after) } : {}),
        };
      }
    }
  } catch {
    // Fall back to the process-local bucket during migrations or outages.
  }
  return checkRateLimit(identifier, maxRequests, windowMs);
}

// Cleanup old entries every 5 minutes
if (typeof setInterval !== 'undefined') {
  setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of rateLimitStore.entries()) {
      if (now > bucket.resetAt) {
        rateLimitStore.delete(key);
      }
    }
  }, 5 * 60 * 1000);
}
