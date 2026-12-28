import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/server';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export async function POST(request: NextRequest) {
  const origin = request.headers.get('origin');
  if (origin) {
    try {
      if (new URL(origin).host !== new URL(request.url).host) {
        return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
      }
    } catch {
      return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
    }
  }

  const contentLength = Number(request.headers.get('content-length') || 0);
  if (contentLength > 2048) {
    return NextResponse.json({ error: 'Request is too large.' }, { status: 413 });
  }

  try {
    const body = await request.json();
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const productSlug = typeof body.productSlug === 'string' ? body.productSlug.trim().toLowerCase() : '';

    if (email.length > 254 || !EMAIL_PATTERN.test(email) || !SLUG_PATTERN.test(productSlug)) {
      return NextResponse.json({ error: 'A valid email and product are required.' }, { status: 400 });
    }

    const { data: product, error: productError } = await supabaseAdmin
      .from('products')
      .select('slug, title, price, currency, checkout_flow')
      .eq('slug', productSlug)
      .maybeSingle();

    if (productError) {
      console.error('[Checkout Lead] Product lookup failed:', productError.message);
      return NextResponse.json({ error: 'Checkout email capture is temporarily unavailable.' }, { status: 503 });
    }
    if (!product || (product.checkout_flow && product.checkout_flow !== 'buymeacoffee')) {
      return NextResponse.json({ error: 'This product is not available for this checkout.' }, { status: 404 });
    }

    const now = new Date().toISOString();
    const { error: saveError } = await supabaseAdmin
      .from('checkout_email_leads')
      .upsert({
        customer_email: email,
        product_slug: product.slug,
        product_title: product.title,
        product_price: Number(product.price),
        currency: product.currency || 'USD',
        status: 'captured',
        order_id: null,
        last_captured_at: now,
        updated_at: now,
      }, { onConflict: 'customer_email,product_slug' });

    if (saveError) {
      console.error('[Checkout Lead] Save failed:', saveError.message);
      return NextResponse.json({ error: 'Checkout email capture is temporarily unavailable.' }, { status: 503 });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[Checkout Lead] Invalid request:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Unable to save checkout email.' }, { status: 400 });
  }
}
