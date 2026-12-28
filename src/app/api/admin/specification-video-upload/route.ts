import { getAdminJwtSecret } from '@/lib/admin/sessionSecret';
import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { jwtVerify } from 'jose';
import { supabaseAdmin } from '@/lib/supabase/server';
import { productImageProxyUrl } from '@/lib/productImageUrls';

export async function POST(request: NextRequest) {
  const { shouldBypassAuth } = await import('@/lib/supabase/auth');
  const bypassAuth = shouldBypassAuth() && process.env.NODE_ENV === 'development';
  const token = request.cookies.get('admin_token')?.value;

  if (!bypassAuth) {
    if (!token) return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });

    try {
      const secret = new TextEncoder().encode(getAdminJwtSecret());
      const { payload } = await jwtVerify(token, secret);
      if (payload.isActive !== true) {
        return NextResponse.json({ error: 'Active admin authentication required.' }, { status: 403 });
      }
    } catch {
      return NextResponse.json({ error: 'Invalid admin session.' }, { status: 401 });
    }
  }

  try {
    const body = await request.json();
    const productSlug = typeof body.productSlug === 'string' ? body.productSlug.trim() : '';
    if (!/^[a-z0-9_-]{1,160}$/i.test(productSlug)) {
      return NextResponse.json({ error: 'A valid product URL is required.' }, { status: 400 });
    }

    const path = `${productSlug}/specifications/video-${randomUUID()}.mp4`;
    const { data, error } = await supabaseAdmin.storage
      .from('product-images')
      .createSignedUploadUrl(path);

    if (error || !data) {
      return NextResponse.json({ error: error?.message || 'Could not prepare video upload.' }, { status: 500 });
    }

    return NextResponse.json({
      path: data.path,
      token: data.token,
      url: productImageProxyUrl(data.path),
    });
  } catch (error) {
    console.error('Specification video upload setup failed:', error);
    return NextResponse.json({ error: 'Could not prepare video upload.' }, { status: 500 });
  }
}
