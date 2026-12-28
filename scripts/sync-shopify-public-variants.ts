/**
 * Sync Takimia products to its public Shopify catalog, with a local rollback backup.
 *
 * This uses Shopify's public products.json endpoint, so it does not require
 * an Admin API token. Products are matched by handle first, then by exact
 * normalized title.
 */

import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseShopifyProductSource } from './lib/shopify-page-source.mjs';

dotenv.config({ path: '.env.local', quiet: true });

const args = process.argv.slice(2);
const storeArg = args.find(arg => arg.startsWith('--store='))?.slice('--store='.length);
const storeDomain = new URL(`https://${(storeArg || 'orders.takimia.com').replace(/^https?:\/\//, '')}`).hostname;
const dryRun = args.includes('--dry-run');
const pageSource = args.includes('--source=pages');
const snapshotDate = args.find(arg => arg.startsWith('--date='))?.slice('--date='.length) || new Date().toISOString().slice(0, 10);
assert.match(snapshotDate, /^\d{4}-\d{2}-\d{2}$/);
const pageSourceParserVersion = 2;
const catalogUrl = `https://${storeDomain}/products.json?limit=250`;
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseServiceKey) {
  throw new Error('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.');
}

const supabase = createClient(supabaseUrl, supabaseServiceKey, { auth: { persistSession: false, autoRefreshToken: false } });

type ShopifyVariant = {
  id: number;
  title?: string;
  sku?: string | null;
  price: string;
  available: boolean;
};

type ShopifyProduct = {
  id: number;
  title: string;
  handle: string;
  variants: ShopifyVariant[];
  sourceUrl?: string;
  sourceEvidence?: { offerVariantId: string; formVariantId: string; productId: string; currency: string };
};

type TakimiaProduct = {
  id: string;
  slug: string;
  title: string;
  meta: Record<string, unknown> | null;
  price: number;
  currency: string | null;
  in_stock: boolean;
  checkout_flow: string | null;
  checkout_link: string | null;
};

type PageSourceCache = {
  version: number;
  storeDomain: string;
  source: 'product-page-source';
  fetchedAt: string;
  pages: Record<string, {
    fetchedAt: string;
    sourceUrl: string;
    product: ShopifyProduct;
  }>;
};

function normalize(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

async function fetchShopifyProducts(): Promise<ShopifyProduct[]> {
  const products: ShopifyProduct[] = [];
  for (let page = 1; ; page += 1) {
    const response = await fetch(`${catalogUrl}&page=${page}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
    if (!response.ok) {
      throw new Error(`Public Shopify catalog request failed: ${response.status} ${response.statusText}`);
    }

    const payload = await response.json() as { products?: ShopifyProduct[] };
    if (!Array.isArray(payload.products)) {
      throw new Error('Public Shopify catalog response did not contain products.');
    }
    products.push(...payload.products);
    if (payload.products.length < 250) return products;
  }
}

async function fetchTakimiaProducts(): Promise<TakimiaProduct[]> {
  const products: TakimiaProduct[] = [];
  for (let from = 0; ; from += 500) {
    const { data, error } = await supabase
      .from('products')
      .select('id, slug, title, meta, price, currency, in_stock, checkout_flow, checkout_link')
      .order('slug').range(from, from + 499);

    if (error) throw new Error(`Takimia Supabase read failed: ${error.message}`);
    products.push(...((data || []) as TakimiaProduct[]));
    if (!data || data.length < 500) return products;
  }
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, milliseconds));
}

function retryAfterMilliseconds(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, Math.min(seconds * 1000, 120000));
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? Math.max(0, Math.min(timestamp - Date.now(), 120000)) : null;
}

function readPageSourceCache(path: string): PageSourceCache {
  if (!fs.existsSync(path)) {
    return { version: pageSourceParserVersion, storeDomain, source: 'product-page-source', fetchedAt: new Date().toISOString(), pages: {} };
  }
  const cache = JSON.parse(fs.readFileSync(path, 'utf8')) as PageSourceCache;
  if (cache.version !== pageSourceParserVersion) {
    console.log(`Ignoring page source cache with parser version ${cache.version || 'unknown'}; current version is ${pageSourceParserVersion}.`);
    return { version: pageSourceParserVersion, storeDomain, source: 'product-page-source', fetchedAt: new Date().toISOString(), pages: {} };
  }
  assert.equal(cache.storeDomain, storeDomain, 'Page source cache belongs to another Shopify store.');
  assert.equal(cache.source, 'product-page-source', 'Page source cache has an unexpected source.');
  assert.ok(cache.pages && typeof cache.pages === 'object', 'Page source cache is missing its pages.');
  return cache;
}

function writePageSourceCache(path: string, cache: PageSourceCache): void {
  fs.mkdirSync('data', { recursive: true });
  const temporaryPath = `${path}.tmp`;
  fs.writeFileSync(temporaryPath, `${JSON.stringify(cache, null, 2)}\n`, 'utf8');
  if (fs.existsSync(path)) fs.unlinkSync(path);
  fs.renameSync(temporaryPath, path);
}

function reusableCachedProduct(entry: PageSourceCache['pages'][string], sourceUrl: string): ShopifyProduct | null {
  const age = Date.now() - Date.parse(entry.fetchedAt);
  if (!Number.isFinite(age) || age < 0 || age > 30 * 60 * 1000) return null;
  if (entry.sourceUrl !== sourceUrl || !entry.product || entry.product.sourceUrl !== sourceUrl) return null;
  return entry.product;
}

async function fetchProductPages(products: TakimiaProduct[]): Promise<ShopifyProduct[]> {
  const result: ShopifyProduct[] = new Array(products.length);
  const failures: string[] = [];
  const cachePath = `data/shopify-page-source-scrape-${snapshotDate}.json`;
  const cache = readPageSourceCache(cachePath);
  let nextRequestAt = 0;
  let completed = 0;

  async function fetchOne(sourceUrl: string): Promise<ShopifyProduct> {
    for (let attempt = 0; attempt <= 5; attempt += 1) {
      const spacing = nextRequestAt - Date.now();
      if (spacing > 0) await sleep(spacing);
      nextRequestAt = Date.now() + 1250;

      let response: Response;
      try {
        response = await fetch(sourceUrl, { headers: { Accept: 'text/html' }, signal: AbortSignal.timeout(20000) });
      } catch (error) {
        if (attempt === 5) throw error;
        await sleep(Math.min(1000 * 2 ** attempt, 15000));
        continue;
      }

      if (response.ok) {
        assert.ok(response.headers.get('content-type')?.includes('text/html'), 'The product source is not HTML.');
        assert.equal(new URL(response.url).pathname, new URL(sourceUrl).pathname, 'Product page redirected away.');
        return parseShopifyProductSource(await response.text(), sourceUrl);
      }

      const retryable = response.status === 429 || response.status >= 500;
      if (!retryable || attempt === 5) throw new Error(`Product page returned ${response.status}.`);
      const retryDelay = retryAfterMilliseconds(response.headers.get('retry-after')) ?? (response.status === 429 ? 15000 : 1000 * 2 ** attempt);
      await sleep(retryDelay);
    }
    throw new Error('Product page request exhausted its retries.');
  }

  for (let index = 0; index < products.length; index += 1) {
    const product = products[index];
    const handle = String(product.meta?.shopify_handle || product.slug);
    const sourceUrl = `https://${storeDomain}/products/${encodeURIComponent(handle)}`;
    try {
      const cached = cache.pages[sourceUrl] && reusableCachedProduct(cache.pages[sourceUrl], sourceUrl);
      result[index] = cached || await fetchOne(sourceUrl);
      assert.equal(result[index].sourceEvidence?.currency, String(product.currency || 'USD').toUpperCase(), 'Page source currency differs.');
      if (!cached) {
        cache.pages[sourceUrl] = { fetchedAt: new Date().toISOString(), sourceUrl, product: result[index] };
        cache.fetchedAt = new Date().toISOString();
        writePageSourceCache(cachePath, cache);
      }
    } catch (error) {
      failures.push(`${product.slug}: ${error instanceof Error ? error.message : error}`);
    }
    completed++;
    if (completed % 10 === 0 || completed === products.length) console.log(`Parsed ${completed}/${products.length} product page sources.`);
  }
  if (failures.length) throw new Error(`No database changes made. Page source verification failed:\n${failures.join('\n')}`);
  console.log(`Verified product page sources with a paced fetch and cache at ${cachePath}.`);
  return result;
}

function indexByKey(products: ShopifyProduct[], key: (product: ShopifyProduct) => string): Map<string, ShopifyProduct[]> {
  const index = new Map<string, ShopifyProduct[]>();
  for (const product of products) {
    const value = key(product);
    if (value) index.set(value, [...(index.get(value) || []), product]);
  }
  return index;
}

function writeSnapshot(stem: string, payload: unknown): string {
  fs.mkdirSync('data', { recursive: true });
  for (let suffix = 0; ; suffix += 1) {
    const path = `data/${stem}-${snapshotDate}${suffix ? `-${suffix + 1}` : ''}.json`;
    try {
      fs.writeFileSync(path, `${JSON.stringify(payload, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
      assert.deepEqual(JSON.parse(fs.readFileSync(path, 'utf8')), payload);
      return path;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
}

async function main(): Promise<void> {
  console.log(pageSource ? `Reading individual product HTML sources on ${storeDomain}` : `Reading public Shopify catalog: ${catalogUrl}`);
  const takimiaProducts = await fetchTakimiaProducts();
  const shopifyProducts = pageSource ? await fetchProductPages(takimiaProducts) : await fetchShopifyProducts();

  const byHandle = indexByKey(shopifyProducts, product => product.handle);
  const byTitle = indexByKey(shopifyProducts, product => normalize(product.title));
  const shopResponse = await fetch(`https://${storeDomain}/meta.json`, { signal: AbortSignal.timeout(20000) });
  if (!shopResponse.ok) throw new Error(`Could not verify Shopify store currency (${shopResponse.status}).`);
  const shop = await shopResponse.json() as { currency?: string };
  const issues: { slug: string; reason: string }[] = [];
  const matches: { product: TakimiaProduct; shopifyProduct: ShopifyProduct; variant: ShopifyVariant }[] = [];
  for (const product of takimiaProducts) {
    const candidates = byHandle.get(product.slug) || byTitle.get(normalize(product.title)) || [];
    const shopifyProduct = candidates.length === 1 ? candidates[0] : null;
    const variant = shopifyProduct?.variants.length === 1 ? shopifyProduct.variants[0] : null;
    let reason = '';
    if (!shopifyProduct) reason = candidates.length ? 'Ambiguous product match' : 'No product match';
    else if (!variant?.id || !Number.isSafeInteger(variant.id)) reason = 'Missing or ambiguous variant';
    else if (String(product.currency || 'USD').toUpperCase() !== shop.currency?.toUpperCase()) reason = 'Currency differs';
    else if (!Number.isFinite(Number(variant.price)) || Math.round(Number(variant.price) * 100) !== Math.round(Number(product.price) * 100)) reason = 'Price differs';
    if (reason) issues.push({ slug: product.slug, reason });
    else matches.push({ product, shopifyProduct: shopifyProduct!, variant: variant! });
  }
  const unavailable = matches.filter(match => !match.variant.available).map(match => ({ slug: match.product.slug, takimiaInStock: match.product.in_stock, variantId: String(match.variant.id) }));
  console.log(JSON.stringify({ dryRun, source: pageSource ? 'product-page-source' : 'public-products-json', storeDomain, products: takimiaProducts.length, matched: matches.length, issues, shopifyUnavailable: unavailable.length }, null, 2));
  if (issues.length) throw new Error('No database changes made. Resolve all matching and price/currency issues first.');
  if (dryRun) return;

  const backup = writeSnapshot(pageSource ? 'shopify-page-source-before' : 'shopify-checkout-before', { storeDomain, products: takimiaProducts });
  console.log(`Rollback backup saved and verified: ${backup}`);
  let updated = 0;
  for (const { product, shopifyProduct, variant } of matches) {
    const checkoutLink = `https://${storeDomain}/cart/${variant.id}:1`;

    const nextMeta = {
      ...(product.meta || {}),
      shopify_variant_id: String(variant.id),
      shopify_variant_gid: `gid://shopify/ProductVariant/${variant.id}`,
      shopify_product_id: String(shopifyProduct.id),
      shopify_store_domain: storeDomain,
      shopify_handle: shopifyProduct.handle,
      shopify_synced_at: new Date().toISOString(),
      shopify_sync_source: pageSource ? 'product-page-source' : 'public-products-json',
      ...(pageSource ? { shopify_source_url: shopifyProduct.sourceUrl } : {}),
      checkout_links: [checkoutLink],
      rotate_links: false,
    };

    let query = supabase
      .from('products')
      .update({ meta: nextMeta, checkout_flow: 'shopify', checkout_link: checkoutLink })
      .eq('id', product.id).eq('price', product.price);
    query = product.meta === null ? query.is('meta', null) : query.eq('meta', JSON.stringify(product.meta));
    query = product.checkout_link === null ? query.is('checkout_link', null) : query.eq('checkout_link', product.checkout_link);
    query = product.checkout_flow === null ? query.is('checkout_flow', null) : query.eq('checkout_flow', product.checkout_flow);
    const { data, error } = await query.select('id,meta,checkout_flow,checkout_link').maybeSingle();

    if (error || !data) throw new Error(`Failed updating ${product.slug}: ${error?.message || 'Product changed concurrently; not overwritten.'}`);
    assert.deepEqual(data.meta, nextMeta);
    assert.equal(data.checkout_link, checkoutLink);
    assert.equal(data.checkout_flow, 'shopify');

    updated++;
    if (updated % 25 === 0 || updated === matches.length) console.log(`Verified ${updated}/${matches.length} Shopify mappings.`);
  }

  const after = new Map((await fetchTakimiaProducts()).map(product => [product.id, product]));
  for (const { product, variant } of matches) {
    const current = after.get(product.id)!;
    assert.equal(current.meta?.shopify_variant_id, String(variant.id));
    assert.equal(current.meta?.shopify_store_domain, storeDomain);
    assert.equal(current.checkout_flow, 'shopify');
    assert.equal(current.checkout_link, `https://${storeDomain}/cart/${variant.id}:1`);
    assert.equal(current.price, product.price);
    assert.equal(current.currency, product.currency);
    assert.equal(current.in_stock, product.in_stock);
    assert.equal(current.title, product.title);
  }
  const report = writeSnapshot(pageSource ? 'shopify-page-source-mapping' : 'shopify-checkout-mapping', {
    storeDomain, source: pageSource ? 'product-page-source' : 'public-products-json', backup, updated, unmatched: 0, pricesAndStockUnchanged: true, unavailable,
    mappings: matches.map(({ product, shopifyProduct, variant }) => ({ slug: product.slug, handle: shopifyProduct.handle, variantId: String(variant.id), previousVariantId: product.meta?.shopify_variant_id ?? null, price: variant.price, available: variant.available, checkoutLink: `https://${storeDomain}/cart/${variant.id}:1`, ...(pageSource ? { sourceUrl: shopifyProduct.sourceUrl, evidence: shopifyProduct.sourceEvidence } : {}) })),
  });
  console.log(JSON.stringify({ updated, unmatched: 0, storeDomain, backup, report, shopifyUnavailable: unavailable.length }, null, 2));
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
