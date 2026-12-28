import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveMakeSession } from '../src/lib/make/checkoutResponse';

const session = { url: 'https://checkout.stripe.com/c/pay/cs_test_example', sessionId: 'cs_test_example' };

test('returns the session relayed from Make', async () => {
  const result = await resolveMakeSession(
    async () => Response.json({ payment_page_url: session.url, session_id: session.sessionId }),
    async () => assert.fail('a valid response should skip recovery'),
  );
  assert.deepEqual(result, session);
});

for (const [name, request] of Object.entries({
  acknowledgement: async () => new Response('Accepted'),
  empty: async () => new Response(''),
  invalidUrl: async () => Response.json({ url: 'invalid', sessionId: session.sessionId }),
  upstreamError: async () => new Response('Scenario failed', { status: 500 }),
  disconnect: async () => { throw new TypeError('fetch failed'); },
})) {
  test(`recovers the linked session after ${name}`, async () => {
    assert.deepEqual(await resolveMakeSession(request, async () => session), session);
    await assert.rejects(resolveMakeSession(request, async () => null), /Make checkout/);
  });
}
