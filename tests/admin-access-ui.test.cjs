const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createServer } = require('node:http');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const path = require('node:path');
const os = require('node:os');
const bcrypt = require('bcryptjs');
const { chromium } = require('playwright');

test('restricted admin has scoped orders, read-only products and the two permitted settings pages', { timeout: 240000 }, async () => {
  const account = {
    id: '11111111-1111-4111-a111-111111111111', email: 'amine@comparemag.com', role: 'REGULAR_ADMIN',
    is_active: true, password_hash: await bcrypt.hash('fixture-password', 4), metadata: {},
  };
  const products = Array.from({ length: 25 }, (_, index) => ({
    id: `product-${index}`, slug: `product-${index}`, title: `Product ${index}`, price: 100, currency: 'USD',
    images: ['/icon.png'], category: 'Electronics', condition: 'New', in_stock: true,
    meta: { published: true, gmc_enabled: true }, checkout_flow: 'buymeacoffee', checkout_link: 'private-checkout-link',
  }));
  const orders = ['stripe', 'stripe', 'stripe-hosted', 'buymeacoffee', 'shopify', null].map((flow, index) => ({
    id: `22222222-2222-4222-a222-${String(index).padStart(12, '0')}`, checkout_flow: flow,
    product_slug: 'product-0', product_title: `${flow || 'Legacy'} order`, product_price: 100,
    customer_name: 'Fixture Buyer', customer_email: `buyer${index}@example.invalid`, shipping_address: '123 Test Street',
    shipping_city: 'Phoenix', shipping_state: 'Arizona', shipping_zip: '85001',
    created_at: '2026-10-22T12:00:00Z', status: index === 1 ? 'pending_payment' : 'paid',
    is_converted: index !== 1, email_sent: true, full_order_data: { product: { currency: 'USD' } },
  }));
  let bannerEnabled = true;
  let paymentWrites = 0;
  const requests = [];
  const mock = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://fixture.invalid');
      requests.push({ method: req.method, pathname: url.pathname, params: Object.fromEntries(url.searchParams) });
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
      let rows = [];
      if (url.pathname === '/rest/v1/admin_roles') rows = account.is_active ? [account] : [];
      else if (url.pathname === '/rest/v1/orders') rows = orders.filter(order =>
        (!url.searchParams.has('checkout_flow') || url.searchParams.get('checkout_flow') === `eq.${order.checkout_flow}`) &&
        (!url.searchParams.has('id') || url.searchParams.get('id') === `eq.${order.id}`) &&
        (!url.searchParams.has('email_sent') || url.searchParams.get('email_sent') === `eq.${order.email_sent}`));
      else if (url.pathname === '/rest/v1/products') rows = products;
      else if (url.pathname === '/rest/v1/site_settings') {
        if (req.method === 'POST') bannerEnabled = body.enabled;
        rows = [{ enabled: bannerEnabled }];
      } else if (url.pathname === '/rest/v1/payment_settings') {
        if (['POST', 'PATCH'].includes(req.method)) paymentWrites++;
        rows = [{ id: 'settings-1', publishable_key: 'pk_test_fixture', secret_key: 'sk_test_fixture', mode: 'test', is_active: true }];
      }
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Range', `0-${Math.max(0, rows.length - 1)}/${rows.length}`);
      const result = req.headers.accept?.includes('application/vnd.pgrst.object+json') ? rows[0] || null : rows;
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify(result));
    } catch { res.writeHead(500).end('{}'); }
  });
  await new Promise(resolve => mock.listen(0, '127.0.0.1', resolve));
  const socket = createServer();
  await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  const base = `http://localhost:${port}`;
  const runtimeEnv = {
    ...process.env, NODE_ENV: 'production', JWT_SECRET: 'restricted-admin-ui-fixture-secret',
    NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${mock.address().port}`, SUPABASE_SERVICE_ROLE_KEY: 'fixture-key',
  };
  // NEXT_PUBLIC variables are compiled into Next bundles, so build against the isolated mock too.
  const build = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'build'], {
    cwd: process.cwd(), windowsHide: true, env: runtimeEnv, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let buildLogs = '';
  build.stdout.on('data', chunk => { buildLogs += chunk; });
  build.stderr.on('data', chunk => { buildLogs += chunk; });
  const [buildExit] = await once(build, 'exit');
  if (buildExit !== 0) {
    await new Promise(resolve => mock.close(resolve));
    throw new Error(`Fixture build failed: ${buildLogs.slice(-4000)}`);
  }
  const child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(port), '-H', '127.0.0.1'], {
    cwd: process.cwd(), windowsHide: true, env: runtimeEnv, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  child.stdout.on('data', chunk => { logs += chunk; });
  child.stderr.on('data', chunk => { logs += chunk; });
  let browser;
  try {
    for (let attempt = 0; ; attempt++) {
      try { if ((await fetch(`${base}/admin/login`)).ok) break; } catch {}
      if (attempt > 100) throw new Error(`Preview server did not start: ${logs.slice(-3000)}`);
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const login = await context.request.post(`${base}/api/admin/login`, { data: { username: account.email, password: 'fixture-password' } });
    assert.equal(login.status(), 200);
    const data = await login.json();
    assert.equal(data.redirectTo, '/admin/orders');
    // Production secure cookies need HTTPS; explicitly install the fixture token for this HTTP-only preview.
    await context.addCookies([{ name: 'admin_token', value: data.token, url: base }, { name: 'admin_role', value: 'SUPER_ADMIN', url: base }]);
    await context.addInitScript(token => localStorage.setItem('admin_token', token), data.token);
    const list = await (await context.request.get(`${base}/api/admin/orders`)).json();
    assert.equal(list.length, 2);
    assert.ok(list.every(order => order.checkout_flow === 'stripe'));
    assert.equal((await (await context.request.get(`${base}/api/admin/orders/count`)).json()).count, 2);
    const csv = await (await context.request.get(`${base}/api/admin/orders/export?checkout_flow=buymeacoffee`)).text();
    assert.ok(!csv.includes('buymeacoffee') && !csv.includes('stripe-hosted') && !csv.includes('shopify'));
    const previews = await (await context.request.get(`${base}/api/admin/products`)).json();
    assert.equal(previews.length, 25);
    assert.equal(previews[0].checkoutLink, undefined);
    assert.equal(previews[0].meta, undefined);

    for (const [method, pathname] of [
      ['post', '/api/admin/products'], ['delete', '/api/admin/products/product-0'],
      ['post', '/api/admin/products/bulk-import'], ['get', '/api/admin/products/bulk-export'],
      ['post', '/api/admin/products/bulk-gmc'], ['post', '/api/admin/products/product-0/feature'],
      ['post', '/api/admin/products/product-0/checkout'], ['post', '/api/admin/scripts/run'],
      ['get', '/api/admin/debug-auth'], ['get', '/api/admin/stripe-checker'], ['get', '/api/shopify/export-csv'],
      ['post', '/api/admin/orders/bulk-delete'],
    ]) {
      const response = await context.request[method](`${base}${pathname}`, { data: {} });
      assert.equal(response.status(), 403, pathname);
    }
    const legacyRetry = await context.request.post(`${base}/api/admin/orders/${orders[3].id}/retry-email`);
    assert.equal(legacyRetry.status(), 404);
    assert.equal((await context.request.get(`${base}/api/admin/orders/retry-emails`)).status(), 200);
    const paymentSave = await context.request.post(`${base}/api/admin/payment-settings`, {
      data: { provider: 'stripe', publishableKey: 'pk_test_fixture', secretKey: 'sk_test_fixture', mode: 'test' },
    });
    assert.equal(paymentSave.status(), 200);
    assert.equal(paymentWrites, 1);

    const page = await context.newPage();
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== base) return route.abort();
      // Keep the HTTP preview cookie intact; the real refresh correctly sets Secure cookies in production.
      if (url.pathname === '/api/admin/refresh') return route.fulfill({ json: { token: data.token, user: { email: account.email, role: account.role } } });
      return route.continue();
    });
    await page.goto(`${base}/admin/orders`);
    await page.getByText('2 embedded Stripe orders / $100.00 paid revenue').waitFor();
    assert.equal(await page.getByRole('link', { name: /Analytics|Sellers|Mail Project|Scripts|Add Product|Bulk Import/ }).count(), 0);
    await page.screenshot({ path: path.join(os.tmpdir(), 'comparemag-restricted-orders-desktop.png'), fullPage: true });
    await page.goto(`${base}/admin/analytics`);
    assert.equal(new URL(page.url()).pathname, '/admin/orders');
    await page.goto(`${base}/admin/products/new`);
    assert.equal(new URL(page.url()).pathname, '/admin/orders');
    await page.goto(`${base}/admin/products`);
    await page.getByRole('link', { name: 'View Product 0', exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: /Delete|Export|Import|GMC|Feature|Stock/ }).count(), 0);
    assert.equal(await page.getByRole('link', { name: /Edit|Add Product|Bulk Import/ }).count(), 0);
    await page.getByRole('button', { name: 'Next page', exact: true }).click();
    await page.getByRole('link', { name: 'View Product 24', exact: true }).waitFor();
    await page.screenshot({ path: path.join(os.tmpdir(), 'comparemag-restricted-products-desktop.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 850 });
    await page.locator('aside').evaluate(async node => { await Promise.all(node.getAnimations().map(animation => animation.finished)); });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
    await page.screenshot({ path: path.join(os.tmpdir(), 'comparemag-restricted-products-mobile.png'), fullPage: true });
    await page.goto(`${base}/admin/promo-banner`);
    const bannerSwitch = page.getByRole('switch', { name: 'Show stock-clearance banner' });
    await bannerSwitch.click();
    await page.getByRole('status').filter({ hasText: 'Clearance banner is off.' }).waitFor();
    assert.equal(bannerEnabled, false);
    await page.goto(`${base}/admin/payment-settings`);
    await page.getByRole('heading', { name: /Payment Settings/ }).waitFor();
    assert.equal(await page.getByText(/Access Denied/i).count(), 0);
    account.is_active = false;
    assert.equal((await context.request.get(`${base}/api/admin/orders/count`)).status(), 401);
    assert.ok(requests.filter(request => request.pathname === '/rest/v1/orders' && !request.params.id)
      .every(request => request.params.checkout_flow === 'eq.stripe'));
    assert.equal((await browser.newContext().then(anonymous => anonymous.request.get(`${base}/api/admin/orders`))).status(), 401);
    console.log('Verified scoped orders/count/export, denied writes/exports, desktop/mobile previews, settings controls and revocation.');
  } catch (error) {
    console.error('Fixture server diagnostics:', logs.slice(-9000));
    throw error;
  } finally {
    if (browser) await browser.close();
    child.kill();
    if (child.exitCode === null) await once(child, 'exit');
    await new Promise(resolve => mock.close(resolve));
  }
});
