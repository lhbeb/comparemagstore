/**
 * Apply a scraped orders.takimia.com (Tazoota Shopify) variant map to Supabase products.
 *
 * Input: data/shopify-variant-scrape-<date>.json (scraped live from each product page's
 * JSON-LD offer + add-to-cart form). Matches Takimia products by slug == Shopify handle,
 * then meta.shopify_handle, then normalized title. Price differences are reported, not blocking.
 *
 * Usage:
 *   npx tsx scripts/apply-shopify-scrape.ts --dry-run
 *   npx tsx scripts/apply-shopify-scrape.ts
 */

import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import fs from 'node:fs';

dotenv.config({ path: '.env.local', quiet: true });

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const file = args.find(a => a.startsWith('--file='))?.slice(7) || 'data/shopify-variant-scrape-2026-10-25.json';

type Scraped = { handle: string; variantId: string; productId: string; price: string; currency: string; available: boolean; title: string };
type Row = { id: string; slug: string; title: string; price: number; checkout_flow: string | null; checkout_link: string | null; meta: Record<string, unknown> | null };

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required in .env.local');
const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const norm = (v: string) => v.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();

async function loadProducts(): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; ; from += 500) {
    const { data, error } = await supabase.from('products')
      .select('id, slug, title, price, checkout_flow, checkout_link, meta').order('slug').range(from, from + 499);
    if (error) throw new Error(error.message);
    rows.push(...(data as Row[]));
    if (!data || data.length < 500) return rows;
  }
}

async function main() {
  const scrape = JSON.parse(fs.readFileSync(file, 'utf8')) as { storeDomain: string; products: Scraped[] };
  const domain = scrape.storeDomain;
  const byHandle = new Map(scrape.products.map(p => [p.handle, p]));
  const byTitle = new Map<string, Scraped[]>();
  for (const p of scrape.products) byTitle.set(norm(p.title), [...(byTitle.get(norm(p.title)) || []), p]);

  const products = await loadProducts();
  const matched: { row: Row; s: Scraped; via: string }[] = [];
  const unmatched: string[] = [];
  for (const row of products) {
    const h = row.meta?.shopify_handle ? String(row.meta.shopify_handle) : '';
    const t = byTitle.get(norm(row.title));
    const s = byHandle.get(row.slug) || (h && byHandle.get(h)) || (t?.length === 1 ? t[0] : undefined);
    const via = byHandle.get(row.slug) ? 'slug' : h && byHandle.get(h) ? 'meta.shopify_handle' : 'title';
    if (s) matched.push({ row, s, via }); else unmatched.push(row.slug);
  }

  const priceDiffs = matched
    .filter(m => Math.round(Number(m.s.price) * 100) !== Math.round(Number(m.row.price) * 100))
    .map(m => ({ slug: m.row.slug, takimia: m.row.price, shopify: m.s.price }));
  const changed = matched.filter(m => m.row.meta?.shopify_variant_id !== m.s.variantId || m.row.meta?.shopify_store_domain !== domain
    || m.row.checkout_link !== `https://${domain}/cart/${m.s.variantId}:1`);

  console.log(JSON.stringify({ dryRun, takimiaProducts: products.length, scraped: scrape.products.length, matched: matched.length,
    toUpdate: changed.length, unmatched, priceDiffs }, null, 2));
  if (dryRun) return;

  fs.mkdirSync('data', { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backup = `data/shopify-variant-apply-before-${stamp}.json`;
  fs.writeFileSync(backup, JSON.stringify(products, null, 2));
  console.log(`Backup: ${backup}`);

  let ok = 0;
  const failed: string[] = [];
  for (const { row, s } of changed) {
    const link = `https://${domain}/cart/${s.variantId}:1`;
    const meta = {
      ...(row.meta || {}),
      shopify_variant_id: s.variantId,
      shopify_variant_gid: `gid://shopify/ProductVariant/${s.variantId}`,
      shopify_product_id: s.productId,
      shopify_store_domain: domain,
      shopify_handle: s.handle,
      shopify_source_url: `https://${domain}/products/${s.handle}`,
      shopify_price: s.price,
      shopify_available: s.available,
      shopify_synced_at: new Date().toISOString(),
      shopify_sync_source: 'product-page-source-browser',
      checkout_links: [link],
      rotate_links: false,
    };
    const { error } = await supabase.from('products').update({ meta, checkout_flow: 'shopify', checkout_link: link }).eq('id', row.id);
    if (error) failed.push(`${row.slug}: ${error.message}`); else ok++;
  }

  const after = new Map((await loadProducts()).map(p => [p.id, p]));
  const notApplied = changed.filter(({ row, s }) => after.get(row.id)?.meta?.shopify_variant_id !== s.variantId).map(m => m.row.slug);
  console.log(JSON.stringify({ updated: ok, failed, notApplied, backup }, null, 2));
  if (failed.length || notApplied.length) process.exitCode = 1;
}

main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
