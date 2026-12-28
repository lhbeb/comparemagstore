import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { cleanImportMeta } from './clean-import-meta';
import { createHash } from 'node:crypto';

dotenv.config({ path: '.env.local' });

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !serviceRoleKey) throw new Error('Missing Takimia Supabase credentials.');

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const slug = 'dr-power-pro-26-field-brush-mower-at45326ben';
const sourceUrl = 'https://penvora.shop/product/dr-power-pro-26-field-and-brush-mower-15-5-hp/';
const specSource = 'https://www.drpower.com/Power-Equipment/Field-%26-Brush-Mowers-/Walk-Behind-Professional-Series-/DR-Field-and-Brush-Mower-/p/AT45326BEN';
const sourceImages = [
  'https://penvora.shop/wp-content/uploads/2026/07/PRO2614.5.jpg',
  'https://penvora.shop/wp-content/uploads/2026/07/PRO2614.5_2.jpg',
  'https://penvora.shop/wp-content/uploads/2026/07/PRO2614.5_1_39aa42a7-0248-403e-b838-0b51c53062e8.jpg',
  'https://penvora.shop/wp-content/uploads/2026/07/PRO2614.5_0.jpg',
  'https://penvora.shop/wp-content/uploads/2026/07/PRO2614.5_1.jpg',
];

const description = `## DR Power PRO 26 Field and Brush Mower – 15.5 HP

Built for clearing overgrown fields, rough ground, and dense brush, the DR Power PRO 26 is a walk-behind rough-cut mower rather than a finish-lawn mower. Its 26-inch pivoting brush deck follows changes in terrain, while the heavy-duty single-blade system is specified to cut tall grass and weeds and saplings up to 2.5 inches in diameter. The pivoting deck and wide stance are intended for demanding property-maintenance work where a conventional lawn mower is not suited to the vegetation.

Power comes from a 15.5 HP Briggs & Stratton Intek OHV engine with 500 cc displacement, cast-iron cylinder sleeve, and full-pressure lubrication with an oil filter. The engine has electric starting. Independent wheel disc brakes provide power steering: applying a brake helps guide the machine around turns and along slopes. The manufacturer specifies operation on slopes up to 20 degrees; review the operator's manual, inspect the ground, and use the equipment only within its stated operating limits.

The PRO 26 is specified for vegetation up to 4 feet high in grass, 8 feet in weeds, and woody saplings up to 2.5 inches thick. Actual results depend on vegetation, terrain, and operating conditions. A 3.5-inch cutting height and a 26-inch deck balance rough-cut capacity with maneuverability. Compatible DR attachments are sold separately.

### Key features

- 15.5 HP Briggs & Stratton Intek OHV engine, 500 cc, with electric start
- 26-inch pivoting brush deck with single blade
- Designed for field grass, weeds, and brush; manufacturer-rated saplings up to 2.5 inches
- Independent wheel disc brakes for power steering and controlled turning
- Full-pressure engine lubrication with oil filter
- Three forward speeds
- Heavy-duty 12-gauge steel deck and frame
- Compatible with select DR attachments (sold separately)

### Specifications

| Specification | Details |
|---|---|
| Brand | DR Power Equipment |
| Product line | PRO 26 |
| Manufacturer model / MPN | AT45326BEN |
| UPC | 843530005615 |
| Equipment type | Walk-behind field and brush mower |
| Engine | Briggs & Stratton Intek OHV, 15.5 HP, 500 cc, single-cylinder, air-cooled |
| Engine starting | Electric start |
| Cylinder construction | Cast-iron sleeve |
| Lubrication | Full-pressure oil pump with filter; 56 oz oil capacity; SAE 30W HD specified |
| Fuel capacity | 2 US gal |
| Cutting width | 26 in |
| Cutting height | 3.5 in |
| Cutting system | Single blade; pivoting brush deck |
| Manufacturer-stated vegetation capacity | Grass up to 4 ft; weeds up to 8 ft; saplings up to 2.5 in diameter |
| Transmission | 3 forward speeds |
| Steering | Independent wheel disc brakes / power steering |
| Deck and frame | 12-gauge steel |
| Overall dimensions | 80.5 in L × 32.5 in W × 48.2 in H |
| Product weight | 290 lb |
| Shipping weight | 396 lb |
| Shipping carton | 62 in L × 46 in W × 50 in H |

### Warranty and included equipment

DR lists a 2-year residential / 1-year commercial engine warranty and a 2-year residential / 90-day commercial machine warranty. Warranty coverage and eligibility depend on the applicable terms and use classification.`;

async function main() {
  const existingResult = await supabase
    .from('products')
    .select('id,slug,meta')
    .eq('slug', slug)
    .maybeSingle();
  if (existingResult.error) throw existingResult.error;

  const savedSlug = existingResult.data?.slug || slug;
  const hostedImages: string[] = [];
  const downloadedHashes = new Set<string>();
  for (let index = 0; index < sourceImages.length; index += 1) {
    const response = await fetch(sourceImages[index], {
      headers: { 'user-agent': 'Mozilla/5.0 Takimia catalog import' },
    });
    if (!response.ok) throw new Error(`Image ${index + 1} download returned ${response.status}.`);
    const contentType = response.headers.get('content-type') || 'image/jpeg';
    if (!contentType.startsWith('image/')) throw new Error(`Image ${index + 1} is not an image.`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length < 10_000) throw new Error(`Image ${index + 1} is unexpectedly small.`);
    const digest = createHash('sha256').update(bytes).digest('hex');
    if (downloadedHashes.has(digest)) {
      console.log(`Skipped duplicate gallery image ${index + 1}.`);
      continue;
    }
    downloadedHashes.add(digest);

    const extension = contentType.includes('png') ? 'png' : contentType.includes('webp') ? 'webp' : 'jpg';
    const objectPath = `${savedSlug}/gallery-${String(index + 1).padStart(2, '0')}.${extension}`;
    const upload = await supabase.storage.from('product-images').upload(objectPath, bytes, {
      contentType,
      upsert: true,
    });
    if (upload.error) throw new Error(`Image ${index + 1} upload failed: ${upload.error.message}`);

    const publicUrl = supabase.storage.from('product-images').getPublicUrl(objectPath).data.publicUrl;
    const hostedCheck = await fetch(publicUrl, { method: 'HEAD' });
    if (!hostedCheck.ok) throw new Error(`Hosted image ${index + 1} returned ${hostedCheck.status}.`);
    hostedImages.push(publicUrl);
    console.log(`Downloaded and verified hosted image ${index + 1}/${sourceImages.length} (${bytes.length} bytes).`);
  }

  const payload = {
    id: existingResult.data?.id || savedSlug,
    slug: savedSlug,
    title: 'DR Power PRO 26 Field and Brush Mower, 15.5 HP',
    description,
    price: 405.99,
    images: hostedImages,
    condition: 'New',
    category: 'Outdoor Power Equipment',
    brand: 'DR Power Equipment',
    payee_email: '',
    checkout_link: '',
    checkout_flow: 'buymeacoffee',
    currency: 'USD',
    rating: 0,
    review_count: 0,
    reviews: [],
    meta: {
      ...cleanImportMeta(existingResult.data?.meta),
      published: false,
      gmc_enabled: false,
      model_number: 'AT45326BEN',
      mpn: 'AT45326BEN',
      gtin: '843530005615',
      specifications_source: specSource,
      price_review_required: true,
    },
    in_stock: true,
    is_featured: false,
    listed_by: 'jebbar',
    seller_id: '20b2cfa3-576c-493d-a9eb-4867ec60412b',
    collections: ['Outdoor Power Equipment', 'Lawn Mowers', 'Brush Cutters'],
    published: false,
  };

  const write = existingResult.data
    ? await supabase.from('products').update(payload).eq('id', existingResult.data.id)
      .select('id,slug,title,price,images,brand,category,collections,published,meta').single()
    : await supabase.from('products').insert(payload)
      .select('id,slug,title,price,images,brand,category,collections,published,meta').single();
  if (write.error) throw write.error;

  const saved = write.data;
  if (saved.images.length !== downloadedHashes.size || saved.published !== false ||
      saved.meta?.gmc_enabled !== false || saved.meta?.published !== false) {
    throw new Error('Post-save verification failed.');
  }
  console.log(JSON.stringify({
    action: existingResult.data ? 'updated' : 'created',
    id: saved.id,
    slug: saved.slug,
    title: saved.title,
    price: saved.price,
    imageCount: saved.images.length,
    imageHosts: [...new Set(saved.images.map((url: string) => new URL(url).host))],
    published: saved.published,
    gmcEnabled: saved.meta.gmc_enabled,
    mpn: saved.meta.mpn,
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
