import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { cleanImportMeta } from './clean-import-meta';

dotenv.config({ path: '.env.local' });

const sourcePrice = 999;
const price = Math.round(sourcePrice * 0.98 * 100) / 100;
const slug = 'blackstone-bronco-36-griddle-vertical-pellet-smoker-combo';
const sourceImages = [
  'https://zylvoria.com/wp-content/uploads/2026/10/36IN-VERTICAL-SMOKER_b3ecdcc1-df46-4799-a34b-3b1f8000e5f1.e9da4f4faf1479c02bda55442050b441.avif',
  'https://zylvoria.com/wp-content/uploads/2026/10/efb62a11-08ef-4606-a98e-79ff5f3b7a41.908e698eb8333465db05da83aafce251.avif',
  'https://zylvoria.com/wp-content/uploads/2026/10/070850b6-038b-42a9-bdd3-a40e7a23b987.08ec0c935d453d3a1a328f739d22b49d.avif',
  'https://zylvoria.com/wp-content/uploads/2026/10/137ad735-1edf-4f06-8606-65f2526a3532.57f70261d2b0894807fca1c9173092e7.avif',
  'https://zylvoria.com/wp-content/uploads/2026/10/5fcf21d3-1cba-4ce2-9269-cf9cf8b3dfc3.282be7971ee540bff7297156bf2a717f.avif',
  'https://zylvoria.com/wp-content/uploads/2026/10/1366c5b0-cbae-4cc4-8f72-560e1e0f635d.4a5efc3f21443dd008c2cc4c173ee4c6.avif',
  'https://zylvoria.com/wp-content/uploads/2026/10/c4f249bd-0652-4f02-8199-5bc1fd0cf57f.414cdde3a0ee854617db29e51f2cd980.avif',
  'https://zylvoria.com/wp-content/uploads/2026/10/dcdc39f0-c548-4e28-a81c-68a50a71df92.aa63862022be644076aa8f3c3208ea8d.avif',
  'https://zylvoria.com/wp-content/uploads/2026/10/400508ca-d84d-4479-9434-c2b6a1ed741d.6b25e04cf06996f869a95b6aa96349a4.avif',
  'https://zylvoria.com/wp-content/uploads/2026/10/d87ec49d-3bd7-4ef8-80aa-695ad00a2a1c.18e0d759881af6a4b4c88d99c2b70d2e.avif',
];
const offerUrl = 'https://buymeacoffee.com/paulamadeus/e/585794';
const checkoutPattern = /^https:\/\/(www\.)?buymeacoffee\.com\/[^/]+\/extras\/checkout\//i;
const sellerId = '20b2cfa3-576c-493d-a9eb-4867ec60412b';
const specificationsSource = 'https://blackstoneproducts.com/products/bronco-36-griddle-vertical-pellet-smoker-combo';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !serviceRoleKey) throw new Error('Missing Takimia Supabase credentials.');
const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const description = `## Blackstone Bronco 36 in. Griddle and Vertical Pellet Smoker Combo

The Blackstone Bronco combines a 36-inch Omnivore griddle plate with a vertical pellet smoker in one freestanding outdoor cooking station. Four independently controlled burner zones let cooks manage different temperatures across the griddle. The Omnizone burner design and Omnivore plate are made to distribute heat across the cooking surface while helping limit wind exposure.

The vertical smoker uses wood pellets and has a weather-guarded 60 lb hopper with a viewing window. Wireless connectivity lets the smoker's temperature be monitored and adjusted remotely through the compatible Blackstone app. Two adjustable XL cooking racks provide flexible smoker-rack placement. The griddle has a built-in hood, a folding side shelf, and Blackstone's BAR accessory system. Four locking swivel casters support moving and securing the unit on a suitable level patio surface.

This product is intended for outdoor use. Operate it only in a well-ventilated outdoor area and follow all fuel, clearance, assembly, and care instructions in the manufacturer's manual. Blackstone lists a one-year manufacturer's warranty; review its current warranty terms for coverage and exclusions. Availability and delivery timing should be confirmed before purchase.

### Product highlights

- 36-inch Omnivore griddle plate
- Four independently controlled griddle heat zones
- Omnizone burner system
- Integrated vertical pellet smoker
- 60 lb weather-guarded pellet hopper with viewing window
- Wireless smoker temperature monitoring and adjustment through the compatible Blackstone app
- Two adjustable XL smoker racks
- Built-in griddle hood, folding side shelf, and BAR accessory system
- Four locking swivel caster wheels
- One-year manufacturer's warranty, subject to terms

### Specifications

| Specification | Details |
|---|---|
| Brand | Blackstone |
| Product line | Bronco |
| Product type | Outdoor griddle and vertical pellet smoker combo |
| Griddle width | 36 in. |
| Griddle plate | Omnivore griddle plate |
| Griddle burners | Four independently controlled heat zones |
| Smoker type | Vertical pellet smoker |
| Pellet hopper capacity | 60 lb |
| Smoker connectivity | Wireless monitoring and adjustment with compatible app |
| Smoker racks | Two adjustable XL racks |
| Prep / accessory features | Folding side shelf and BAR accessory system |
| Mobility | Four locking swivel casters |
| Warranty | One year manufacturer's warranty; terms apply |

The published specifications above are limited to features confirmed by Blackstone. Dimensions, fuel connection requirements, package contents, and installation details should be checked in the current product manual and order information. Accessories not expressly listed as included are not represented as part of the package.`;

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
    const extension = contentType.includes('png') ? 'png' : contentType.includes('webp') ? 'webp' : contentType.includes('avif') ? 'avif' : 'jpg';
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
    title: 'Blackstone Bronco 36 in. Griddle and Vertical Pellet Smoker Combo',
    description,
    price,
    images: imageUrls,
    condition: 'New',
    category: 'Home & Garden',
    brand: 'Blackstone',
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
      specifications_source: specificationsSource,
      source_list_price: sourcePrice,
      price_review_required: true,
      inventory_review_required: true,
    },
    in_stock: false,
    is_featured: false,
    listed_by: 'jebbar',
    seller_id: sellerId,
    collections: ['Outdoor Cooking', 'Griddles & Grills', 'Smokers'],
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
    gmcEnabled: data.meta.gmc_enabled,
    inventoryVerified: data.in_stock,
    checkoutFlow: data.checkout_flow,
    checkoutLink: data.checkout_link,
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
