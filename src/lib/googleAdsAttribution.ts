export interface GoogleAdsAttribution {
  gclid?: string;
  gbraid?: string;
  wbraid?: string;
  gclsrc?: string;
  capturedAt: string;
}

const STORAGE_KEY = 'comparemag_google_ads_attribution';
const COOKIE_NAME = 'comparemag_google_ads_attribution';
const MAX_AGE_SECONDS = 90 * 24 * 60 * 60;
const CLICK_ID_PATTERN = /^[A-Za-z0-9._~-]+$/;

function sanitizeValue(value: unknown, maxLength = 256): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLength || !CLICK_ID_PATTERN.test(trimmed)) return undefined;
  return trimmed;
}

export function sanitizeGoogleAdsAttribution(value: unknown): GoogleAdsAttribution | null {
  if (!value || typeof value !== 'object') return null;
  const input = value as Record<string, unknown>;
  const gclid = sanitizeValue(input.gclid);
  const gbraid = sanitizeValue(input.gbraid);
  const wbraid = sanitizeValue(input.wbraid);
  const gclsrc = sanitizeValue(input.gclsrc, 64);

  if (!gclid && !gbraid && !wbraid) return null;

  const parsedCapturedAt = typeof input.capturedAt === 'string'
    ? new Date(input.capturedAt)
    : new Date();
  const capturedAt = Number.isNaN(parsedCapturedAt.getTime())
    ? new Date().toISOString()
    : parsedCapturedAt.toISOString();

  return {
    ...(gclid ? { gclid } : {}),
    ...(gbraid ? { gbraid } : {}),
    ...(wbraid ? { wbraid } : {}),
    ...(gclsrc ? { gclsrc } : {}),
    capturedAt,
  };
}

export function getGoogleAdsAttributionFromOrderData(value: unknown): GoogleAdsAttribution | null {
  let orderData: Record<string, unknown> = {};
  if (value && typeof value === 'object') {
    orderData = value as Record<string, unknown>;
  } else if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === 'object') orderData = parsed as Record<string, unknown>;
    } catch {
      return null;
    }
  }
  return sanitizeGoogleAdsAttribution(orderData.googleAdsAttribution);
}

export function getGoogleAdsAttributionFromSearchParams(
  searchParams: URLSearchParams,
): GoogleAdsAttribution | null {
  return sanitizeGoogleAdsAttribution({
    gclid: searchParams.get('gclid'),
    gbraid: searchParams.get('gbraid'),
    wbraid: searchParams.get('wbraid'),
    gclsrc: searchParams.get('gclsrc'),
    capturedAt: new Date().toISOString(),
  });
}

function persistGoogleAdsAttribution(attribution: GoogleAdsAttribution): void {
  const serialized = JSON.stringify(attribution);
  localStorage.setItem(STORAGE_KEY, serialized);
  document.cookie = `${COOKIE_NAME}=${encodeURIComponent(serialized)}; Max-Age=${MAX_AGE_SECONDS}; Path=/; SameSite=Lax; Secure`;
}

export function captureGoogleAdsAttribution(): GoogleAdsAttribution | null {
  if (typeof window === 'undefined') return null;
  const attribution = getGoogleAdsAttributionFromSearchParams(
    new URLSearchParams(window.location.search),
  );
  if (!attribution) return getGoogleAdsAttribution();

  try {
    persistGoogleAdsAttribution(attribution);
  } catch (error) {
    console.warn('Could not persist Google Ads attribution:', error);
  }
  return attribution;
}

export function getGoogleAdsAttribution(): GoogleAdsAttribution | null {
  if (typeof window === 'undefined') return null;
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return null;
    const attribution = sanitizeGoogleAdsAttribution(JSON.parse(stored));
    if (!attribution) return null;

    const age = Date.now() - new Date(attribution.capturedAt).getTime();
    if (!Number.isFinite(age) || age < 0 || age > MAX_AGE_SECONDS * 1000) {
      localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return attribution;
  } catch {
    return null;
  }
}

export function appendGoogleAdsAttributionToUrl(
  rawUrl: string,
  value: unknown,
): string {
  const attribution = sanitizeGoogleAdsAttribution(value);
  if (!attribution) return rawUrl;

  try {
    const url = new URL(rawUrl);
    if (!['http:', 'https:'].includes(url.protocol)) return rawUrl;
    if (attribution.gclid) url.searchParams.set('gclid', attribution.gclid);
    if (attribution.gbraid) url.searchParams.set('gbraid', attribution.gbraid);
    if (attribution.wbraid) url.searchParams.set('wbraid', attribution.wbraid);
    if (attribution.gclsrc) url.searchParams.set('gclsrc', attribution.gclsrc);
    return url.toString().replace(
      /%7BCHECKOUT_SESSION_ID%7D/gi,
      '{CHECKOUT_SESSION_ID}',
    );
  } catch {
    return rawUrl;
  }
}
