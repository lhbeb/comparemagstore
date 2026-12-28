import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { cleanImportMeta } from './clean-import-meta';

dotenv.config({ path: '.env.local' });

const slug = 'craftsman-t100-36-inch-gas-riding-lawn-mower-cmxgram201302';
const price = 399.9;
const sourceUrl = 'https://pateora.com/product/craftsman-t100-36-inch-11-5-hp-gas-riding-lawn-mower/';
const sourceImages = Array.from({ length: 7 }, (_, index) => {
  const suffix = index === 0 ? '' : `_${index}`;
  return `https://pateora.com/wp-content/uploads/2026/04/CRAFTSMAN_t100${suffix}.jpg`;
});
const offerUrl = 'https://buymeacoffee.com/paulamadeus/e/585794';
const checkoutPattern = /^https:\/\/(www\.)?buymeacoffee\.com\/[^/]+\/extras\/checkout\//i;
const sellerId = '20b2cfa3-576c-493d-a9eb-4867ec60412b';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !serviceRoleKey) throw new Error('Missing Takimia Supabase credentials.');
const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const description = `The CRAFTSMAN T100 CMXGRAM201302 is a compact, front-engine riding mower with a 36-inch reinforced stamped-steel cutting deck. Its 11.5 HP Briggs & Stratton single-cylinder gasoline engine powers a 7-speed gear-drive transmission. The 36-inch deck is sized to fit through many gates and tight access areas, while an 18-inch turning radius helps maneuver around lawn obstacles.

An adjustable low-back seat and ergonomically positioned controls support seated operation. The mower includes a mulching kit and Turf Saver wheels. Craftsman lists the T100 for mowing lawns up to approximately one acre and specifies a 3-year limited warranty.

Specifications
Brand: CRAFTSMAN
Model: T100
Model number: CMXGRAM201302
Product type: Front-engine gas riding mower
Engine: Briggs & Stratton, single cylinder
Rated power: 11.5 HP
Cutting deck: 36 in., reinforced stamped steel
Transmission: 7-speed gear drive
Turning radius: 18 in.
Cutting blades: 2
Maximum cutting height: 3.75 in.
Included accessory: Mulching kit
Seat: Adjustable low-back
Recommended lawn area: Up to approximately 1 acre
Warranty: 3-year limited manufacturer warranty

Specifications and included equipment are for model CMXGRAM201302. Review the product listing for condition, assembly, delivery, and warranty details before purchase.`;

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
    .or(`slug.eq.${slug},meta->>mpn.eq.CMXGRAM201302`).limit(2);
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
    title: 'CRAFTSMAN T100 36-Inch 11.5 HP Gas Riding Mower - CMXGRAM201302',
    description,
    price,
    images: imageUrls,
    condition: 'New',
    category: 'Lawn Mowers',
    brand: 'CRAFTSMAN',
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
      model_number: 'CMXGRAM201302',
      mpn: 'CMXGRAM201302',
      specifications_source: 'https://www.craftsman.com/en-us/product/cmxgram201302/36-115-hp-gear-drive-riding-mower-t100',
      source_url: sourceUrl,
      source_list_price: price,
      inventory_review_required: true,
    },
    in_stock: false,
    is_featured: false,
    listed_by: 'jebbar',
    seller_id: sellerId,
    collections: ['Lawn Mowers', 'Riding Lawn Mowers', 'Outdoor Power Equipment'],
    published: false,
  };

  const saved = await supabase.from('products').insert(payload)
    .select('id,slug,title,price,images,checkout_link,checkout_flow,seller_id,published,in_stock,meta').single();
  if (saved.error) throw saved.error;
  const product = saved.data;
  if (product.price !== 399.9 || product.published !== false || product.meta?.published !== false ||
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
