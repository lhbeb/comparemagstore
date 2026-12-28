import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { cleanImportMeta } from './clean-import-meta';

dotenv.config({ path: '.env.local' });

const sourcePrice = 426.99;
const price = Math.round(sourcePrice * 0.98 * 100) / 100;
const slug = 'jackery-explorer-1000-portable-power-station-two-solarsaga-100w-panels';
const sourceImage = 'https://lawnixa.com/wp-content/uploads/2026/09/jackery-solar-generator-1000-explorer-1000-and-2x-solarsaga-100w-with-1.jpg';
const offerUrl = 'https://buymeacoffee.com/paulamadeus/e/585794';
const checkoutPattern = /^https:\/\/(www\.)?buymeacoffee\.com\/[^/]+\/extras\/checkout\//i;
const sellerId = '20b2cfa3-576c-493d-a9eb-4867ec60412b';
const specificationsSource = 'https://r.jackery.net/productGuide/Jackery%20Explorer%201000%20User%20Manual.pdf';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !serviceRoleKey) throw new Error('Missing Takimia Supabase credentials.');
const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const description = `## Jackery Explorer 1000 Portable Power Station with Two SolarSaga 100W Panels

This solar bundle pairs the original Jackery Explorer 1000 portable power station with two SolarSaga 100W solar panels. The power station stores 1,002 Wh in a lithium-ion battery and provides up to 1,000 W of continuous AC output, with a 2,000 W surge rating. Its three 110 V AC outlets use a pure sine-wave inverter for compatible household electronics and appliances within the unit's output limits.

The station also includes USB-A, USB-C, a 12 V car port, and solar charging through its built-in MPPT controller. The LCD shows operating and battery information. The two 100 W panels provide a portable solar charging option; charging time varies with sunlight, panel angle, temperature, and the station's starting charge. The Explorer 1000 supports pass-through charging, though Jackery advises against relying on it as an uninterrupted power supply.

This is the original Explorer 1000 model, not the Explorer 1000 Pro, 1000 Plus, or 1000 v2. Check appliance startup surge and running wattage before connecting equipment. Battery runtime also varies with load and conversion losses. The source bundle listing specifies one Explorer 1000 power station, two SolarSaga 100W panels, an AC adapter, a car charging cable, a SolarSaga parallel adapter, and two user manuals. Verify package contents and accessory compatibility at order confirmation.

### Product highlights

- Bundle includes one Explorer 1000 portable power station and two SolarSaga 100W panels
- 1,002 Wh lithium-ion battery capacity
- 1,000 W maximum continuous AC output; 2,000 W surge peak
- Three 110 V AC outlets with pure sine-wave output
- USB-A, dual USB-C PD, Quick Charge 3.0, and 12 V car-port outputs
- Built-in MPPT solar charge controller
- Pass-through charging supported; not a UPS
- LCD status display and integrated LED flashlight

### Specifications

| Specification | Explorer 1000 power station |
|---|---|
| Brand | Jackery |
| Model | Explorer 1000 (original generation) |
| Battery chemistry | Lithium-ion |
| Capacity | 1,002 Wh (46.4 Ah, 21.6 V) |
| AC output | 3 × 110 V AC, 1,000 W continuous maximum |
| AC surge rating | 2,000 W peak |
| USB-A output | 5 V, up to 2.4 A per manual specification |
| USB-C output | 2 × USB-C PD; up to 5 V/3 A, 9 V/2 A, or 12 V/1.5 A |
| Quick Charge output | QC 3.0 port |
| Car port | 12 V, 10 A |
| DC input | 12–30 V, up to 7.5 A |
| Dimensions | 13.1 × 9.2 × 11.1 in |
| Weight | 22.04 lb |
| Solar panel bundle | 2 × SolarSaga 100W panels |
| Included accessories stated in listing | AC adapter, car charging cable, parallel adapter, two user manuals |

Power ratings, capacity, dimensions, and weight are for the Explorer 1000 station. The SolarSaga panel wattage is a rated maximum under suitable test conditions; actual solar input varies. Use the manufacturer's manual for connection, charging, temperature, and safety limits.`;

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

  const response = await fetch(sourceImage, {
    headers: { 'user-agent': 'Mozilla/5.0 Takimia catalog import' },
  });
  if (!response.ok) throw new Error(`Full-size product image returned HTTP ${response.status}.`);
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.startsWith('image/')) throw new Error(`Invalid product image content type: ${contentType}.`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < 10000) throw new Error(`Product image is unexpectedly small (${bytes.length} bytes).`);
  const imageHash = createHash('sha256').update(bytes).digest('hex');
  const extension = contentType.includes('png') ? 'png' : contentType.includes('webp') ? 'webp' : 'jpg';
  const objectPath = `${slug}/image-${imageHash.slice(0, 16)}.${extension}`;
  const upload = await supabase.storage.from('product-images').upload(objectPath, bytes, {
    contentType,
    upsert: true,
  });
  if (upload.error) throw new Error(`Image upload failed: ${upload.error.message}`);
  const imageUrl = supabase.storage.from('product-images').getPublicUrl(objectPath).data.publicUrl;
  const imageCheck = await fetch(imageUrl, { method: 'HEAD' });
  if (!imageCheck.ok) throw new Error(`Stored image URL returned ${imageCheck.status}.`);

  const payload = {
    id: slug,
    slug,
    title: 'Jackery Explorer 1000 Portable Power Station with 2 SolarSaga 100W Panels',
    description,
    price,
    images: [imageUrl],
    condition: 'New',
    category: 'Portable Power',
    brand: 'Jackery',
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
      model_number: 'Explorer 1000',
      mpn: 'Explorer 1000',
      specifications_source: specificationsSource,
      source_list_price: sourcePrice,
      price_review_required: true,
    },
    in_stock: true,
    is_featured: false,
    listed_by: 'jebbar',
    seller_id: sellerId,
    collections: ['Portable Power', 'Solar Generators', 'Power Stations'],
    published: false,
  };

  const saved = await supabase.from('products').insert(payload)
    .select('id,slug,title,price,images,checkout_link,checkout_flow,seller_id,collections,published,meta').single();
  if (saved.error) throw saved.error;
  const data = saved.data;
  if (data.published !== false || data.meta?.published !== false || data.meta?.gmc_enabled !== false ||
      data.checkout_flow !== 'buymeacoffee' || data.checkout_link !== checkoutLink || data.seller_id !== sellerId ||
      data.images.length !== 1 || data.price !== price || !data.images[0].includes('/product-images/')) {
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
    imageBytes: bytes.length,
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
