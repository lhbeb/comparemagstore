import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';

dotenv.config({ path: '.env.local', quiet: true });

const apply = process.argv.includes('--apply');
const refreshPs5 = process.argv.includes('--refresh-ps5');
const ps5Slug = 'sony-playstation-5-ps5-slim-digital-edition-console-white-825-gb';
const date = '2026-10-15';
const sourceRef = 'HEAD:data/paul-bmc-checkout-links-2026-10-12.md';
const source = execFileSync('git', ['show', sourceRef], { encoding: 'utf8' });
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const isAccount = (link, account) => {
  try {
    const url = new URL(link);
    return url.protocol === 'https:' && ['buymeacoffee.com', 'www.buymeacoffee.com'].includes(url.hostname)
      && url.pathname.startsWith(`/${account}/extras/checkout/`);
  } catch { return false; }
};
const linksFor = product => [...new Set([
  product.checkout_link,
  ...(Array.isArray(product.meta?.checkout_links) ? product.meta.checkout_links : []),
].filter(link => typeof link === 'string' && link))];

function writeNewMarkdown(stem, text) {
  for (let suffix = 0; ; suffix += 1) {
    const path = `data/${stem}${suffix ? `-${suffix + 1}` : ''}.md`;
    try {
      fs.writeFileSync(path, text, { encoding: 'utf8', flag: 'wx' });
      assert.equal(fs.readFileSync(path, 'utf8'), text);
      return path;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
}

async function fetchProducts() {
  const result = [];
  for (let from = 0; ; from += 500) {
    const { data, error } = await db.from('products')
      .select('slug,title,price,currency,checkout_flow,checkout_link,meta')
      .order('slug').range(from, from + 499);
    if (error) throw error;
    result.push(...data);
    if (data.length < 500) return result;
  }
}

const records = new Map();
for (const block of source.split(/^### /m).slice(1)) {
  const slug = block.match(/^- Slug: (.+)$/m)?.[1].trim();
  const value = block.match(/^- Catalog value: ([\d.]+) (\w+)$/m);
  const primary = block.match(/^- Primary: (https?:\/\/\S+)$/m)?.[1];
  const rotation = [...block.matchAll(/^\s+\d+\. (https?:\/\/\S+)$/gm)].map(match => match[1]);
  const links = [...new Set([primary, ...rotation].filter(Boolean))];
  assert.ok(slug && value && links.length && links.every(link => isAccount(link, 'paulamadeus')), `Invalid Paul record: ${slug}`);
  assert.ok(!records.has(slug), `Duplicate source product: ${slug}`);
  records.set(slug, { links, price: Number(value[1]), currency: value[2].toUpperCase() });
}
assert.ok(records.size, 'The saved Paul snapshot is empty.');

const allProducts = await fetchProducts();
const targets = allProducts.filter(product => linksFor(product).some(link => isAccount(link, 'bernadykrzysztof')));
assert.ok(targets.length, 'No Bernady checkout links matched.');
assert.ok(targets.every(product => records.has(product.slug)), 'Some Bernady products have no saved Paul match.');

const skipped = [];
const ready = targets.filter(product => {
  const record = records.get(product.slug);
  const matches = Math.round(record.price * 100) === Math.round(Number(product.price) * 100)
    && record.currency === String(product.currency || 'USD').toUpperCase();
  if (!matches && !(refreshPs5 && product.slug === ps5Slug)) skipped.push({ slug: product.slug, reason: 'Saved Paul price/currency differs', saved: `${record.price} ${record.currency}`, current: `${product.price} ${product.currency || 'USD'}` });
  return matches || (refreshPs5 && product.slug === ps5Slug);
});

if (!apply) {
  console.log(JSON.stringify({ dryRun: true, bernadyProducts: targets.length, ready: ready.length, skipped }, null, 2));
} else {

const sections = targets.map(product => {
  const links = linksFor(product);
  return `### ${String(product.title || product.slug).replace(/\r?\n/g, ' ')}\n\n- Slug: ${product.slug}\n- Catalog value: ${product.price} ${product.currency || 'USD'}\n- Checkout flow: ${product.checkout_flow}\n- Rotation enabled: ${product.meta?.rotate_links === true}\n- Primary: ${product.checkout_link || '(none)'}\n- All saved checkout links:\n${links.map((link, index) => `  ${index + 1}. ${link}`).join('\n')}`;
}).join('\n\n');
const bernadyLinks = targets.reduce((count, product) => count + linksFor(product).filter(link => isAccount(link, 'bernadykrzysztof')).length, 0);
const backupPayload = { date, products: targets };
const backup = writeNewMarkdown(`bernady-bmc-checkout-links-backup-${date}`, `# Takimia: Bernady checkout backup\n\n- Snapshot date: ${date}\n- Source: current Takimia Supabase, before replacing any checkout links\n- Products: ${targets.length}\n- Bernady checkout URLs: ${bernadyLinks}\n- Includes complete original metadata for rollback. No credentials are included.\n\n${sections}\n\n## Exact Restore Data\n\n\`\`\`json\n${JSON.stringify(backupPayload, null, 2)}\n\`\`\`\n`);
const backupText = fs.readFileSync(backup, 'utf8');
assert.deepEqual(JSON.parse(backupText.match(/```json\n([\s\S]+)\n```/)[1]), backupPayload);
console.log(JSON.stringify({ backupVerified: backup, ready: ready.length, skipped }, null, 2));

let restoredSource = source;
const ps5 = ready.find(product => product.slug === ps5Slug);
if (refreshPs5 && ps5 && Math.round(records.get(ps5Slug).price * 100) !== Math.round(Number(ps5.price) * 100)) {
  assert.equal(Number(ps5.price), 285, 'The approved PS5 price changed.');
  assert.equal(String(ps5.currency || 'USD').toUpperCase(), 'USD');
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ headless: true });
  try {
    const targetCount = records.get(ps5Slug).links.length;
    const generated = [];
    for (let index = 0; index < targetCount; index += 1) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto('https://buymeacoffee.com/paulamadeus/e/585794', { waitUntil: 'domcontentloaded', timeout: 60000 });
    const price = page.locator('input[type="number"]').first();
    await price.waitFor({ state: 'visible', timeout: 30000 });
    await price.fill('285');
    const add = page.getByRole('button', { name: 'Add to cart' }).first();
    await add.waitFor({ state: 'visible', timeout: 15000 });
    await Promise.all([
      page.waitForURL(/^https:\/\/(www\.)?buymeacoffee\.com\/paulamadeus\/extras\/checkout\//, { timeout: 60000 }),
      add.click(),
    ]);
    const link = page.url();
    assert.ok(isAccount(link, 'paulamadeus'));
    await page.getByText(/\$\s*285(?:\.00)?\b/).first().waitFor({ state: 'visible', timeout: 20000 });
    assert.ok(!generated.includes(link), 'Duplicate newly generated checkout URL.');
    generated.push(link);
    await context.close();
    }
    records.set(ps5Slug, { links: generated, price: 285, currency: 'USD' });
    restoredSource = source.split(/(?=^### )/m).map(block => {
      if (!block.includes(`- Slug: ${ps5Slug}\n`)) return block;
      return block.replace(/^- Catalog value: .+$/m, '- Catalog value: 285 USD')
        .replace(/^- Paul checkout links: .+$/m, `- Paul checkout links: ${generated.length}`)
        .replace(/^- Primary: .+$/m, `- Primary: ${generated[0]}`)
        .replace(/^- Rotation links:\n(?:\s+\d+\. .+\n?)+/m, `- Rotation links:\n${generated.slice(1).map((link, index) => `  ${index + 1}. ${link}`).join('\n')}\n\n`);
    }).join('');
    restoredSource = restoredSource.replace(/^# (.+)\n/m, `# $1\n\n- Recovered from local Git on ${date}; PS5 primary and rotation links regenerated and verified at 285 USD.\n`);
    console.log(`Generated and price-verified ${generated.length} Paul PS5 checkout links at 285 USD. No payment was submitted.`);
  } finally { await browser.close(); }
}
const paulFile = writeNewMarkdown(`paul-bmc-checkout-links-recovered-${date}`, restoredSource);
console.log(JSON.stringify({ recoveredPaulFile: paulFile }));

const updated = [];
const failures = [];
for (const product of ready) {
  const record = records.get(product.slug);
  const meta = product.meta && typeof product.meta === 'object' ? product.meta : {};
  const nextMeta = { ...meta, checkout_links: record.links, rotate_links: meta.rotate_links === true && record.links.length > 1 };
  // Refuse to overwrite metadata or checkout changes made after the backup read.
  let query = db.from('products').update({ checkout_link: record.links[0], meta: nextMeta })
    .eq('slug', product.slug).eq('checkout_link', product.checkout_link).eq('price', product.price);
  query = product.meta === null ? query.is('meta', null) : query.eq('meta', JSON.stringify(product.meta));
  const { data, error } = await query.select('slug,price,currency,checkout_flow,checkout_link,meta').maybeSingle();
  if (error || !data) {
    failures.push({ slug: product.slug, error: error?.message || 'Product changed concurrently; not overwritten.' });
    continue;
  }
  assert.equal(data.checkout_link, record.links[0]);
  assert.deepEqual(data.meta, nextMeta);
  assert.equal(data.checkout_flow, product.checkout_flow);
  updated.push(product.slug);
  if (updated.length % 25 === 0) console.log(`Verified ${updated.length}/${ready.length} product updates.`);
}

const after = await fetchProducts();
const bySlug = new Map(after.map(product => [product.slug, product]));
for (const product of allProducts) {
  const current = bySlug.get(product.slug);
  if (!updated.includes(product.slug)) {
    assert.deepEqual(current, product, `Untargeted product changed: ${product.slug}`);
    continue;
  }
  const record = records.get(product.slug);
  assert.equal(current.checkout_link, record.links[0]);
  assert.deepEqual(current.meta.checkout_links, record.links);
  assert.ok(!linksFor(current).some(link => isAccount(link, 'bernadykrzysztof')));
  const withoutLinks = value => {
    const meta = { ...(value.meta || {}) };
    delete meta.checkout_links; delete meta.rotate_links;
    return { ...value, checkout_link: undefined, meta };
  };
  assert.deepEqual(withoutLinks(current), withoutLinks(product), `Unrelated fields changed: ${product.slug}`);
}

const summary = {
  date, backup, paulSource: paulFile, updated: updated.length,
  paulLinksApplied: updated.reduce((count, slug) => count + records.get(slug).links.length, 0),
  checkoutFlowsUnchanged: true,
  remainingBernadyProducts: after.filter(product => linksFor(product).some(link => isAccount(link, 'bernadykrzysztof'))).map(product => product.slug),
  skipped, failures,
};
const report = writeNewMarkdown(`paul-checkout-restore-report-${date}`, `# Takimia Checkout Link Restore\n\n\`\`\`json\n${JSON.stringify(summary, null, 2)}\n\`\`\`\n`);
console.log(JSON.stringify({ ...summary, report }, null, 2));
if (failures.length) process.exitCode = 1;
}
