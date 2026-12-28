import assert from 'node:assert/strict';
import { test } from 'node:test';
import type Stripe from 'stripe';
import { savedHostedDelivery, saveHostedCheckoutDetails } from '../src/lib/stripe/hostedCheckout';
import { hostedPaymentReference } from '../src/lib/stripe/hostedReference';

const shippingData = {
  fullName: 'Delivery Recipient', email: 'recipient@example.invalid', countryCode: 'US',
  streetAddress: '123 Test Street', addressLine2: 'Suite 12', city: 'Phoenix', state: 'Arizona', zipCode: '85001',
};

test('hosted checkout uses the saved delivery recipient and preserves the apartment number', () => {
  assert.deepEqual(savedHostedDelivery({ shippingData }), {
    email: shippingData.email,
    shipping: { name: shippingData.fullName, address: {
      line1: '123 Test Street', line2: 'Suite 12', city: 'Phoenix', state: 'AZ', postal_code: '85001', country: 'US',
    } },
  });
  assert.equal(savedHostedDelivery({ source: 'cart-drawer' }), null);
});

test('a hosted payment with different cardholder details keeps the storefront delivery address', async t => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://fixture.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'fixture';
  const order = {
    id: '11111111-1111-4111-8111-111111111111', checkout_flow: 'stripe-hosted',
    stripe_checkout_session_id: 'cs_test_fixture', full_order_data: { shippingData },
  };
  const requests: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    assert.equal(new URL(request.url).hostname, 'fixture.invalid');
    requests.push(request.method);
    return Response.json([order]);
  });
  const reference = hostedPaymentReference(order.id);
  const session = {
    id: order.stripe_checkout_session_id, metadata: { payment_reference: reference }, client_reference_id: reference,
    customer_details: { name: 'Cardholder', email: 'billing@example.invalid', address: { line1: '999 Billing Road' } },
  } as Stripe.Checkout.Session;
  assert.equal(await saveHostedCheckoutDetails(session), true);
  assert.deepEqual(requests, ['GET']);
});
