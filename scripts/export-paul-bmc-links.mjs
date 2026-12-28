import fs from 'node:fs';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';

for (const file of ['.env', '.env.local']) {
  if (fs.existsSync(file)) dotenv.config({ path: file, override: false, quiet: true });
}

const hostArg = process.argv.find((arg) => arg.startsWith('--host='));
const outputArg = process.argv.find((arg) => arg.startsWith('--output='));
const BMC_HOST = hostArg ? hostArg.slice('--host='.length).replace(/^https?:\/\//i, '').replace(/\/$/, '') : 'buymeacoffee.com/paulamadeus';
const OUTPUT = outputArg ? outputArg.slice('--output='.length) : 'data/paul-bmc-checkout-links-2026-10-12.md';
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

const { data, error } = await supabase
  .from('products')
  .select('slug,title,price,currency,checkout_link,meta')
  .order('title');
if (error) throw error;

const products = (data || []).filter((product) => {
  const links = [product.checkout_link, ...(Array.isArray(product.meta?.checkout_links) ? product.meta.checkout_links : [])];
  return links.some((link) => String(link).includes(BMC_HOST));
});

const sections = products.map((product) => {
  const links = [];
  for (const link of [product.checkout_link, ...(Array.isArray(product.meta?.checkout_links) ? product.meta.checkout_links : [])]) {
    if (typeof link === 'string' && link.includes(BMC_HOST) && !links.includes(link)) links.push(link);
  }
  const primary = product.checkout_link?.includes(BMC_HOST) ? product.checkout_link : links[0];
  const rotations = links.filter((link) => link !== primary);
  const title = String(product.title || product.slug).replace(/\r?\n/g, ' ').trim();
  const value = `${Number(product.price).toFixed(2).replace(/\.00$/, '')} ${String(product.currency || 'USD').toUpperCase()}`;
  const rotationLines = `- Primary: ${primary}${rotations.length
    ? `\n- Rotation links:\n${rotations.map((link, index) => `  ${index + 1}. ${link}`).join('\n')}`
    : ''}`;

  return `### ${title}\n\n- Slug: ${product.slug}\n- Catalog value: ${value}\n- Checkout flow: buymeacoffee\n- Paul checkout links: ${links.length}\n${rotationLines}`;
}).join('\n\n');

const totalLinks = products.reduce((total, product) => {
  const links = new Set([product.checkout_link, ...(Array.isArray(product.meta?.checkout_links) ? product.meta.checkout_links : [])]);
  return total + [...links].filter((link) => typeof link === 'string' && link.includes(BMC_HOST)).length;
}, 0);

const seller = BMC_HOST.split('/')[1] || BMC_HOST;
const markdown = `# Takimia Buy Me a Coffee links: ${seller} account snapshot\n\n- Snapshot date: 2026-10-14\n- Seller account: [${seller}](https://${BMC_HOST})\n- Products with one or more checkout links: ${products.length}\n- Total unique checkout URLs saved across these products: ${totalLinks}\n- Product values are the current Takimia database price and currency at export time.\n\n## Products\n\n${sections}\n`;
fs.writeFileSync(OUTPUT, markdown, 'utf8');
console.log(JSON.stringify({ products: products.length, totalLinks, output: OUTPUT }, null, 2));
