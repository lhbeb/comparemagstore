import { createHash, createHmac } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getOrderById } from '@/lib/supabase/orders';
import { getProductBySlug } from '@/lib/supabase/products';
import { getSquareCheckoutControl, getSquareCredentials } from '@/lib/square/config';
import { makeSquareBrowserReturnUrl } from '@/lib/make/browserReturn';
import { normalizeShippingData } from '@/lib/shipping';
import type { ShippingData } from '@/lib/shipping';
import { supabaseAdmin } from '@/lib/supabase/server';

export const runtime = 'nodejs';

function returnToken(orderId: string) {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error('Square receipt signing is not configured.');
  return createHmac('sha256', secret).update(`comparemag-square-return:${orderId}`).digest('hex');
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const orderId = String(body.orderId || '');
    if (!/^[0-9a-f-]{36}$/i.test(orderId)) return NextResponse.json({ error: 'Invalid order.' }, { status: 400 });

    const control = await getSquareCheckoutControl();
    if (!control.enabled) return NextResponse.json({ error: 'Square checkout is currently unavailable.' }, { status: 503 });
    const credentials = await getSquareCredentials(control.mode);
    if (!credentials?.accessToken || !credentials.locationId || !credentials.accountLinkId || !control.makeWebhookUrl) {
      return NextResponse.json({ error: 'Square checkout is not fully configured.' }, { status: 503 });
    }
    const order = await getOrderById(orderId);
    if (!order || order.checkout_flow !== 'square-checkout' || !['pending_payment', 'pending'].includes(String(order.status)) || order.paid_at) {
      return NextResponse.json({ error: 'This order is not eligible for Square checkout.' }, { status: 409 });
    }
    const product = await getProductBySlug(order.product_slug);
    if (!product || product.checkoutFlow !== 'square-checkout' || product.inStock === false || product.published === false) {
      return NextResponse.json({ error: 'This product is not available for Square checkout.' }, { status: 409 });
    }
    const fullOrderData = order.full_order_data || {};
    const quantity = Number(fullOrderData?.product?.quantity || 1);
    const unitPrice = Number(product.price);
    const total = Math.round(unitPrice * quantity * 100);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99 || !Number.isFinite(unitPrice) || unitPrice <= 0 || total !== Math.round(Number(order.product_price) * 100)) {
      return NextResponse.json({ error: 'The saved order total does not match the current product price. Please start a new checkout.' }, { status: 409 });
    }
    if (String(product.currency || 'USD').toUpperCase() !== 'USD') return NextResponse.json({ error: 'Square checkout currently supports USD products only.' }, { status: 400 });

    const submittedAddress = normalizeShippingData(body.shippingData || {});
    const savedAddress = fullOrderData?.shippingData || {};
    const addressKeys: Array<keyof ShippingData> = ['fullName', 'email', 'streetAddress', 'addressLine2', 'city', 'state', 'zipCode', 'country', 'countryCode'];
    for (const key of addressKeys) {
      if (String(submittedAddress[key] || '').trim().toLowerCase() !== String(savedAddress[key] || '').trim().toLowerCase()) {
        return NextResponse.json({ error: 'Delivery details changed. Please submit your order again.' }, { status: 409 });
      }
    }

    const paymentReference = `PAY-${createHash('sha256').update(orderId).digest('hex').slice(0, 20)}`;
    const customerNameParts = String(order.customer_name || fullOrderData?.shippingData?.fullName || '').trim().split(/\s+/).filter(Boolean);
    const token = returnToken(orderId);
    // Square only receives the Make webhook URL. Make redirects the browser to
    // CompareMag's thank-you page after Square completes checkout.
    const redirectUrl = makeSquareBrowserReturnUrl(orderId, token);
    const invoiceDate = new Intl.DateTimeFormat('en-GB', {
      day: '2-digit', month: 'short', timeZone: 'America/New_York',
    }).format(new Date()).replace(' ', '/');
    const invoiceName = `${String(order.customer_name || 'Customer').trim().slice(0, 100)} - Invoice`;
    const requestBody = {
      idempotency_key: `tk-sq-${orderId}`,
      order: {
        location_id: credentials.locationId,
        reference_id: paymentReference,
        line_items: [{
          name: invoiceName.slice(0, 255),
          quantity: String(quantity),
          base_price_money: { amount: Math.round(unitPrice * 100), currency: 'USD' },
        }],
        metadata: {
          order_id: orderId,
          payment_reference: paymentReference,
          customer_name: String(order.customer_name).slice(0, 100),
          invoice_ref: paymentReference,
          order_date: invoiceDate,
        },
      },
      checkout_options: { redirect_url: redirectUrl, ask_for_shipping_address: true, enable_coupon: false },
      pre_populated_data: {
        buyer_email: order.customer_email,
        buyer_address: {
          ...(customerNameParts[0] ? { first_name: customerNameParts[0] } : {}),
          ...(customerNameParts.length > 1 ? { last_name: customerNameParts.slice(1).join(' ') } : {}),
          address_line_1: order.shipping_address,
          ...(fullOrderData?.shippingData?.addressLine2 ? { address_line_2: fullOrderData.shippingData.addressLine2 } : {}),
          locality: order.shipping_city,
          administrative_district_level_1: order.shipping_state,
          postal_code: order.shipping_zip,
          country: fullOrderData?.shippingData?.countryCode || 'US',
        },
      },
    };

    const { data: accountAssigned, error: accountAssignError } = await supabaseAdmin.rpc('link_square_account_to_order', {
      p_order_id: orderId,
      p_mode: control.mode,
    });
    if (accountAssignError || accountAssigned !== true) {
      console.error('[Square Checkout] Could not link order to the active Square account:', accountAssignError?.message);
      return NextResponse.json({ error: 'This order could not be linked to the active Square account. Please start checkout again.' }, { status: 409 });
    }

    const { data: ticket, error: stageError } = await supabaseAdmin.rpc('stage_comparemag_make_square_checkout', {
      p_order_id: orderId,
      p_mode: control.mode,
      p_request_body: requestBody,
      p_amount_cents: total,
      p_currency: 'USD',
      p_payment_reference: paymentReference,
      p_return_token_hash: createHash('sha256').update(token).digest('hex'),
    });
    if (stageError || !ticket) {
      console.error('[Square Checkout] Could not stage Make request:', stageError?.message);
      return NextResponse.json({ error: 'We could not initialize Square checkout. Please try again.' }, { status: 503 });
    }

    const makeResponse = await fetch(control.makeWebhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'square-checkout', ticket }),
      cache: 'no-store',
      signal: AbortSignal.timeout(25000),
    });
    const result = await makeResponse.json().catch(() => ({}));
    const url = String(result.checkout_url || result.url || '');
    const allowed = /^https:\/\/(sandbox\.square\.link|square\.link|checkout\.square\.site)\//i.test(url);
    if (!makeResponse.ok || !allowed) {
      console.error('[Square Checkout] Make scenario did not return a Square hosted URL:', { status: makeResponse.status });
      return NextResponse.json({ error: 'We could not open the secure Square payment page. Please try again.' }, { status: 502 });
    }
    return NextResponse.json({ url }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[Square Checkout] Initialization failed:', error instanceof Error ? error.message : 'Unknown error');
    return NextResponse.json({ error: error instanceof Error && error.name === 'TimeoutError' ? 'Square is taking too long to respond. Please retry.' : 'We could not initialize Square checkout. Please try again.' }, { status: 500 });
  }
}
