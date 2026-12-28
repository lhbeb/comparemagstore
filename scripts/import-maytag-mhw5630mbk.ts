import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { cleanImportMeta } from './clean-import-meta';

dotenv.config({ path: '.env.local' });

const sourcePrice = 510.99;
const price = Math.round(sourcePrice * 0.98 * 100) / 100;
const slug = 'maytag-mhw5630mbk-front-load-washer-volcano-black';
const sourceImages = [
  'https://lawnixa.com/wp-content/uploads/2026/09/6512747_sd-1.jpg',
  'https://lawnixa.com/wp-content/uploads/2026/09/6512747cv3d-1.jpg',
  'https://lawnixa.com/wp-content/uploads/2026/09/6512747cv2d-1.jpg',
  'https://lawnixa.com/wp-content/uploads/2026/09/6512747cv16d-1.jpg',
  'https://lawnixa.com/wp-content/uploads/2026/09/6512747cv14d-1.jpg',
  'https://lawnixa.com/wp-content/uploads/2026/09/6512747cv15d-1.jpg',
  'https://lawnixa.com/wp-content/uploads/2026/09/6512747cv13d-1.jpg',
  'https://lawnixa.com/wp-content/uploads/2026/09/6512747cv12d-1.jpg',
  'https://lawnixa.com/wp-content/uploads/2026/09/6512747cv6d-1.jpg',
  'https://lawnixa.com/wp-content/uploads/2026/09/6512747cv11d-1.jpg',
  'https://lawnixa.com/wp-content/uploads/2026/09/6512747cv5d-1.jpg',
  'https://lawnixa.com/wp-content/uploads/2026/09/6512747cv4d-1.jpg',
  'https://lawnixa.com/wp-content/uploads/2026/09/6512747cv1d-1.jpg',
];
const offerUrl = 'https://buymeacoffee.com/paulamadeus/e/585794';
const checkoutPattern = /^https:\/\/(www\.)?buymeacoffee\.com\/[^/]+\/extras\/checkout\//i;
const sellerId = '20b2cfa3-576c-493d-a9eb-4867ec60412b';
const specificationsSource = 'https://www.maytag.com/washers-and-dryers/stackable-laundry/p.front-load-washer-with-extra-power-and-12-hr-fresh-spin-option-4.5-cu.-ft.mhw5630mbk.html';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !serviceRoleKey) throw new Error('Missing Takimia Supabase credentials.');
const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const description = `## Maytag 4.5 cu. ft. Front-Load Washer with Extra Power and 12-Hr Fresh Spin – Volcano Black

This 4.5 cu. ft. Maytag front-load washer combines an Extra Power option with a 12-Hr Fresh Spin option for household laundry. Extra Power adds an intense pre-wash and extra agitation to help address stains. When a finished load cannot be moved promptly, Fresh Spin periodically tumbles it for up to 12 hours to help reduce wrinkles.

The Quick Wash cycle is designed for small, lightly soiled loads and can complete a 3 lb load in about 15 minutes under the manufacturer's stated test conditions. A Steam option is available on select cycles. The internal heater raises wash-water temperature to support detergent performance, while the Wrinkle Control cycle uses warm water and lower spin speeds. Late Add lets you pause a cycle to add forgotten items, and Cycle Memory retains the last selected options for a cycle.

The stainless-steel wash basket and direct-drive motor are covered by Maytag's 10-year limited parts warranty, subject to the manufacturer's terms. Use the Clean Washer with affresh cycle for periodic tub care. Review the owner's manual and manufacturer warranty for operating guidance, compatibility, and coverage details.

### Product highlights

- 4.5 cu. ft. front-load capacity
- Extra Power option with pre-wash and added agitation
- 12-Hr Fresh Spin option with periodic tumbling after a cycle
- Quick Wash cycle: approximately 15 minutes for a 3 lb lightly soiled load, per Maytag
- Steam option on select cycles
- Internal heater and Wrinkle Control cycle
- Late Add feature and Cycle Memory
- Clean Washer with affresh cycle
- Volcano Black finish

### Specifications

| Specification | Details |
|---|---|
| Brand | Maytag |
| Model / MPN | MHW5630MBK |
| Product type | Front-load clothes washer |
| Capacity | 4.5 cu. ft. |
| Finish | Volcano Black |
| Special wash features | Extra Power, Steam option on select cycles, Internal Heater |
| Load-care features | 12-Hr Fresh Spin, Wrinkle Control, Late Add, Cycle Memory |
| Quick cycle | Quick Wash; about 15 minutes for a 3 lb load under stated conditions |
| Wash basket | Stainless steel |
| Motor | Direct drive |
| Product dimensions (H × W × D) | 38.625 × 27 × 31.3125 in |
| Electrical supply | 120 V AC, 60 Hz; dedicated 15 A circuit recommended in dimension guide |
| Warranty note | 10-year limited parts warranty on direct-drive motor and stainless-steel basket; terms apply |

Dimensions and feature descriptions are from Maytag's model-specific product information. Confirm doorway, installation-clearance, hookup, delivery, and included-accessory requirements before ordering. Washer installation accessories are not represented as included unless explicitly listed in the order details.`;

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
  const existing = await supabase.from('products').select('id,slug,meta,checkout_link')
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
    const ext = contentType.includes('png') ? 'png' : contentType.includes('webp') ? 'webp' : 'jpg';
    const objectPath = `${slug}/image-${hash.slice(0, 16)}.${ext}`;
    const upload = await supabase.storage.from('product-images').upload(objectPath, bytes, {
      contentType,
      upsert: true,
    });
    if (upload.error) throw new Error(`Image upload ${index + 1} failed: ${upload.error.message}`);
    const publicUrl = supabase.storage.from('product-images').getPublicUrl(objectPath).data.publicUrl;
    const check = await fetch(publicUrl, { method: 'HEAD' });
    if (!check.ok) throw new Error(`Uploaded image ${index + 1} failed public URL validation (${check.status}).`);
    imageUrls.push(publicUrl);
    console.log(`Stored gallery image ${imageUrls.length}: ${bytes.length} bytes.`);
  }
  if (!imageUrls.length) throw new Error('No distinct gallery images were stored.');

  const payload = {
    id: slug,
    slug,
    title: 'Maytag 4.5 cu. ft. Front-Load Washer with Steam and Extra Power - Volcano Black',
    description,
    price,
    images: imageUrls,
    condition: 'New',
    category: 'Washers',
    brand: 'Maytag',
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
      model_number: 'MHW5630MBK',
      mpn: 'MHW5630MBK',
      specifications_source: specificationsSource,
      source_list_price: sourcePrice,
      price_review_required: true,
    },
    in_stock: true,
    is_featured: false,
    listed_by: 'jebbar',
    seller_id: sellerId,
    collections: ['Washers', 'Laundry Appliances', 'Front-Load Washers'],
    published: false,
  };

  const saved = await supabase.from('products').insert(payload)
    .select('id,slug,title,price,images,checkout_link,checkout_flow,seller_id,collections,published,meta').single();
  if (saved.error) throw saved.error;
  const data = saved.data;
  if (data.published !== false || data.meta?.published !== false || data.meta?.gmc_enabled !== false ||
      data.checkout_flow !== 'buymeacoffee' || data.checkout_link !== checkoutLink || data.seller_id !== sellerId ||
      data.images.length !== imageUrls.length || data.price !== price ||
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
    gmcEnabled: data.meta.gmc_enabled,
    checkoutFlow: data.checkout_flow,
    checkoutLink: data.checkout_link,
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
