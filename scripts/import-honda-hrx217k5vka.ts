import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { cleanImportMeta } from './clean-import-meta';

dotenv.config({ path: '.env.local' });

const slug = 'honda-hrx217k5vka-21-inch-gas-lawn-mower';
const price = 388.9;
const sourceUrl = 'https://pateora.com/product/honda-21%E2%80%B3-hrx217k5vka-gas-lawn-mower-with-187cc-engine-4-in-1-versamow-system/';
const sourceImages = [
  'hrx2173vkape_imglg-1_12be2a18-59b6-40c4-af0c-21691ab3da50',
  'honda_hrx217k6vka_left-1_0f911cac-93b3-4048-ab92-94c58d15b3dd',
  'honda_hrx217k6vka_front-1_4eefc526-ef76-4181-90a3-c7e2d06667ee',
  'hrx-select-drive-close-up-1_d33588be-e875-49cd-8c18-4ae23ca641f1',
  'gcv200-hrx-engine-1_b30dfd5d-efbc-4cee-9ed7-d64c8dfa3f54',
  'honda_hrx217k6vka_03-1_a1316150-ff9e-4213-95ac-500c53be9590',
].map((name) => `https://pateora.com/wp-content/uploads/2026/04/${name}.jpg`);
const offerUrl = 'https://buymeacoffee.com/paulamadeus/e/585794';
const checkoutPattern = /^https:\/\/(www\.)?buymeacoffee\.com\/[^/]+\/extras\/checkout\//i;
const sellerId = '20b2cfa3-576c-493d-a9eb-4867ec60412b';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !serviceRoleKey) throw new Error('Missing Takimia Supabase credentials.');
const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const description = `The Honda HRX217K5VKA is a self-propelled, 21-inch walk-behind lawn mower powered by Honda’s GCV190 four-stroke engine. Its 187 cc engine uses a recoil starter and automatic choke. Select Drive variable-speed control lets the operator adjust forward pace while mowing.

Honda’s 4-in-1 Versamow System with Clip Director supports mulching, bagging, rear discharge, and leaf shredding. The MicroCut twin-blade cutting system produces fine clippings, and the NeXite composite deck is designed to resist rust and dents. Seven cutting-height positions cover a 0.75- to 4-inch range. The rear grass bag has a 2.5-bushel capacity, and the wheels use ball bearings.

Specifications
Brand: Honda
Model: HRX217K5VKA
Product type: Self-propelled walk-behind gas lawn mower
Engine: Honda GCV190, 4-stroke, 187 cc
Starting system: Recoil
Drive: Select Drive variable speed
Cutting width: 21 in.
Deck: NeXite composite
Cutting system: MicroCut twin blades
Cutting-height range: 0.75–4 in.
Height settings: 7
Mowing modes: Mulch, bag, rear discharge, leaf shred
Grass bag capacity: 2.5 bushels
Wheels: 9 in., ball-bearing
Handle-height positions: 3
Residential warranty: 5 years

Specifications shown are for model HRX217K5VKA. Check the product listing for included accessories, condition, and warranty coverage.`;

async function makeIsolatedCheckoutLink(): Promise<string> {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ locale: 'en-US' });
    try {
      const page = await context.newPage();
      await page.goto(offerUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
      const amount = page.locator('input[type="number"]').first();
      await amount.waitFor({ state: 'visible', timeout: 30000 });
      const minimum = Number(await amount.getAttribute('min'));
      if (Number.isFinite(minimum) && price < minimum) {
        throw new Error(`Buy Me a Coffee minimum is $${minimum}, above the product price of $${price}.`);
      }
      await amount.fill(price.toFixed(2));
      let button = page.getByRole('button', { name: 'Add to cart' }).first();
      if (!(await button.count())) button = page.getByRole('button', { name: /agregar al carrito/i }).first();
      await button.waitFor({ state: 'visible', timeout: 15000 });
      if (!(await button.isEnabled())) throw new Error('Buy Me a Coffee did not enable checkout for the entered price.');
      await Promise.all([
        page.waitForURL(checkoutPattern, { timeout: 60000 }),
        button.click(),
      ]);
      const checkoutLink = page.url();
      if (!checkoutPattern.test(checkoutLink)) throw new Error('Unexpected Buy Me a Coffee checkout URL.');
      return checkoutLink;
    } finally {
      await context.close();
    }
  } finally {
    await browser.close();
  }
}

async function main() {
  const existing = await supabase.from('products').select('id,slug')
    .or(`slug.eq.${slug},meta->>mpn.eq.HRX217K5VKA`).limit(2);
  if (existing.error) throw existing.error;
  if (existing.data.length) throw new Error(`A matching product already exists: ${existing.data.map((item) => item.slug).join(', ')}`);

  const seller = await supabase.from('sellers').select('id,name').eq('id', sellerId).single();
  if (seller.error) throw seller.error;
  if (seller.data.name !== 'Bernady Krzysztof') throw new Error(`Unexpected seller record: ${seller.data.name}`);

  const checkoutLink = await makeIsolatedCheckoutLink();
  const imageUrls: string[] = [];
  const seen = new Set<string>();
  for (const [index, imageUrl] of sourceImages.entries()) {
    const response = await fetch(imageUrl, { headers: { 'user-agent': 'Mozilla/5.0 Takimia catalog import' } });
    if (!response.ok) throw new Error(`Gallery image ${index + 1} returned HTTP ${response.status}.`);
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.startsWith('image/')) throw new Error(`Gallery image ${index + 1} has invalid content type.`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length < 10000) throw new Error(`Gallery image ${index + 1} is unexpectedly small.`);
    const hash = createHash('sha256').update(bytes).digest('hex');
    if (seen.has(hash)) continue;
    seen.add(hash);
    const path = `${slug}/image-${hash.slice(0, 16)}.jpg`;
    const upload = await supabase.storage.from('product-images').upload(path, bytes, {
      contentType: 'image/jpeg',
      upsert: true,
    });
    if (upload.error) throw new Error(`Image upload ${index + 1} failed: ${upload.error.message}`);
    const publicUrl = supabase.storage.from('product-images').getPublicUrl(path).data.publicUrl;
    const check = await fetch(publicUrl, { method: 'HEAD' });
    if (!check.ok) throw new Error(`Stored image ${index + 1} returned HTTP ${check.status}.`);
    imageUrls.push(publicUrl);
  }
  if (!imageUrls.length) throw new Error('No product images were stored.');

  const payload = {
    id: slug,
    slug,
    title: 'Honda HRX217K5VKA 21-Inch Self-Propelled Gas Lawn Mower, 187cc',
    description,
    price,
    images: imageUrls,
    condition: 'New',
    category: 'Lawn Mowers',
    brand: 'Honda',
    payee_email: '',
    checkout_link: checkoutLink,
    checkout_flow: 'buymeacoffee',
    currency: 'USD',
    rating: 0,
    review_count: 0,
    reviews: [],
    meta: {
      ...cleanImportMeta(null),
      published: false,
      gmc_enabled: false,
      model_number: 'HRX217K5VKA',
      mpn: 'HRX217K5VKA',
      specifications_source: 'https://powerequipment.honda.com/lawn-mowers/hrx-series-lawn-mowers',
      source_url: sourceUrl,
      source_list_price: price,
      inventory_review_required: true,
      product_image_review_required: true,
    },
    in_stock: false,
    is_featured: false,
    listed_by: 'jebbar',
    seller_id: sellerId,
    collections: ['Lawn Mowers', 'Gas Lawn Mowers', 'Outdoor Power Equipment'],
    published: false,
  };

  const saved = await supabase.from('products').insert(payload)
    .select('id,slug,title,price,images,checkout_link,checkout_flow,seller_id,published,in_stock,meta').single();
  if (saved.error) throw saved.error;
  const product = saved.data;
  if (product.price !== 388.9 || product.published !== false || product.meta?.published !== false ||
      product.meta?.gmc_enabled !== false || product.in_stock !== false || product.seller_id !== sellerId ||
      product.images.length !== imageUrls.length || product.checkout_flow !== 'buymeacoffee' ||
      product.checkout_link !== checkoutLink || product.images.some((url: string) => !url.includes('/product-images/'))) {
    throw new Error('Post-insert verification failed.');
  }

  console.log(JSON.stringify({
    result: 'created',
    slug: product.slug,
    title: product.title,
    price: product.price,
    model: product.meta.model_number,
    images: product.images.length,
    seller: seller.data.name,
    published: product.published,
    inStock: product.in_stock,
    gmcEnabled: product.meta.gmc_enabled,
    checkoutFlow: product.checkout_flow,
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
