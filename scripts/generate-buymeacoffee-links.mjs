import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright';

dotenv.config({ path: '.env.local', quiet: true });

const offerValue = process.argv.find((arg) => arg.startsWith('--offer='));
const OFFER_URL = offerValue
  ? offerValue.slice('--offer='.length)
  : 'https://buymeacoffee.com/bernadykrzysztof/e/582241';
const CHECKOUT_URL = /^https:\/\/(www\.)?buymeacoffee\.com\/[^/]+\/extras\/checkout\//i;
const PAGE_SIZE = 500;
const args = process.argv.slice(2);
const includeAll = args.includes('--all');
const requestedSlugs = args
  .filter((arg) => arg.startsWith('--slugs='))
  .flatMap((arg) => arg.slice('--slugs='.length).split(',').map((slug) => slug.trim()).filter(Boolean));
const limitValue = args.find((arg) => arg.startsWith('--limit='));
const limit = limitValue ? Number(limitValue.slice('--limit='.length)) : Infinity;
const offsetValue = args.find((arg) => arg.startsWith('--offset='));
const offset = offsetValue ? Number(offsetValue.slice('--offset='.length)) : 0;
const linksValue = args.find((arg) => arg.startsWith('--links='));
const linksOverride = linksValue ? Number(linksValue.slice('--links='.length)) : null;
const sourceHostValue = args.find((arg) => arg.startsWith('--source-host='));
const sourceHost = sourceHostValue ? sourceHostValue.slice('--source-host='.length).replace(/^https?:\/\//i, '').replace(/\/$/, '') : null;
const setPriceValue = args.find((arg) => arg.startsWith('--set-price='));
const priceOverride = setPriceValue ? Number(setPriceValue.slice('--set-price='.length)) : null;
const force = args.includes('--force');

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !serviceRoleKey) {
  throw new Error('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required in .env.local');
}
if (!(limit > 0)) throw new Error('--limit must be a positive number');
if (linksOverride !== null && (!Number.isInteger(linksOverride) || linksOverride < 1 || linksOverride > 8)) {
  throw new Error('--links must be an integer from 1 to 8');
}
if (priceOverride !== null && (!Number.isFinite(priceOverride) || priceOverride <= 0 || requestedSlugs.length !== 1)) {
  throw new Error('--set-price requires a positive price and exactly one --slugs entry');
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function fetchProducts() {
  const products = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    let query = supabase
      .from('products')
      .select('slug, title, price, checkout_flow, checkout_link, meta')
      .order('slug')
      .range(from, from + PAGE_SIZE - 1);
    if (!includeAll) query = query.eq('checkout_flow', 'buymeacoffee');
    if (requestedSlugs.length) query = query.in('slug', requestedSlugs);

    const { data, error } = await query;
    if (error) throw new Error(`Failed to load products: ${error.message}`);
    products.push(...(data || []));
    if (!data || data.length < PAGE_SIZE) break;
  }

  const missingSlugs = requestedSlugs.filter((slug) => !products.some((product) => product.slug === slug));
  if (missingSlugs.length) throw new Error(`Products not found or not set to Buy Me a Coffee: ${missingSlugs.join(', ')}`);
  const filteredProducts = sourceHost
    ? products.filter((product) => [
        product.checkout_link,
        ...(Array.isArray(product.meta?.checkout_links) ? product.meta.checkout_links : []),
      ].some((link) => typeof link === 'string' && link.includes(sourceHost)))
    : products;
  return filteredProducts.slice(offset, offset + limit);
}

async function makeCheckoutLink(browser, product, price = Number(product.price)) {
  // Isolate cookies and local storage per product while keeping the offer fixed.
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(OFFER_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });

    // Buy Me a Coffee currently renders the fair-price stepper as a generic
    // input rather than `type="number"`; this page has a single checkout input.
    const priceInput = page.locator('input').first();
    await priceInput.waitFor({ state: 'visible', timeout: 30000 });
    const minimum = Number(await priceInput.getAttribute('min'));
    if (Number.isFinite(minimum) && price < minimum) {
      throw new Error(`Offer minimum is $${minimum}; catalog price is $${price}`);
    }
    await priceInput.fill(String(price));

    const addToCart = page.getByRole('button', { name: 'Add to cart' }).first();
    await addToCart.waitFor({ state: 'visible', timeout: 15000 });
    if (!(await addToCart.isEnabled())) {
      throw new Error('Buy Me a Coffee kept Add to cart disabled after entering the catalog price');
    }
    await Promise.all([
      page.waitForURL(CHECKOUT_URL, { timeout: 60000 }),
      addToCart.click(),
    ]);

    const url = page.url();
    if (!CHECKOUT_URL.test(url)) throw new Error(`Unexpected checkout URL: ${url}`);
    return url;
  } finally {
    await context.close();
  }
}

async function main() {
  const products = await fetchProducts();
  if (!products.length) throw new Error('No Buy Me a Coffee products matched the selection.');

  const browser = await chromium.launch({ headless: true });
  const results = [];
  try {
    for (const product of products) {
      const existingLinks = [
        product.checkout_link,
        ...(Array.isArray(product.meta?.checkout_links) ? product.meta.checkout_links : []),
      ].filter((link, index, links) => CHECKOUT_URL.test(link || '') && links.indexOf(link) === index);
      const targetLinkCount = linksOverride ?? (
        product.meta?.rotate_links === true ? Math.max(existingLinks.length, 2) : 1
      );

      if (!force && existingLinks.length >= targetLinkCount) {
        results.push({ slug: product.slug, status: 'already-has-links', links: existingLinks.length });
        continue;
      }

      const price = priceOverride ?? Number(product.price);
      if (!Number.isFinite(price) || price <= 0) {
        results.push({ slug: product.slug, status: 'failed', error: 'Invalid product price' });
        continue;
      }
      try {
        const checkoutLinks = force ? [] : [...existingLinks];
        let attempts = 0;
        while (checkoutLinks.length < targetLinkCount) {
          attempts += 1;
          if (attempts > targetLinkCount * 3) {
            throw new Error(`Could not generate ${targetLinkCount} unique checkout links`);
          }
          const generatedLink = await makeCheckoutLink(browser, product, price);
          if (!checkoutLinks.includes(generatedLink)) checkoutLinks.push(generatedLink);
        }
        const uniqueCheckoutLinks = checkoutLinks;
        const nextMeta = {
          ...(product.meta || {}),
          rotate_links: uniqueCheckoutLinks.length > 1,
          checkout_links: uniqueCheckoutLinks,
        };
        const update = {
          checkout_link: uniqueCheckoutLinks[0],
          checkout_flow: 'buymeacoffee',
          meta: nextMeta,
          ...(priceOverride !== null ? { price } : {}),
        };
        const { data, error } = await supabase
          .from('products')
          .update(update)
          .eq('slug', product.slug)
          .select('slug, price, checkout_link, checkout_flow, meta')
          .single();
        if (error) throw new Error(`Database update failed: ${error.message}`);
        if (
          data.checkout_link !== uniqueCheckoutLinks[0] ||
          data.checkout_flow !== 'buymeacoffee' ||
          (priceOverride !== null && Number(data.price) !== price) ||
          data.meta?.rotate_links !== (uniqueCheckoutLinks.length > 1) ||
          !Array.isArray(data.meta?.checkout_links) ||
          data.meta.checkout_links.length !== uniqueCheckoutLinks.length ||
          data.meta.checkout_links.some((link, index) => link !== uniqueCheckoutLinks[index])
        ) {
          throw new Error('Database verification did not match the saved checkout link.');
        }
        results.push({ slug: product.slug, status: 'saved', links: uniqueCheckoutLinks.length });
        console.log(`Saved ${product.slug} with ${uniqueCheckoutLinks.length} checkout links`);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        results.push({ slug: product.slug, status: 'failed', error: message });
        console.error(`Failed ${product.slug}: ${message}`);
      }
    }
  } finally {
    await browser.close();
  }

  const summary = {
    requested: products.length,
    saved: results.filter((result) => result.status === 'saved').length,
    failed: results.filter((result) => result.status === 'failed').length,
    results,
  };
  console.log(JSON.stringify(summary, null, 2));
  if (summary.failed) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
