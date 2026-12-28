const assert = require('node:assert/strict');
const { test } = require('node:test');
const { chromium } = require('playwright');
const path = require('node:path');
const os = require('node:os');

const base = process.env.CHECKOUT_TEST_URL || 'http://127.0.0.1:4026';

async function checkout(browser, width, flow = 'stripe', productOverrides = {}, options = {}) {
  const context = await browser.newContext({ viewport: { width, height: 950 } });
  const calls = { addresses: [], links: [], sessions: [], intents: [], documents: 0, errors: [] };
  const expirations = new Map();
  const product = {
    id: 'qa', slug: 'qa-product', title: 'Checkout test product', price: 100, currency: 'USD',
    images: ['/icon.png'], condition: 'New', checkoutFlow: flow, inStock: true,
    ...productOverrides,
  };
  await context.addInitScript(({ product }) => {
    localStorage.setItem('comparemag_cart', JSON.stringify({ product, quantity: 1, addedAt: new Date().toISOString() }));
    window.__stripeMounts = 0;
    window.__stripeActiveElements = 0;
    window.__stripeConfirmations = [];
    window.__stripeOptions = [];
    window.__stripeTotalReads = 0;
    // Isolate the checkout UI from Stripe and never submit a real payment.
    window.Stripe = function () {
      return {
        initCheckout(options) {
          window.__stripeOptions.push(options);
          let paymentElementOptions;
          let session = { id: 'cs_fixture', status: { type: 'open' }, total: { total: {
            get amount() { window.__stripeTotalReads++; return '$100.00'; },
          } } };
          const actions = {
            getSession() { return session; },
            async confirm(params) {
              if (!window.__stripeTotalReads) throw new Error('Stripe requires its session total to be displayed');
              if (params.returnUrl) throw new Error('Session already defines return_url; confirm must not supply returnUrl again');
              for (const field of ['name', 'email', 'address']) {
                if (paymentElementOptions?.fields?.billingDetails?.[field] !== 'never') {
                  throw new Error(`Stripe rejects duplicate billing collection for ${field}`);
                }
              }
              window.__stripeConfirmations.push({ ...params.billingAddress, email: params.email, returnUrl: params.returnUrl });
              return { type: 'error', error: { code: 'paymentFailed', message: window.__stripeConfirmError || 'Test payment not submitted' } };
            },
          };
          return {
            async loadActions() { return { type: 'success', actions }; },
            on(event, callback) {
              if (event === 'change') window.__expireStripeSession = () => {
                session = { ...session, status: { type: 'expired' } };
                callback(session);
              };
            },
            changeAppearance() {}, loadFonts() {},
            createPaymentElement(elementOptions) {
              paymentElementOptions = elementOptions;
              let mounted = false;
              const dispose = () => {
                if (mounted) window.__stripeActiveElements--;
                mounted = false;
              };
              return {
                mount(node) {
                  window.__stripeMounts++;
                  window.__stripeActiveElements++;
                  mounted = true;
                  node.dataset.stripeOptions = JSON.stringify({ clientSecret: options.clientSecret, ...options.elementsOptions });
                  node.textContent = 'Test payment element';
                },
                on(event, callback) { if (event === 'ready') queueMicrotask(callback); },
                off() {}, update() {}, destroy: dispose, unmount: dispose,
              };
            },
          };
        },
        elements(options) {
          window.__stripeOptions.push(options);
          return {
            create() {
              return {
                mount(node) {
                  window.__stripeMounts++;
                  node.dataset.stripeOptions = JSON.stringify(options);
                  node.textContent = 'Test payment element';
                },
                on() {}, off() {}, update() {}, destroy() {}, unmount() {},
              };
            }, update() {},
          };
        },
        createToken() {}, createPaymentMethod() {}, confirmCardPayment() {},
        _registerWrapper() {}, registerAppInfo() {},
        async confirmPayment(options) {
          window.__stripeConfirmations.push(options.confirmParams.payment_method_data.billing_details);
          return { error: { message: 'Test payment not submitted' } };
        },
      };
    };
  }, { product });
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== base) return route.abort();
    if (url.pathname === '/api/config/stripe') return options.stripeConfigFails
      ? route.fulfill({ status: 503, json: { error: 'Not configured' } })
      : route.fulfill({ json: { publishableKey: 'pk_test_fixture' } });
    if (url.pathname === '/api/create-payment-intent') {
      calls.intents.push(request.postDataJSON());
      return route.fulfill({ status: 500, json: { error: 'Standalone Intents must not be used.' } });
    }
    if (url.pathname === '/api/create-stripe-checkout') {
      if (options.intentFails) return route.fulfill({ status: 503, json: { error: 'Card payment could not load.' } });
      const body = request.postDataJSON();
      calls.sessions.push(body);
      if (body.orderId) calls.links.push(body);
      if (!expirations.has(body.checkoutId)) expirations.set(body.checkoutId, Math.floor(Date.now() / 1000) + (options.sessionLifetime || 1860));
      return route.fulfill({ json: {
        clientSecret: 'cs_fixture_secret_fixture', sessionId: 'cs_fixture', expiresAt: expirations.get(body.checkoutId),
      } });
    }
    if (url.pathname === '/api/send-shipping-email') {
      calls.addresses.push(request.postDataJSON());
      return route.fulfill({ json: {
        success: true, orderId: `11111111-1111-4111-a111-${String(calls.addresses.length).padStart(12, '0')}`,
      } });
    }
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: {} });
    return route.continue();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', error => calls.errors.push(error.message));
  page.on('request', request => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) calls.documents++;
  });
  await page.goto(`${base}/checkout`);
  const field = name => page.locator(`[name="${name}"]:visible`);
  return { page, context, calls, field };
}

test('saved Stripe address can be edited and saved again without resetting payment', async t => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const width of [320, 390, 768, 1440]) {
      await t.test(`${width}px address edit workflow`, async () => {
        const { page, context, calls, field } = await checkout(browser, width);
        try {
          const pay = page.getByRole('button', { name: 'Pay securely', exact: true }).filter({ visible: true });
          const save = page.getByRole('button', { name: 'Save delivery address', exact: true }).filter({ visible: true });
          await pay.waitFor();
          assert.equal(await pay.isDisabled(), true);
          const reminder = page.getByText('Confirm your delivery address first, then complete secure payment to reserve your order.', { exact: true }).filter({ visible: true });
          const reminderBox = await reminder.boundingBox();
          const paymentBox = await pay.locator('..').locator('[data-stripe-options]').boundingBox();
          if (width < 1024) {
            assert.ok(reminderBox.y + reminderBox.height <= paymentBox.y, 'Mobile address reminder must be above Stripe');
          } else {
            assert.ok(reminderBox.y >= paymentBox.y + paymentBox.height, 'Desktop reminder must remain below Stripe');
          }
          if (width === 390 && process.env.CHECKOUT_REMINDER_SCREENSHOT_PATH) {
            await pay.locator('..').screenshot({ path: process.env.CHECKOUT_REMINDER_SCREENSHOT_PATH });
          }
          const stripeOptions = await pay.locator('..').locator('[data-stripe-options]').evaluate(node => JSON.parse(node.dataset.stripeOptions));
          assert.equal(stripeOptions.clientSecret, 'cs_fixture_secret_fixture');
          const nativeFontSize = await field('streetAddress').evaluate(node => getComputedStyle(node).fontSize);
          if (width < 1024) {
            assert.equal(stripeOptions.appearance.variables.fontSizeBase, nativeFontSize);
            assert.equal(stripeOptions.appearance.variables.fontSizeSm, nativeFontSize);
            assert.equal(stripeOptions.appearance.rules['.Input'].fontSize, nativeFontSize);
            assert.equal(stripeOptions.appearance.rules['.Input'].padding, '16px');
            assert.equal(stripeOptions.appearance.rules['.Label'].fontSize, '14px');
            assert.equal(stripeOptions.appearance.rules['.RadioIcon'].width, '20px');
            assert.match(stripeOptions.appearance.variables.fontFamily, /DM Sans/);
            assert.match(stripeOptions.fonts[0].cssSrc, /family=DM\+Sans/);
          } else {
            assert.equal(stripeOptions.appearance.variables.fontFamily, 'Inter, system-ui, sans-serif');
            assert.equal(stripeOptions.appearance.rules, undefined);
            assert.equal(stripeOptions.fonts, undefined);
          }
          for (const [name, value] of Object.entries({
            email: 'qa@example.invalid', fullName: 'QA Buyer', streetAddress: '123 Test Street',
            city: 'Phoenix', state: 'Arizona', zipCode: '85001',
          })) await field(name).fill(value);
          const countryPicker = page.locator('button[aria-haspopup="listbox"]:visible');
          await countryPicker.click();
          const countries = countryPicker.locator('..').getByRole('option');
          assert.equal(await countries.count(), 1);
          assert.match(await countries.first().innerText(), /United States/);
          await countries.first().click();
          assert.equal(await field('state').inputValue(), 'Arizona');
          assert.equal(await field('zipCode').inputValue(), '85001');
          await save.click();
          const edit = page.getByRole('button', { name: 'Edit delivery address', exact: true }).filter({ visible: true });
          await edit.waitFor();
          assert.equal(await field('streetAddress').isDisabled(), true);
          for (const name of ['email', 'fullName', 'streetAddress', 'addressLine2', 'city', 'state', 'zipCode']) {
            assert.equal(await field(name).isDisabled(), true, `${name} must stay locked until Edit`);
          }
          const country = page.locator('button[aria-haspopup="listbox"]:visible');
          assert.equal(await country.isDisabled(), true);
          for (const control of [field('streetAddress'), country]) {
            const lockedStyle = await control.evaluate(element => ({
              background: getComputedStyle(element).backgroundColor,
              cursor: getComputedStyle(element).cursor,
            }));
            assert.equal(lockedStyle.background, 'rgb(243, 244, 246)');
            assert.equal(lockedStyle.cursor, 'not-allowed');
          }
          const lockedField = await field('streetAddress').boundingBox();
          await page.mouse.click(lockedField.x + 10, lockedField.y + 10);
          await page.keyboard.type('Must not edit');
          assert.equal(await field('streetAddress').inputValue(), '123 Test Street');
          if (width === 390 && process.env.CHECKOUT_SCREENSHOT_PATH) {
            await field('streetAddress').locator('xpath=ancestor::fieldset').screenshot({ path: process.env.CHECKOUT_SCREENSHOT_PATH });
          }
          assert.equal(await save.isDisabled(), true);
          assert.equal(await pay.isDisabled(), false);
          assert.equal(await reminder.count(), 0);
          const summary = page.getByLabel(/^Saved delivery address:/).filter({ visible: true });
          assert.match(await summary.getAttribute('title'), /123 Test Street.*Phoenix.*85001/);
          const row = await summary.evaluate(element => ({
            height: element.getBoundingClientRect().height, lineHeight: parseFloat(getComputedStyle(element).lineHeight),
          }));
          assert.equal(row.height, row.lineHeight);
          const notice = summary.locator('xpath=ancestor::*[@role="status"][1]');
          await page.evaluate(() => document.fonts.ready);
          const heading = notice.getByText('Address confirmed', { exact: true });
          // Read both rectangles in one frame; address confirmation can scroll
          // the viewport while separate protocol reads are in flight.
          const separateLines = await notice.evaluate(element => {
            const heading = Array.from(element.querySelectorAll('p')).find(node => node.textContent === 'Address confirmed');
            const address = element.querySelector('[aria-label^="Saved delivery address:"]');
            return heading.getBoundingClientRect().bottom <= address.getBoundingClientRect().top + 0.5;
          });
          assert.ok(separateLines, 'Confirmation title and address must occupy separate lines');
          assert.equal(await heading.locator('..').locator('svg').count(), 1);
          const summaryBox = await notice.boundingBox();
          if (width === 390 && process.env.CHECKOUT_CONFIRMED_SCREENSHOT_PATH) {
            await notice.screenshot({ path: process.env.CHECKOUT_CONFIRMED_SCREENSHOT_PATH });
          }
          const fieldsBox = await field('streetAddress').locator('xpath=ancestor::fieldset').boundingBox();
          if (width >= 1024) {
            assert.ok(summaryBox.y + summaryBox.height <= fieldsBox.y, 'Desktop summary belongs above the address fields');
          } else {
            assert.ok(summaryBox.y >= fieldsBox.y + fieldsBox.height, 'Mobile summary must remain below the address fields');
          }
          const mounts = await page.evaluate(() => window.__stripeMounts);

          await edit.click();
          await field('streetAddress').waitFor();
          await page.waitForFunction(() => document.activeElement?.getAttribute('name') === 'streetAddress');
          assert.equal(await field('streetAddress').isDisabled(), false);
          assert.equal(await country.isDisabled(), false);
          assert.notEqual(await field('streetAddress').evaluate(element => getComputedStyle(element).cursor), 'not-allowed');
          assert.equal(await save.isDisabled(), false);
          assert.equal(await pay.isDisabled(), true);
          assert.equal(await page.evaluate(() => window.__stripeMounts), mounts);
          assert.equal(await field('streetAddress').inputValue(), '123 Test Street');

          await field('streetAddress').fill('456 Updated Avenue');
          await save.click();
          await edit.waitFor();
          assert.match(await summary.getAttribute('title'), /456 Updated Avenue/);
          assert.equal(await field('streetAddress').isDisabled(), true);
          assert.equal(await pay.isDisabled(), false);
          await pay.click();
          await page.getByRole('alert').filter({ hasText: 'Test payment not submitted' }).first().waitFor();
          assert.equal(calls.addresses.length, 2);
          assert.equal(calls.links.length, 3);
          assert.equal(calls.addresses[1].shippingData.streetAddress, '456 Updated Avenue');
          assert.equal(calls.links[1].shippingData.streetAddress, '456 Updated Avenue');
          assert.equal(await page.evaluate(() => window.__stripeConfirmations[0].address.line1), '456 Updated Avenue');
          assert.equal(await page.evaluate(() => window.__stripeConfirmations[0].returnUrl), undefined);
          assert.ok(await page.evaluate(() => window.__stripeTotalReads > 0));
          assert.match(await pay.locator('..').innerText(), /Total\s+\$100\.00/);
          if (process.env.CHECKOUT_PAYMENT_SCREENSHOT_DIR && [390, 1440].includes(width)) {
            await pay.locator('..').screenshot({ path: path.join(process.env.CHECKOUT_PAYMENT_SCREENSHOT_DIR, `comparemag-stripe-payment-${width}.png`) });
          }
          assert.equal(calls.intents.length, 0);
          assert.equal(calls.documents, 1);
          assert.equal(await page.locator('form form').count(), 0);
          assert.deepEqual(calls.errors, []);
        } finally { await context.close(); }
      });
    }
    await t.test('non-US product markets and currencies still default delivery to US', async () => {
      const { page, context } = await checkout(browser, 390, 'stripe', { currency: 'EUR', meta: { targetMarket: 'eu' } });
      try {
        const country = page.locator('button[aria-haspopup="listbox"]:visible');
        await country.waitFor();
        assert.match(await country.innerText(), /United States/);
        assert.equal(await country.locator('..').locator('input[name="countryCode"]').inputValue(), 'US');
        await country.click();
        assert.equal(await country.locator('..').getByRole('option').count(), 1);
      } finally { await context.close(); }
    });
    await t.test('BMC address fields remain editable with no Stripe summary', async () => {
      const { page, context, field } = await checkout(browser, 390, 'buymeacoffee');
      try {
        await field('email').waitFor();
        assert.equal(await field('email').isDisabled(), false);
        assert.equal(await field('streetAddress').isDisabled(), false);
        assert.equal(await page.getByRole('button', { name: 'Edit delivery address', exact: true }).count(), 0);
        assert.equal(await page.getByRole('button', { name: 'Pay securely', exact: true }).count(), 0);
      } finally { await context.close(); }
    });
  } finally { await browser.close(); }
});

test('only one Stripe checkout mounts on mobile, desktop and after a viewport change', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const width of [390, 1440]) {
      const { page, context, calls, field } = await checkout(browser, width);
      try {
        const pay = page.getByRole('button', { name: 'Pay securely', exact: true });
        await pay.waitFor();
        assert.equal(await pay.count(), 1);
        assert.equal(await page.evaluate(() => window.__stripeActiveElements), 1);
        assert.equal(await page.evaluate(() => window.__stripeOptions.length), 1);
        await field('streetAddress').fill('123 Preserved Street');

        await page.setViewportSize({ width: width === 390 ? 1440 : 390, height: 950 });
        await page.waitForFunction(() => window.__stripeMounts === 2 && window.__stripeActiveElements === 1);
        await pay.waitFor();
        assert.equal(await pay.count(), 1);
        assert.equal(await page.locator('[data-stripe-options]').count(), 1);
        assert.equal(await field('streetAddress').inputValue(), '123 Preserved Street');
        assert.equal(calls.sessions.length, 1, 'Resizing must reuse the existing checkout session');
        assert.deepEqual(calls.errors, []);
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
});

test('Stripe confirmation errors remain visible and allow payment retry without losing the saved address', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const width of [390, 1440]) {
      const { page, context, calls, field } = await checkout(browser, width);
      try {
        const pay = page.getByRole('button', { name: 'Pay securely', exact: true });
        await pay.waitFor();
        for (const [name, value] of Object.entries({
          email: 'qa@example.invalid', fullName: 'QA Buyer', streetAddress: '123 Test Street',
          city: 'Phoenix', state: 'Arizona', zipCode: '85001',
        })) await field(name).fill(value);
        await page.getByRole('button', { name: 'Save delivery address', exact: true }).filter({ visible: true }).click();
        await page.getByRole('button', { name: 'Edit delivery address', exact: true }).filter({ visible: true }).waitFor();
        await page.evaluate(() => { window.__stripeConfirmError = 'Your card was declined. Please try another card.'; });
        await pay.click();
        const error = pay.locator('..').getByRole('alert').filter({ hasText: 'Your card was declined' });
        await error.waitFor();
        assert.equal(await pay.isEnabled(), true);
        assert.equal(await field('streetAddress').inputValue(), '123 Test Street');
        await pay.click();
        await page.waitForFunction(() => window.__stripeConfirmations.length === 2);
        assert.equal(await error.isVisible(), true);
        assert.equal(await pay.isEnabled(), true);
        assert.equal(calls.addresses.length, 1);
        assert.equal(await page.evaluate(() => window.__stripeActiveElements), 1);
        assert.deepEqual(calls.errors, []);
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
});

test('an expired embedded session disables Pay and restarts only on request, preserving the saved address', async () => {
  const browser = await chromium.launch({ headless: true });
  const { page, context, calls, field } = await checkout(browser, 390);
  try {
    const pay = page.getByRole('button', { name: 'Pay securely', exact: true }).filter({ visible: true });
    await pay.waitFor();
    for (const [name, value] of Object.entries({
      email: 'qa@example.invalid', fullName: 'QA Buyer', streetAddress: '123 Test Street',
      city: 'Phoenix', state: 'Arizona', zipCode: '85001',
    })) await field(name).fill(value);
    await page.getByRole('button', { name: 'Save delivery address', exact: true }).filter({ visible: true }).click();
    await page.getByRole('button', { name: 'Edit delivery address', exact: true }).filter({ visible: true }).waitFor();
    const count = calls.sessions.length;
    const originalCheckoutId = calls.sessions[0].checkoutId;
    await page.evaluate(() => window.__expireStripeSession());
    const restart = page.getByRole('button', { name: 'Restart secure payment', exact: true }).filter({ visible: true });
    await restart.waitFor();
    assert.equal(await pay.isDisabled(), true);
    assert.equal(calls.sessions.length, count, 'Expiry must not create a replacement automatically');
    await restart.click();
    await pay.waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some(button => button.textContent === 'Pay securely' && !button.disabled));
    assert.equal(await field('streetAddress').inputValue(), '123 Test Street');
    assert.equal(await field('streetAddress').isDisabled(), true);
    assert.equal(calls.addresses.length, 1);
    assert.equal(calls.links.length, 2, 'The saved order must be linked to the replacement');
    assert.equal(calls.links[0].orderId, calls.links[1].orderId);
    assert.notEqual(calls.links[1].checkoutId, originalCheckoutId);
    assert.equal(calls.intents.length, 0);
    assert.equal(calls.documents, 1);
    assert.deepEqual(calls.errors, []);
  } finally { await context.close(); await browser.close(); }
});

test('refreshing checkout resumes the same session rather than extending its lifetime', async () => {
  const browser = await chromium.launch({ headless: true });
  const { page, context, calls } = await checkout(browser, 390);
  try {
    await page.getByRole('button', { name: 'Pay securely', exact: true }).filter({ visible: true }).waitFor();
    const first = calls.sessions[0];
    await page.reload();
    await page.getByRole('button', { name: 'Pay securely', exact: true }).filter({ visible: true }).waitFor();
    const resumed = calls.sessions.at(-1);
    assert.equal(resumed.checkoutId, first.checkoutId);
    assert.equal(resumed.sessionId, 'cs_fixture');
    assert.equal(resumed.clientSecret, 'cs_fixture_secret_fixture');
    assert.equal(calls.intents.length, 0);
    assert.deepEqual(calls.errors, []);
  } finally { await context.close(); await browser.close(); }
});

test('Stripe initialization failures show a working retry without losing the address', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const failure of ['stripeConfigFails', 'intentFails']) {
      const options = { [failure]: true };
      const { page, context, field } = await checkout(browser, 390, 'stripe', {}, options);
      try {
        await field('streetAddress').fill('123 Preserved Street');
        const retry = page.getByRole('button', { name: 'Retry secure payment', exact: true }).filter({ visible: true });
        await retry.waitFor();
        options[failure] = false;
        await retry.click();
        await page.getByRole('button', { name: 'Pay securely', exact: true }).filter({ visible: true }).waitFor();
        assert.equal(await field('streetAddress').inputValue(), '123 Preserved Street');
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
});

test('a failed Stripe session refresh allows retry with the same saved address and payment form', async () => {
  const browser = await chromium.launch({ headless: true });
  const { page, context, calls, field } = await checkout(browser, 390);
  try {
    const pay = page.getByRole('button', { name: 'Pay securely', exact: true }).filter({ visible: true });
    await pay.waitFor();
    for (const [name, value] of Object.entries({
      email: 'qa@example.invalid', fullName: 'QA Buyer', streetAddress: '123 Test Street',
      city: 'Phoenix', state: 'Arizona', zipCode: '85001',
    })) await field(name).fill(value);
    await page.getByRole('button', { name: 'Save delivery address', exact: true }).filter({ visible: true }).click();
    await page.getByRole('button', { name: 'Edit delivery address', exact: true }).filter({ visible: true }).waitFor();
    const mounts = await page.evaluate(() => window.__stripeMounts);
    await page.evaluate(() => { window.__failStripeSync = true; });
    await pay.click();
    await page.getByRole('alert').filter({ hasText: 'Delivery sync was interrupted' }).first().waitFor();
    assert.equal(await page.evaluate(() => window.__stripeConfirmations.length), 0);
    assert.equal(await pay.isDisabled(), false);
    await page.evaluate(() => { window.__failStripeSync = false; });
    await pay.click();
    await page.getByRole('alert').filter({ hasText: 'Test payment not submitted' }).first().waitFor();
    assert.equal(await page.evaluate(() => window.__stripeConfirmations.length), 1);
    assert.equal(await page.evaluate(() => window.__stripeMounts), mounts);
    assert.equal(calls.addresses.length, 1);
    assert.equal(await field('streetAddress').inputValue(), '123 Test Street');
    assert.deepEqual(calls.errors, []);
  } finally { await context.close(); await browser.close(); }
});

test('BMC supports international addresses and preserves fields when the country changes', async () => {
  const browser = await chromium.launch({ headless: true });
  const { page, context, field } = await checkout(browser, 390, 'buymeacoffee');
  try {
    await field('streetAddress').fill('123 Preserved Street');
    await field('city').fill('Paris');
    await field('zipCode').fill('75001');
    await page.locator('button[aria-haspopup="listbox"]:visible').click();
    await page.getByRole('option').filter({ hasText: 'France' }).filter({ visible: true }).click();
    assert.equal(await field('streetAddress').inputValue(), '123 Preserved Street');
    assert.equal(await field('city').inputValue(), 'Paris');
    assert.equal(await field('zipCode').inputValue(), '75001');
    await field('state').fill('Ile-de-France');
    assert.equal(await field('state').inputValue(), 'Ile-de-France');
  } finally { await context.close(); await browser.close(); }
});

test('real Stripe SDK accepts the mobile appearance without creating a payment', {
  skip: !process.env.STRIPE_APPEARANCE_VISUAL,
}, async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const fixture = await checkout(browser, 390);
    const pay = fixture.page.getByRole('button', { name: 'Pay securely', exact: true }).filter({ visible: true });
    await pay.waitFor();
    const options = await pay.locator('..').locator('[data-stripe-options]').evaluate(node => JSON.parse(node.dataset.stripeOptions));
    await fixture.context.close();

    const context = await browser.newContext({ viewport: { width: 390, height: 1100 } });
    try {
      const config = await (await context.request.get(`${base}/api/config/stripe`)).json();
      assert.ok(config.publishableKey);
      const page = await context.newPage();
      const appearanceWarnings = [];
      page.on('console', message => {
        if (/appearance|unsupported|unknown.*rule|invalid.*rule/i.test(message.text())) appearanceWarnings.push(message.text());
      });
      // Render Stripe in deferred mode: no Intent, card details, order or payment submission.
      await page.route(`${base}/__stripe-appearance-preview`, route => route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;padding:16px"><div id="payment"></div></body></html>',
      }));
      await page.goto(`${base}/__stripe-appearance-preview`);
      await page.addScriptTag({ url: 'https://js.stripe.com/v3/' });
      await page.evaluate(({ key, appearance, fonts }) => {
        const elements = window.Stripe(key).elements({ mode: 'payment', amount: 10000, currency: 'usd', appearance, fonts });
        elements.create('payment', { layout: { type: 'accordion', defaultCollapsed: false, radios: false, spacedAccordionItems: false } }).mount('#payment');
      }, { key: config.publishableKey, appearance: options.appearance, fonts: options.fonts });
      const paymentFrame = page.frameLocator('iframe[title="Secure payment input frame"]');
      await paymentFrame.locator('.Input').first().waitFor({ timeout: 30000 });
      const metrics = await paymentFrame.locator('.Input').first().evaluate(async node => {
        await document.fonts.ready;
        const style = getComputedStyle(node);
        return {
          fontSize: style.fontSize, lineHeight: style.lineHeight,
          paddingTop: style.paddingTop, paddingBottom: style.paddingBottom, paddingLeft: style.paddingLeft,
          fontFamily: style.fontFamily, height: node.getBoundingClientRect().height,
          fontLoaded: Array.from(document.fonts).some(font => font.family.includes('DM Sans') && font.status === 'loaded'),
        };
      });
      console.log('Stripe mobile input metrics:', metrics);
      assert.equal(metrics.fontSize, '16px');
      assert.equal(metrics.lineHeight, '24px');
      assert.equal(metrics.paddingTop, '16px');
      assert.equal(metrics.paddingBottom, '16px');
      assert.equal(metrics.paddingLeft, '16px');
      assert.equal(metrics.height, 60);
      assert.match(metrics.fontFamily, /DM Sans/);
      assert.equal(metrics.fontLoaded, true);
      assert.deepEqual(appearanceWarnings, []);
      for (const width of [320, 390, 768]) {
        await page.setViewportSize({ width, height: 1100 });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
        await page.screenshot({ path: path.join(os.tmpdir(), `comparemag-stripe-mobile-appearance-${width}.png`), fullPage: true });
      }
    } finally { await context.close(); }
  } finally { await browser.close(); }
});
