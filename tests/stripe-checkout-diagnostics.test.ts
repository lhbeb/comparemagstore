import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stripeCheckoutDiagnostic } from '../src/lib/stripe/clientDiagnostics';

test('caught Stripe failures record the failing step without secrets or customer details', () => {
  const previousWindow = globalThis.window;
  const previousFetch = globalThis.fetch;
  const calls: Array<Record<string, any>> = [];
  (globalThis as any).window = { location: { origin: 'https://www.comparemag.com', pathname: '/checkout', search: '?client_secret=private' } };
  globalThis.fetch = ((_url: string, options: RequestInit) => {
    calls.push(JSON.parse(String(options.body)));
    return Promise.resolve(new Response('{}'));
  }) as typeof fetch;
  try {
    stripeCheckoutDiagnostic('confirmation', {
      code: 'paymentFailed',
      message: 'Error cs_live_fixture_secret_doNotLog pk_live_private rk_test_private sk_test_private person@example.com 4242 4242 4242 4242',
      billingAddress: { line1: 'Private address' },
    }, 'cs_live_fixture');
    assert.equal(calls.length, 1);
    const payload = calls[0];
    assert.equal(payload.extra.stage, 'confirmation');
    assert.equal(payload.extra.code, 'paymentFailed');
    assert.equal(payload.extra.sessionId, 'cs_live_fixture');
    assert.equal(payload.url, 'https://www.comparemag.com/checkout');
    const serialized = JSON.stringify(payload);
    for (const value of ['doNotLog', 'pk_live_private', 'rk_test_private', 'sk_test_private', 'person@example.com', '4242', 'Private address', 'client_secret']) {
      assert.equal(serialized.includes(value), false, value);
    }
    stripeCheckoutDiagnostic('shipping_refresh', new Error('Shipping refresh failed'), 'cs_live_fixture_secret_private');
    assert.equal(calls[1].extra.sessionId, null);
  } finally {
    (globalThis as any).window = previousWindow;
    globalThis.fetch = previousFetch;
  }
});

test('diagnostic delivery failure never interrupts a buyer retry', async () => {
  const previousWindow = globalThis.window;
  const previousFetch = globalThis.fetch;
  (globalThis as any).window = { location: { origin: 'https://www.comparemag.com', pathname: '/checkout' } };
  globalThis.fetch = (() => Promise.reject(new Error('offline'))) as typeof fetch;
  try {
    assert.doesNotThrow(() => stripeCheckoutDiagnostic('configuration', new Error('Payment unavailable')));
    await new Promise(resolve => setImmediate(resolve));
  } finally {
    (globalThis as any).window = previousWindow;
    globalThis.fetch = previousFetch;
  }
});
