import { NextRequest, NextResponse } from 'next/server';
import { PRODUCT_MEDIA_VERSION } from '@/lib/productImageUrls';

const BUCKET = 'product-images';
// Storage uploads can replace an object at the same path.
const CACHE_CONTROL = 'public, max-age=300, s-maxage=3600, must-revalidate';

type RouteContext = {
  params: Promise<{ path: string[] }>;
};

function encodeStoragePath(path: string[]): string {
  return path
    .filter(Boolean)
    .map(segment => encodeURIComponent(segment))
    .join('/');
}

function boundedInteger(value: string | null, minimum: number, maximum: number): number | null {
  if (!value) return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= minimum && parsed <= maximum ? parsed : null;
}

function getImageUrls(request: NextRequest, supabaseUrl: string, storagePath: string) {
  const objectUrl = `${supabaseUrl}/storage/v1/object/public/${BUCKET}/${storagePath}?v=${PRODUCT_MEDIA_VERSION}`;
  const width = boundedInteger(request.nextUrl.searchParams.get('width'), 32, 1600);
  const height = boundedInteger(request.nextUrl.searchParams.get('height'), 32, 1600);

  if (width === null && height === null) return { objectUrl, transformUrl: null };

  const quality = boundedInteger(request.nextUrl.searchParams.get('quality'), 35, 90) ?? 75;
  const requestedResize = request.nextUrl.searchParams.get('resize');
  const resize = requestedResize === 'cover' ? 'cover' : 'contain';
  const query = new URLSearchParams({ v: PRODUCT_MEDIA_VERSION, quality: String(quality), resize });
  if (width !== null) query.set('width', String(width));
  if (height !== null) query.set('height', String(height));

  return {
    objectUrl,
    transformUrl: `${supabaseUrl}/storage/v1/render/image/public/${BUCKET}/${storagePath}?${query.toString()}`,
  };
}

async function proxyProductImage(
  request: NextRequest,
  { params }: RouteContext,
  method: 'GET' | 'HEAD'
) {
  try {
    const { path } = await params;

    if (!Array.isArray(path) || path.length < 2 || path.some(segment => segment === '..' || segment.includes('\\'))) {
      return NextResponse.json({ error: 'Invalid image path' }, { status: 400 });
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
    if (!supabaseUrl) {
      return NextResponse.json({ error: 'Image storage is not configured' }, { status: 500 });
    }

    const storagePath = encodeStoragePath(path);
    const { objectUrl, transformUrl } = getImageUrls(request, supabaseUrl, storagePath);
    const range = request.headers.get('range');
    const upstreamHeaders: Record<string, string> = {
      accept: request.headers.get('accept') || 'image/avif,image/webp,image/*,video/mp4,*/*;q=0.8',
    };
    if (range) upstreamHeaders.range = range;

    const fetchOptions: RequestInit = {
      headers: upstreamHeaders,
      // Do not reuse a month-old Next data-cache entry after an object repair.
      cache: 'no-store',
    };
    let upstream = transformUrl ? await fetch(transformUrl, fetchOptions) : null;
    if (!upstream?.ok || !upstream.body) {
      upstream = await fetch(objectUrl, fetchOptions);
    }

    if (!upstream.ok || !upstream.body) {
      return NextResponse.json({ error: 'Image not found' }, { status: upstream.status === 404 ? 404 : 502 });
    }

    const headers = new Headers();
    headers.set('Content-Type', upstream.headers.get('content-type') || 'image/jpeg');
    headers.set('Cache-Control', CACHE_CONTROL);
    headers.set('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
    const contentRange = upstream.headers.get('content-range');
    if (contentRange) headers.set('Content-Range', contentRange);
    const contentLength = upstream.headers.get('content-length');
    if (contentLength) headers.set('Content-Length', contentLength);

    return new NextResponse(method === 'HEAD' ? null : upstream.body, {
      status: upstream.status,
      headers,
    });
  } catch (error) {
    console.error('Product image proxy error:', error);
    return NextResponse.json({ error: 'Failed to load image' }, { status: 500 });
  }
}

export async function GET(request: NextRequest, context: RouteContext) {
  return proxyProductImage(request, context, 'GET');
}

export async function HEAD(request: NextRequest, context: RouteContext) {
  return proxyProductImage(request, context, 'HEAD');
}
