import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { cleanImportMeta } from './clean-import-meta';

dotenv.config({ path: '.env.local' });

const slug = 'suncast-tremont-bms8100-8x10-resin-storage-shed';
const price = 544.5;
const sourceUrl = 'https://pateora.com/product/suncast-tremont-8x10-bms8100-outdoor-resin-storage-shed/';
const sourceImages = [
  '1-25-1-700x700-1-1-1',
  '4-24-1-700x677-1-1-1',
  '2-24-1-700x700-1-1-1',
  '5-23-1-700x700-1-1-1',
  '6-21-1-700x700-1-1-1',
  '3-23-1-700x700-1-1-1',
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

const description = `The Suncast Tremont BMS8100 is an 8 ft. x 10 ft. outdoor storage shed built from metal-reinforced, multi-wall resin panels. Its weather-resistant construction is designed for outdoor storage with low routine maintenance. A reinforced resin floor supports storage of lawn equipment and other heavier items when the shed is assembled on a suitable, level foundation.

The double-door entry provides a 60 in. wide by 72 in. high opening. Six roof skylights and large door windows bring daylight into the interior, while functional vents support air circulation. Two adjustable corner shelves are included. The metal handles accept a padlock (padlock sold separately). The shingle-style roof panels have metal reinforcement.

Specifications
Brand: Suncast
Product line: Tremont
Model: BMS8100
Product type: Outdoor resin storage shed
Nominal size: 8 ft. x 10 ft.
Exterior dimensions: 8 ft. 4.5 in. W x 10 ft. 2.25 in. D x 8 ft. 7 in. H
Interior dimensions: 7 ft. 9 in. W x 9 ft. 9 in. D x 8 ft. 4.5 in. H
Storage capacity: 547 cu. ft.
Door opening: 60 in. W x 72 in. H
Construction: Metal-reinforced, multi-wall resin panels
Roof: Gable style with shingle-texture panels and metal reinforcement
Daylighting: 6 roof skylights and door windows
Ventilation: Functional vents
Floor: Reinforced resin floor included
Included storage: 2 adjustable corner shelves
Colors: Vanilla walls, Stoney doors, Slate roof, Black floor
Locking: Padlock-ready metal handles; padlock not included
Warranty: 10-year limited manufacturer warranty; conditions apply

Assembly is required. Suncast recommends preparing a flat, level foundation and anchoring the shed according to the assembly instructions. Review local placement, permit, and foundation requirements before installation.`;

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
    .or(`slug.eq.${slug},meta->>mpn.eq.BMS8100`).limit(2);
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
    title: 'Suncast Tremont BMS8100 8 ft. x 10 ft. Resin Storage Shed',
    description,
    price,
    images: imageUrls,
    condition: 'New',
    category: 'Outdoor Storage Sheds',
    brand: 'Suncast',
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
      model_number: 'BMS8100',
      mpn: 'BMS8100',
      specifications_source: 'https://suncast.com/outdoor-storage/sheds/storage-sheds/tremont-storage-shed-bms8100.html',
      source_url: sourceUrl,
      source_list_price: price,
      inventory_review_required: true,
    },
    in_stock: false,
    is_featured: false,
    listed_by: 'jebbar',
    seller_id: sellerId,
    collections: ['Outdoor Storage', 'Storage Sheds', 'Garden & Outdoor'],
    published: false,
  };

  const saved = await supabase.from('products').insert(payload)
    .select('id,slug,title,price,images,checkout_link,checkout_flow,seller_id,published,in_stock,meta').single();
  if (saved.error) throw saved.error;
  const product = saved.data;
  if (product.price !== 544.5 || product.published !== false || product.meta?.published !== false ||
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
