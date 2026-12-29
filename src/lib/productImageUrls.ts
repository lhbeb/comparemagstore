const BUCKET = 'product-images';
const STORAGE_MARKER = `/storage/v1/object/public/${BUCKET}/`;
const PROXY_MARKER = '/api/product-images/';
// The migration repair replaced corrupt objects at their existing paths. A new
// URL version also invalidates copies cached by browsers and the storage CDN.
export const PRODUCT_MEDIA_VERSION = '20261022-binary-repair-1';
function getSiteOrigin(): string {
  const configured = (process.env.NEXT_PUBLIC_BASE_URL || '').trim().replace(/\/$/, '');
  if (configured) return configured;
  return 'https://www.comparemag.com';
}

export function encodeStoragePath(path: string): string {
  return path
    .split('/')
    .filter(Boolean)
    .map(segment => encodeURIComponent(segment))
    .join('/');
}

export function extractProductImageStoragePath(value: string): string | null {
  if (!value || typeof value !== 'string') return null;

  try {
    const url = new URL(value, getSiteOrigin());
    const proxyIndex = url.pathname.indexOf(PROXY_MARKER);
    if (proxyIndex >= 0) {
      return decodeURIComponent(url.pathname.slice(proxyIndex + PROXY_MARKER.length));
    }

    const storageIndex = url.pathname.indexOf(STORAGE_MARKER);
    if (storageIndex >= 0) {
      return decodeURIComponent(url.pathname.slice(storageIndex + STORAGE_MARKER.length));
    }
  } catch { /* Invalid URL or percent encoding: leave the original URL alone. */ }

  return null;
}

export function productImageProxyUrl(storagePath: string, origin = getSiteOrigin()): string {
  return `${origin}${PROXY_MARKER}${encodeStoragePath(storagePath)}?v=${PRODUCT_MEDIA_VERSION}`;
}

export function productImageVariantUrl(
  value: string,
  options: { width: number; height: number; quality?: number; resize?: 'cover' | 'contain' },
): string {
  const storagePath = extractProductImageStoragePath(value);
  if (!storagePath) return value;

  const query = new URLSearchParams({
    v: PRODUCT_MEDIA_VERSION,
    width: String(options.width),
    height: String(options.height),
    quality: String(options.quality ?? 75),
    resize: options.resize ?? 'contain',
  });

  return `${PROXY_MARKER}${encodeStoragePath(storagePath)}?${query.toString()}`;
}

export function toCompareMagProductImageUrl(value: string): string {
  const storagePath = extractProductImageStoragePath(value);
  return storagePath ? productImageProxyUrl(storagePath) : value;
}
