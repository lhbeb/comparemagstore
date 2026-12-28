import { getAdminJwtSecret } from '@/lib/admin/sessionSecret';
import { NextRequest, NextResponse } from 'next/server';
import { jwtVerify } from 'jose';
import { supabaseAdmin } from '@/lib/supabase/server';
import { productImageProxyUrl } from '@/lib/productImageUrls';

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const ALLOWED_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
]);

function isValidStoragePath(path: string): boolean {
  const segments = path.split('/');
  return segments.length >= 2
    && segments.length <= 3
    && segments.every((segment) => /^[a-z0-9_.-]+$/i.test(segment) && segment !== '.' && segment !== '..')
    && /\.(jpe?g|png|webp|gif|avif)$/i.test(segments[segments.length - 1]);
}

export async function POST(request: NextRequest) {
  const { shouldBypassAuth } = await import('@/lib/supabase/auth');
  const bypassAuth = shouldBypassAuth() && process.env.NODE_ENV === 'development';
  const cookieToken = request.cookies.get('admin_token')?.value;
  const bearerToken = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];

  if (!bypassAuth) {
    const tokens = [...new Set([cookieToken, bearerToken].filter((value): value is string => Boolean(value)))];
    if (tokens.length === 0) {
      return NextResponse.json({ error: 'Admin authentication required. Please refresh your admin session and try again.' }, { status: 401 });
    }

    const secret = new TextEncoder().encode(getAdminJwtSecret());
    let hasInactiveToken = false;
    let authenticated = false;
    for (const token of tokens) {
      try {
        const { payload } = await jwtVerify(token, secret);
        if (payload.isActive === true) {
          authenticated = true;
          break;
        }
        hasInactiveToken = true;
      } catch {
        // A stale cookie may coexist briefly with the refreshed localStorage token.
      }
    }

    if (!authenticated) {
      return NextResponse.json(
        { error: hasInactiveToken ? 'Active admin authentication required.' : 'Admin session expired. Refresh the page and try again.' },
        { status: hasInactiveToken ? 403 : 401 },
      );
    }
  }

  try {
    const body = await request.json();
    const path = typeof body.path === 'string' ? body.path.trim() : '';
    const contentType = typeof body.contentType === 'string' ? body.contentType : '';
    const size = Number(body.size);

    if (!isValidStoragePath(path)) {
      return NextResponse.json({ error: 'A valid product image path is required.' }, { status: 400 });
    }
    if (!ALLOWED_TYPES.has(contentType)) {
      return NextResponse.json({ error: `Image type ${contentType || '(unknown)'} is not supported.` }, { status: 400 });
    }
    if (!Number.isFinite(size) || size <= 0 || size > MAX_FILE_SIZE) {
      return NextResponse.json({ error: 'Images must be smaller than 10 MB.' }, { status: 400 });
    }

    const { data, error } = await supabaseAdmin.storage
      .from('product-images')
      .createSignedUploadUrl(path, { upsert: true });

    if (error || !data) {
      return NextResponse.json({ error: error?.message || 'Could not prepare image upload.' }, { status: 500 });
    }

    return NextResponse.json({
      path: data.path,
      signedUrl: data.signedUrl,
      url: productImageProxyUrl(data.path),
    });
  } catch (error) {
    console.error('Signed product image upload setup failed:', error);
    const message = error instanceof Error ? error.message : 'Unexpected storage service error.';
    return NextResponse.json({ error: `Could not prepare image upload: ${message}` }, { status: 500 });
  }
}
