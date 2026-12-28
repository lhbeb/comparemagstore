import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { cleanImportMeta } from './clean-import-meta';

dotenv.config({ path: '.env.local' });

const slug = 'delonghi-magnifica-start-ecam22260bg';
const price = 159;
const sourceUrl = 'https://www.delonghi.com/en/p/magnifica-start-magnifica-start-automatic-coffee-maker-ecam222.60.bg/ECAM222.60.BG.html?pid=0132217143';
const sourceImages = ['271843', '272750', '244958', '271845', '273619', '287566']
  .map((id) => `https://dam.delonghi.com/902x902/assets/${id}`);
const offerUrl = 'https://buymeacoffee.com/paulamadeus/e/585794';
const checkoutPattern = /^https:\/\/(www\.)?buymeacoffee\.com\/[^/]+\/extras\/checkout\//i;
const sellerId = '20b2cfa3-576c-493d-a9eb-4867ec60412b';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !serviceRoleKey) throw new Error('Missing Takimia Supabase credentials.');
const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const description = `The De’Longhi Magnifica Start ECAM222.60.BG is a fully automatic bean-to-cup coffee maker in a glossy black finish. It grinds whole beans immediately before brewing and also accepts pre-ground coffee. Choose espresso, coffee, cappuccino, or hot water from its soft-touch control panel.

LatteCrema Hot Technology automatically froths milk to create fine, rich foam for cappuccino. A one-touch cleaning function rinses the milk system after use. The machine includes a 250 g bean container, a 1.8 L water tank, a 15-bar pump, twin-shot preparation, adjustable water-hardness settings, and support for a compatible water filter. Coffee length can be customized.

Product specifications
Brand: De’Longhi
Model: ECAM222.60.BG
Product type: Fully automatic bean-to-cup coffee maker
Color and finish: Black, glossy
Available drinks: Espresso, coffee, cappuccino, hot water
Milk system: LatteCrema Hot
Bean container: 250 g
Water tank capacity: 1.8 L
Pump pressure: 15 bar
Controls: Soft-touch panel
Power: 1450 W
Dimensions (W × D × H): 240 × 440 × 350 mm
Weight: 9.2 kg
Coffee options: Whole beans and pre-ground coffee
Additional functions: Twin shot, customized coffee length, programmable water hardness, compatible water filter

Specifications are for model ECAM222.60.BG. Check the product listing and the manufacturer’s documentation for electrical compatibility and included accessories before purchase.`;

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
    .or(`slug.eq.${slug},meta->>mpn.eq.ECAM222.60.BG`).limit(2);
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
    title: 'De’Longhi Magnifica Start Automatic Coffee Maker with LatteCrema Hot, Black - ECAM222.60.BG',
    description,
    price,
    images: imageUrls,
    condition: 'New',
    category: 'Coffee Makers',
    brand: 'De’Longhi',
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
      model_number: 'ECAM222.60.BG',
      mpn: 'ECAM222.60.BG',
      specifications_source: sourceUrl,
      inventory_review_required: true,
    },
    in_stock: false,
    is_featured: false,
    listed_by: 'jebbar',
    seller_id: sellerId,
    collections: ['Coffee Makers', 'Automatic Coffee Makers', 'Kitchen Appliances'],
    published: false,
  };

  const saved = await supabase.from('products').insert(payload)
    .select('id,slug,title,price,images,checkout_link,checkout_flow,seller_id,published,in_stock,meta').single();
  if (saved.error) throw saved.error;
  const product = saved.data;
  if (product.price !== 159 || product.published !== false || product.meta?.published !== false ||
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
