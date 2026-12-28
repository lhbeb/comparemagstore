import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { cleanImportMeta } from './clean-import-meta';

dotenv.config({ path: '.env.local' });

const slug = 'toro-18-power-curve-15-amp-electric-snow-blower-38381';
const sourceListPrice = 136.95;
const price = Math.round(sourceListPrice * 0.97 * 100) / 100;
const sellerId = 'c4d811e1-04f7-47d2-8115-3f1f329bd86a';
const offerUrl = 'https://buymeacoffee.com/bernadykrzysztof/e/582241';
const checkoutPattern = /^https:\/\/(www\.)?buymeacoffee\.com\/[^/]+\/extras\/checkout\//i;
const sourceImages = [
  'http://bravul.us/wp-content/uploads/2026/10/Thumb_739a9835-bf92-4fda-bede-3c891be17c64.jpg',
  'http://bravul.us/wp-content/uploads/2026/10/Thumb_ec0cab71-7901-427f-a6c3-0a219d64d6f4.jpg',
  'http://bravul.us/wp-content/uploads/2026/10/Thumb_cea03f34-fce7-47ef-8674-34ed44065fb2.jpg',
  'http://bravul.us/wp-content/uploads/2026/10/Thumb_f24eb3a6-30d1-47df-ac54-b3754a230e49.jpg',
  'http://bravul.us/wp-content/uploads/2026/10/Thumb_8efef15e-8bf3-4a02-b09c-7112ccd96bec.jpg',
  'http://bravul.us/wp-content/uploads/2026/10/Thumb_ed0aa87d-7442-4022-9d43-427b74915b63.jpg',
  'http://bravul.us/wp-content/uploads/2026/10/Thumb_9c07f3e2-b7d5-40c0-a54c-8f88559ee8e3.jpg',
  'http://bravul.us/wp-content/uploads/2026/10/Thumb_cf61c9fb-271d-4a89-8da8-21fd71f18b08.jpg',
  'http://bravul.us/wp-content/uploads/2026/10/Thumb_5654a105-4e61-4969-9fad-4a7e97a465a4.jpg',
  'http://bravul.us/wp-content/uploads/2026/10/Thumb_94615f13-9eeb-4934-ac1b-895166a3908e.jpg',
  'http://bravul.us/wp-content/uploads/2026/10/Thumb_3fb15ee5-f456-479a-8880-9a6b936ae362.jpg',
  'http://bravul.us/wp-content/uploads/2026/10/Thumb_3ac418bb-f0ac-4965-bd51-c9d1c5333a9a.jpg',
];

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !serviceRoleKey) throw new Error('Missing Takimia Supabase credentials.');
const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const description = `## Toro 18 in. Power Curve 15 Amp Electric Snow Blower

**Model:** \`38381\`

Clear patios, decks, sidewalks, and small paved driveways with a lightweight corded snow blower designed for light, fluffy snow. Toro’s Power Curve rotor helps move snow through the housing, while the quick-turn chute lever and locking deflector let you control the discharge direction and height from behind the machine.

### Highlights

- 15 amp series-wound electric motor
- Clears an 18-inch-wide path
- 12-inch intake height
- Throws snow up to 30 feet, depending on conditions
- Moves up to 700 pounds of snow per minute
- Quick-turn chute lever with 180-degree rotation
- Locking deflector adjusts the discharge height
- Push-drive, single-stage design for paved surfaces
- Lightweight 29-pound construction
- Toro two-year limited warranty, subject to the manufacturer’s terms

### Specifications

| Specification | Details |
| --- | --- |
| Brand | Toro |
| Model | \`38381\` |
| Product type | Corded electric single-stage snow blower |
| Motor | 15 amp series-wound electric |
| Clearing width | 18 in. |
| Intake height | 12 in. |
| Auger diameter | 7 in. |
| Chute rotation | 180 degrees |
| Maximum throw distance | Up to 30 ft. |
| Rated snow capacity | Up to 700 lb. per minute |
| Recommended surface | Paved |
| Weight | 29 lb. |

An outdoor-rated extension cord is required and is not represented as included unless specifically listed with the order. Performance and throw distance vary with snow and surface conditions. Follow the operator’s manual for electrical safety, clearing obstructions, operation, and storage.`;

async function makeCheckoutLink(): Promise<string> {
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
      const addToCart = page.getByRole('button', { name: 'Add to cart' }).first();
      await addToCart.waitFor({ state: 'visible', timeout: 15000 });
      if (!(await addToCart.isEnabled())) throw new Error('Buy Me a Coffee did not enable checkout.');
      await Promise.all([
        page.waitForURL(checkoutPattern, { timeout: 60000 }),
        addToCart.click(),
      ]);
      const checkoutLink = page.url();
      if (!checkoutPattern.test(checkoutLink)) throw new Error(`Unexpected checkout URL: ${checkoutLink}`);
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
    .or(`slug.eq.${slug},meta->>mpn.eq.38381`).limit(2);
  if (existing.error) throw existing.error;
  if (existing.data.length) {
    throw new Error(`A matching product already exists: ${existing.data.map((item) => item.slug).join(', ')}`);
  }

  const seller = await supabase.from('sellers').select('id,name,username').eq('id', sellerId).single();
  if (seller.error) throw seller.error;
  if (seller.data.name !== 'Takimia' || seller.data.username !== 'takimia') {
    throw new Error(`Unexpected seller record: ${seller.data.name} (@${seller.data.username})`);
  }

  const checkoutLink = await makeCheckoutLink();
  const imageUrls: string[] = [];
  const seen = new Set<string>();
  for (const [index, imageUrl] of sourceImages.entries()) {
    const response = await fetch(imageUrl, {
      headers: { 'user-agent': 'Mozilla/5.0 Takimia catalog import' },
    });
    if (!response.ok) throw new Error(`Gallery image ${index + 1} returned HTTP ${response.status}.`);
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.startsWith('image/')) throw new Error(`Gallery image ${index + 1} is not an image.`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length < 10_000) throw new Error(`Gallery image ${index + 1} is unexpectedly small.`);
    const hash = createHash('sha256').update(bytes).digest('hex');
    if (seen.has(hash)) continue;
    seen.add(hash);
    const objectPath = `${slug}/image-${hash.slice(0, 16)}.jpg`;
    const upload = await supabase.storage.from('product-images').upload(objectPath, bytes, {
      contentType: 'image/jpeg',
      upsert: true,
    });
    if (upload.error) throw new Error(`Gallery image ${index + 1} upload failed: ${upload.error.message}`);
    const publicUrl = supabase.storage.from('product-images').getPublicUrl(objectPath).data.publicUrl;
    const check = await fetch(publicUrl, { method: 'HEAD' });
    if (!check.ok) throw new Error(`Stored image ${index + 1} returned HTTP ${check.status}.`);
    imageUrls.push(publicUrl);
  }
  if (imageUrls.length !== sourceImages.length) {
    throw new Error(`Expected ${sourceImages.length} unique images, found ${imageUrls.length}.`);
  }

  const payload = {
    id: slug,
    slug,
    title: 'Toro 18 in. Power Curve 15 Amp Electric Snow Blower - 38381',
    description,
    price,
    images: imageUrls,
    condition: 'Brand New',
    category: 'Snow Blowers',
    brand: 'Toro',
    payee_email: '',
    checkout_link: checkoutLink,
    checkout_flow: 'buymeacoffee',
    currency: 'USD',
    rating: 0,
    review_count: 0,
    reviews: [],
    meta: {
      ...cleanImportMeta(null),
      published: true,
      gmc_enabled: false,
      rotate_links: false,
      checkout_links: [checkoutLink],
      targetMarket: 'us',
      model_number: '38381',
      mpn: '38381',
      sku: '4793311088',
      gmc_color: 'Red',
      gmc_size: '18 in. clearing width',
      gmc_product_type: 'Home & Garden > Lawn & Garden > Outdoor Power Equipment > Snow Blowers',
      specifications_source: 'https://www.toro.com/product/38381',
      source_list_price: sourceListPrice,
      price_adjustment_percent: 3,
    },
    in_stock: true,
    is_featured: false,
    listed_by: 'jebbar',
    seller_id: sellerId,
    collections: ['Snow Blowers', 'Outdoor Power Equipment', 'Winter Equipment'],
    published: true,
  };

  const saved = await supabase.from('products').insert(payload)
    .select('id,slug,title,price,description,images,checkout_link,checkout_flow,seller_id,published,in_stock,meta').single();
  if (saved.error) throw saved.error;
  const product = saved.data;
  if (Number(product.price) !== price || product.published !== true || product.meta?.published !== true ||
      product.meta?.gmc_enabled !== false || product.in_stock !== true || product.seller_id !== sellerId ||
      product.images.length !== sourceImages.length || product.checkout_flow !== 'buymeacoffee' ||
      product.checkout_link !== checkoutLink || product.meta?.checkout_links?.[0] !== checkoutLink ||
      !product.description.startsWith('## ') || product.meta?.model_number !== '38381' ||
      product.images.some((url: string) => !url.includes('/product-images/'))) {
    throw new Error('Post-insert verification failed.');
  }

  console.log(JSON.stringify({
    result: 'created',
    slug: product.slug,
    title: product.title,
    sourceListPrice,
    price: product.price,
    model: product.meta.model_number,
    imageCount: product.images.length,
    seller: seller.data.name,
    published: product.published,
    inStock: product.in_stock,
    gmcEnabled: product.meta.gmc_enabled,
    checkoutFlow: product.checkout_flow,
    checkoutLink: product.checkout_link,
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
