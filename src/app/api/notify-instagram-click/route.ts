import { isLocalTestMode } from '@/lib/localTest';
import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';

const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID;
const CANONICAL_ORIGIN = 'https://www.comparemag.com';
const MAX_BODY_BYTES = 1024;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 6;
const DUPLICATE_WINDOW_MS = 3_000;

const placements = new Set(['profile_section', 'footer', 'social_rail', 'widget']);

type RateBucket = {
  count: number;
  lastEvent: string;
  lastEventAt: number;
  windowStartedAt: number;
};

const rateBuckets = new Map<string, RateBucket>();

function json(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

function isAllowedBrowserRequest(req: NextRequest) {
  const fetchSite = req.headers.get('sec-fetch-site');
  if (fetchSite && !['same-origin', 'same-site', 'none'].includes(fetchSite)) return false;

  const origin = req.headers.get('origin');
  if (!origin) return process.env.NODE_ENV !== 'production';

  try {
    const hostname = new URL(origin).hostname.toLowerCase();
    return hostname === 'comparemag.com'
      || hostname === 'www.comparemag.com'
      || hostname === 'localhost'
      || hostname === '127.0.0.1'
      || hostname.endsWith('.vercel.app');
  } catch {
    return false;
  }
}

function getClientKey(req: NextRequest) {
  return (
    req.headers.get('x-vercel-forwarded-for')
    || req.headers.get('cf-connecting-ip')
    || req.headers.get('x-real-ip')
    || req.headers.get('x-forwarded-for')?.split(',')[0]
    || 'unknown'
  ).trim();
}

function checkRateLimit(key: string, eventKey: string) {
  const now = Date.now();
  const current = rateBuckets.get(key);

  if (current && current.lastEvent === eventKey && now - current.lastEventAt < DUPLICATE_WINDOW_MS) {
    return 'duplicate' as const;
  }

  if (!current || now - current.windowStartedAt >= RATE_LIMIT_WINDOW_MS) {
    rateBuckets.set(key, { count: 1, lastEvent: eventKey, lastEventAt: now, windowStartedAt: now });
    return 'allowed' as const;
  }

  if (current.count >= RATE_LIMIT_MAX) return 'limited' as const;

  current.count += 1;
  current.lastEvent = eventKey;
  current.lastEventAt = now;

  if (rateBuckets.size > 1_000) {
    for (const [bucketKey, bucket] of rateBuckets) {
      if (now - bucket.windowStartedAt >= RATE_LIMIT_WINDOW_MS) rateBuckets.delete(bucketKey);
    }
  }

  return 'allowed' as const;
}

function deviceCategory(userAgent: string) {
  if (/iPad|Tablet/i.test(userAgent)) return 'Tablet';
  if (/Mobi|Android|iPhone/i.test(userAgent)) return 'Mobile';
  return 'Desktop';
}

export async function POST(req: NextRequest) {
  if (isLocalTestMode()) return Response.json({ ok: true, skipped: 'local test mode' });
  if (!isAllowedBrowserRequest(req)) return json({ ok: false, error: 'Forbidden' }, 403);

  const contentLength = Number(req.headers.get('content-length') || 0);
  if (contentLength > MAX_BODY_BYTES) return json({ ok: false, error: 'Payload too large' }, 413);

  let body: unknown;
  try {
    const rawBody = await req.text();
    if (Buffer.byteLength(rawBody, 'utf8') > MAX_BODY_BYTES) {
      return json({ ok: false, error: 'Payload too large' }, 413);
    }
    body = JSON.parse(rawBody);
  } catch {
    return json({ ok: false, error: 'Invalid JSON' }, 400);
  }

  if (!body || typeof body !== 'object') return json({ ok: false, error: 'Invalid payload' }, 400);

  const { placement, pathname } = body as { placement?: unknown; pathname?: unknown };
  if (typeof placement !== 'string' || !placements.has(placement)) {
    return json({ ok: false, error: 'Invalid placement' }, 400);
  }
  if (typeof pathname !== 'string' || !pathname.startsWith('/') || pathname.length > 300 || pathname.includes('?')) {
    return json({ ok: false, error: 'Invalid pathname' }, 400);
  }

  const eventKey = `${placement}:${pathname}`;
  const rateState = checkRateLimit(getClientKey(req), eventKey);
  if (rateState === 'duplicate') return json({ ok: true, deduplicated: true }, 202);
  if (rateState === 'limited') return json({ ok: false, error: 'Too many requests' }, 429);

  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) {
    return json({ ok: false, error: 'Notification service unavailable' }, 503);
  }

  const message = [
    '📸 Instagram link clicked',
    '',
    'Brand: CompareMag',
    `Placement: ${placement.replace('_', ' ')}`,
    `Page: ${CANONICAL_ORIGIN}${pathname}`,
    `Device: ${deviceCategory(req.headers.get('user-agent') || '')}`,
    `Time: ${new Date().toISOString()}`,
  ].join('\n');

  try {
    const telegramResponse = await fetch(
      `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: TELEGRAM_CHAT_ID,
          text: message,
          disable_notification: false,
          disable_web_page_preview: true,
        }),
        cache: 'no-store',
        signal: AbortSignal.timeout(6_000),
      },
    );

    if (!telegramResponse.ok) {
      console.error('Instagram click notification rejected by Telegram:', telegramResponse.status);
      return json({ ok: false, error: 'Notification delivery failed' }, 502);
    }

    return json({ ok: true });
  } catch (error) {
    console.error('Instagram click notification failed:', error instanceof Error ? error.message : 'Unknown error');
    return json({ ok: false, error: 'Notification delivery failed' }, 502);
  }
}

export async function GET() {
  return json({ ok: false, error: 'Method not allowed' }, 405);
}
