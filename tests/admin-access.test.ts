import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SignJWT } from 'jose';
import { NextRequest } from 'next/server';
import { adminHome, canAccessAdminPath, isStripeCheckerAdmin, isStripeOperator, STRIPE_OPERATOR_PERMISSIONS } from '../src/lib/admin/access';
import { authorizeAdminApi, checkStripeOperatorRequest } from '../src/lib/admin/middlewareAccess';

const email = 'amine@comparemag.com';
const claims = { id: '11111111-1111-4111-a111-111111111111', email, role: 'REGULAR_ADMIN', isActive: true };

test('restricted identity and landing page are deterministic', () => {
  assert.equal(isStripeOperator(' AMINE@COMPAREMAG.COM '), true);
  assert.equal(isStripeOperator('another@comparemag.com'), false);
  assert.equal(adminHome(email), '/admin/orders');
  assert.equal(STRIPE_OPERATOR_PERMISSIONS.includes('products.edit'), false);
  assert.equal(STRIPE_OPERATOR_PERMISSIONS.includes('analytics.view'), false);
});

test('Stripe checker is restricted to the named operator', () => {
  assert.equal(isStripeCheckerAdmin(' MEHDI@COMPAREMAG.COM '), true);
  assert.equal(isStripeCheckerAdmin('amine@comparemag.com'), false);
  assert.equal(canAccessAdminPath('mehdi@comparemag.com', '/admin/stripe-checker'), true);
  assert.equal(canAccessAdminPath('amine@comparemag.com', '/admin/stripe-checker'), false);
  assert.equal(canAccessAdminPath('owner@example.com', '/api/admin/stripe-checker'), false);
});

test('only the requested sections and methods are delegated', () => {
  for (const pathname of ['/admin/orders', '/admin/products', '/admin/payment-settings', '/admin/promo-banner', '/api/admin/products', '/api/admin/orders', '/api/admin/orders/count', '/api/admin/orders/export']) {
    assert.equal(canAccessAdminPath(email, pathname), true, pathname);
  }
  for (const pathname of ['/api/admin/payment-settings', '/api/admin/site-settings/clearance-banner', '/api/admin/orders/retry-emails']) {
    assert.equal(canAccessAdminPath(email, pathname, 'POST'), true, pathname);
  }
  for (const pathname of ['/admin/analytics', '/admin/sellers', '/admin/mail-project', '/admin/scripts', '/admin/stripe-checker', '/admin/products/new', '/admin/products/example/edit', '/api/admin/scripts/run', '/api/admin/stripe-checker', '/api/admin/products/bulk-export', '/api/admin/products/export-affiliate-json', '/api/admin/debug-auth', '/api/shopify/export-csv']) {
    for (const method of ['GET', 'POST', 'DELETE']) assert.equal(canAccessAdminPath(email, pathname, method), false, `${method} ${pathname}`);
  }
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) assert.equal(canAccessAdminPath(email, '/api/admin/products', method), false);
  for (const action of ['feature', 'checkout', 'images', 'download']) {
    for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) assert.equal(canAccessAdminPath(email, `/api/admin/products/example/${action}`, method), false);
  }
  assert.equal(canAccessAdminPath(email, '/api/admin/orders/bulk-delete', 'POST'), false);
  assert.equal(canAccessAdminPath(email, `/api/admin/orders/${claims.id}/mark-converted`, 'POST'), false);
  assert.equal(canAccessAdminPath('owner@example.com', '/admin/analytics'), true);
});

test('admin APIs verify tokens, ignore spoofed role cookies, and fail closed on account revocation', async () => {
  process.env.JWT_SECRET = 'admin-access-unit-test-secret';
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://unit-test.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'unit-test-key';
  const originalFetch = global.fetch;
  let active = true;
  global.fetch = async input => {
    const url = new URL(String(input));
    assert.equal(url.pathname, '/rest/v1/admin_roles');
    assert.equal(url.searchParams.get('email'), `eq.${email}`);
    assert.equal(url.searchParams.get('role'), 'eq.REGULAR_ADMIN');
    assert.equal(url.searchParams.get('is_active'), 'eq.true');
    return Response.json(active ? [{ id: claims.id }] : []);
  };
  try {
    assert.equal((await authorizeAdminApi(new NextRequest('https://comparemag.com/api/admin/orders'))).status, 401);
    assert.equal((await authorizeAdminApi(new NextRequest('https://comparemag.com/api/admin/products', {
      headers: { cookie: 'admin_role=SUPER_ADMIN; admin_email=owner@example.com; admin_token=invalid' },
    }))).status, 401);
    const token = await new SignJWT({ ...claims, role: 'SUPER_ADMIN' }).setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime('1h').sign(new TextEncoder().encode(process.env.JWT_SECRET));
    const request = (pathname: string, method = 'GET') => new NextRequest(`https://comparemag.com${pathname}`, {
      method, headers: { authorization: `Bearer ${token}`, cookie: 'admin_role=SUPER_ADMIN; admin_email=owner@example.com' },
    });
    assert.equal((await authorizeAdminApi(request('/api/admin/products', 'POST'))).status, 403);
    assert.equal((await authorizeAdminApi(request('/api/admin/products/bulk-export'))).status, 403);
    assert.equal((await authorizeAdminApi(request('/api/shopify/export-csv'))).status, 403);
    assert.equal((await authorizeAdminApi(request('/api/admin/orders/count'))).status, 200);
    assert.equal((await authorizeAdminApi(request('/api/admin/payment-settings', 'POST'))).status, 200);
    assert.equal((await checkStripeOperatorRequest(request('/admin/analytics'), claims))?.headers.get('location'), 'https://comparemag.com/admin/orders');
    active = false;
    assert.equal((await authorizeAdminApi(request('/api/admin/orders/count'))).status, 401);
    global.fetch = async () => { throw new Error('Unavailable'); };
    assert.equal((await authorizeAdminApi(request('/api/admin/orders/count'))).status, 401);
  } finally { global.fetch = originalFetch; }
});
