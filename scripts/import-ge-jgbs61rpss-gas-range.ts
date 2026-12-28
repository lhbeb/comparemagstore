import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { cleanImportMeta } from './clean-import-meta';

dotenv.config({ path: '.env.local' });

const sourcePrice = 354.38;
const price = Math.round(sourcePrice * 0.98 * 100) / 100;
const slug = 'ge-jgbs61rpss-30-inch-freestanding-gas-range-stainless-steel';
const sourceImages = [
  'https://www.prioka.shop/cdn/shop/files/ge-30-inch-freestanding-gas-range-with-48-cu-ft-oven-stainless-steel-jgbs61rpss-4062796.webp?v=1789589418&width=1946',
  'https://www.prioka.shop/cdn/shop/files/ge-30-inch-freestanding-gas-range-with-48-cu-ft-oven-stainless-steel-jgbs61rpss-8019460.webp?v=1789589418&width=1946',
  'https://www.prioka.shop/cdn/shop/files/ge-30-inch-freestanding-gas-range-with-48-cu-ft-oven-stainless-steel-jgbs61rpss-8415525.webp?v=1789589417&width=1946',
  'https://www.prioka.shop/cdn/shop/files/ge-30-inch-freestanding-gas-range-with-48-cu-ft-oven-stainless-steel-jgbs61rpss-8872284.webp?v=1789589417&width=1946',
  'https://www.prioka.shop/cdn/shop/files/ge-30-inch-freestanding-gas-range-with-48-cu-ft-oven-stainless-steel-jgbs61rpss-2526563.webp?v=1789589418&width=1946',
  'https://www.prioka.shop/cdn/shop/files/ge-30-inch-freestanding-gas-range-with-48-cu-ft-oven-stainless-steel-jgbs61rpss-9912322.webp?v=1789589418&width=1946',
];
const offerUrl = 'https://buymeacoffee.com/paulamadeus/e/585794';
const checkoutPattern = /^https:\/\/(www\.)?buymeacoffee\.com\/[^/]+\/extras\/checkout\//i;
const sellerId = '20b2cfa3-576c-493d-a9eb-4867ec60412b';
const specificationsSource = 'https://www.geappliances.com/appliance/ge-30-free-standing-gas-range-jgbs61rpss';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !serviceRoleKey) throw new Error('Missing Takimia Supabase credentials.');
const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const description = `## GE 30 in. Freestanding Gas Range with 4.8 cu. ft. Oven – Stainless Steel (JGBS61RPSS)

The GE JGBS61RPSS is a 30-inch freestanding natural-gas range with a 4.8 cu. ft. standard-clean oven and a four-burner sealed cooktop. Its four burners provide different heat levels for everyday cooking: two 9,500 BTU burners, a 13,000 BTU burner, and a 5,000 BTU Precise Simmer burner. Continuous heavy-steel grates span the cooktop to support moving cookware between burners.

The oven uses traditional cooking and includes an in-oven broil function. Two flat nickel oven racks can be positioned among six rack positions. Electronic ignition lights the gas burners. The stainless-steel finish is paired with stainless-appearance control knobs, a designer-style handle, and a large oven-door window. A broiler drawer is located beneath the oven.

This model is designed for natural gas. GE lists an LP conversion kit as included; conversion must be completed according to GE instructions by a qualified installer. Verify the kitchen's gas connection, electrical outlet, clearances, and opening dimensions before ordering. The oven uses standard cleaning rather than a self-clean cycle. GE identifies this model as no longer being manufactured, so confirm seller inventory, condition, delivery, and warranty coverage before purchase.

### Product highlights

- 30-inch freestanding natural-gas range
- 4.8 cu. ft. oven capacity
- Four sealed burners: 13,000 BTU, two 9,500 BTU, and 5,000 BTU Precise Simmer
- Continuous heavy-steel cooktop grates
- Traditional oven cooking with in-oven broil
- Standard-clean oven
- Two flat nickel racks and six rack positions
- Electronic ignition
- Stainless-steel appearance with large oven window
- Broiler drawer
- LP conversion kit listed by GE as included; qualified installation required

### Specifications

| Specification | Details |
|---|---|
| Brand | GE |
| Model / MPN | JGBS61RPSS |
| Appliance type | Freestanding gas range |
| Fuel type | Natural gas |
| Overall width | 30 in. |
| Oven capacity | 4.8 cu. ft. |
| Cooktop | Four sealed burners with continuous heavy-steel grates |
| Left-front burner | 9,500 BTU |
| Left-rear burner | 9,500 BTU |
| Right-front burner | 13,000 BTU |
| Right-rear burner | 5,000 BTU Precise Simmer |
| Oven cooking | Traditional bake; in-oven broil |
| Oven cleaning | Standard clean |
| Oven racks | Two flat nickel racks; six rack positions |
| Ignition | Electronic |
| Drawer | Broiler drawer |
| Dimensions (H × W × D) | 46.25 × 30 × 28.75 in. |
| Net weight | 150 lb |
| LP conversion | Conversion kit listed as included; installer conversion required |

Specifications are for model JGBS61RPSS. Installation, gas conversion, and connection work must follow GE's current instructions and applicable local codes. Package accessories, delivery, installation, and warranty coverage should be confirmed in the order details.`;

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
        throw new Error(`Buy Me a Coffee minimum is $${minimum}, above this product price of $${price}.`);
      }
      await amount.fill(price.toFixed(2));
      let button = page.getByRole('button', { name: 'Add to cart' }).first();
      if (!(await button.count())) button = page.getByRole('button', { name: /agregar al carrito/i }).first();
      await button.waitFor({ state: 'visible', timeout: 15000 });
      if (!(await button.isEnabled())) throw new Error('Buy Me a Coffee did not enable checkout at the entered price.');
      await Promise.all([
        page.waitForURL(checkoutPattern, { timeout: 60000 }),
        button.click(),
      ]);
      const link = page.url();
      if (!checkoutPattern.test(link)) throw new Error(`Unexpected checkout URL: ${link}`);
      return link;
    } finally {
      await context.close();
    }
  } finally {
    await browser.close();
  }
}

async function main() {
  const existing = await supabase.from('products').select('id,slug')
    .eq('slug', slug).maybeSingle();
  if (existing.error) throw existing.error;
  if (existing.data) throw new Error(`Product ${slug} already exists; refusing to overwrite it.`);

  const seller = await supabase.from('sellers').select('id,name').eq('id', sellerId).single();
  if (seller.error) throw seller.error;
  if (seller.data.name !== 'Bernady Krzysztof') throw new Error(`Unexpected seller record: ${seller.data.name}`);

  console.log(`Generating an isolated Buy Me a Coffee checkout link at $${price}...`);
  const checkoutLink = await makeIsolatedCheckoutLink();

  const imageUrls: string[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < sourceImages.length; index += 1) {
    const response = await fetch(sourceImages[index], {
      headers: { 'user-agent': 'Mozilla/5.0 Takimia catalog import' },
    });
    if (!response.ok) throw new Error(`Gallery image ${index + 1} returned HTTP ${response.status}.`);
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.startsWith('image/')) throw new Error(`Gallery image ${index + 1} has invalid content type ${contentType}.`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length < 10000) throw new Error(`Gallery image ${index + 1} is unexpectedly small (${bytes.length} bytes).`);
    const hash = createHash('sha256').update(bytes).digest('hex');
    if (seen.has(hash)) continue;
    seen.add(hash);
    const extension = contentType.includes('png') ? 'png' : contentType.includes('webp') ? 'webp' : 'jpg';
    const objectPath = `${slug}/image-${hash.slice(0, 16)}.${extension}`;
    const upload = await supabase.storage.from('product-images').upload(objectPath, bytes, {
      contentType,
      upsert: true,
    });
    if (upload.error) throw new Error(`Image upload ${index + 1} failed: ${upload.error.message}`);
    const publicUrl = supabase.storage.from('product-images').getPublicUrl(objectPath).data.publicUrl;
    const imageCheck = await fetch(publicUrl, { method: 'HEAD' });
    if (!imageCheck.ok) throw new Error(`Stored image ${index + 1} returned ${imageCheck.status}.`);
    imageUrls.push(publicUrl);
    console.log(`Stored gallery image ${imageUrls.length}: ${bytes.length} bytes.`);
  }
  if (!imageUrls.length) throw new Error('No distinct product gallery images were stored.');

  const payload = {
    id: slug,
    slug,
    title: 'GE JGBS61RPSS 30 in. Freestanding Gas Range, 4.8 cu. ft., Stainless Steel',
    description,
    price,
    images: imageUrls,
    condition: 'New',
    category: 'Home Appliances',
    brand: 'GE',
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
      model_number: 'JGBS61RPSS',
      mpn: 'JGBS61RPSS',
      specifications_source: specificationsSource,
      source_list_price: sourcePrice,
      price_review_required: true,
      inventory_review_required: true,
    },
    in_stock: false,
    is_featured: false,
    listed_by: 'jebbar',
    seller_id: sellerId,
    collections: ['Ranges', 'Gas Ranges', 'Kitchen Appliances'],
    published: false,
  };

  const saved = await supabase.from('products').insert(payload)
    .select('id,slug,title,price,images,checkout_link,checkout_flow,seller_id,collections,published,in_stock,meta').single();
  if (saved.error) throw saved.error;
  const data = saved.data;
  if (data.published !== false || data.meta?.published !== false || data.meta?.gmc_enabled !== false ||
      data.checkout_flow !== 'buymeacoffee' || data.checkout_link !== checkoutLink || data.seller_id !== sellerId ||
      data.images.length !== imageUrls.length || data.price !== price || data.in_stock !== false ||
      data.images.some((url: string) => !url.includes('/product-images/'))) {
    throw new Error('Post-insert verification failed.');
  }
  console.log(JSON.stringify({
    result: 'created',
    id: data.id,
    slug: data.slug,
    title: data.title,
    price: data.price,
    sourceListPrice: sourcePrice,
    imageCount: data.images.length,
    seller: seller.data.name,
    published: data.published,
    inStock: data.in_stock,
    gmcEnabled: data.meta.gmc_enabled,
    checkoutFlow: data.checkout_flow,
    checkoutLink: data.checkout_link,
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
