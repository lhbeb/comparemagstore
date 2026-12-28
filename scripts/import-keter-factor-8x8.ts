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

const slug = 'keter-factor-8x8-resin-outdoor-storage-shed-213563';
const sourceUrl = 'https://penvora.shop/product/keter-factor-8x8-foot-large-resin-outdoor-shed/';
const specificationsSource = 'https://www.keter.com/en-ca/sheds/medium-sheds/factor-8x8-storage-shed-brown-213563.html';
const sourceImages = [
  'https://penvora.shop/wp-content/uploads/2026/09/1-18-600x451-1-1.jpg',
  'https://penvora.shop/wp-content/uploads/2026/09/2_11zon-58-600x450-1-1.jpg',
  'https://penvora.shop/wp-content/uploads/2026/09/3_11zon-56-600x450-1-1.jpg',
  'https://penvora.shop/wp-content/uploads/2026/09/4_11zon-47-600x450-1-1.jpg',
  'https://penvora.shop/wp-content/uploads/2026/09/5_11zon-47-600x450-1-1.jpg',
  'https://penvora.shop/wp-content/uploads/2026/09/7_11zon-25-600x450-1-1.jpg',
  'https://penvora.shop/wp-content/uploads/2026/09/8_11zon-20-600x450-1-1.jpg',
];

const description = `## Keter Factor 8 ft. × 8 ft. Resin Outdoor Storage Shed (Model 213563)

The Keter Factor 8×8 is a large-format, low-maintenance garden shed for storing lawn and garden equipment, bicycles, ladders, outdoor furniture, and seasonal supplies. Its neutral taupe-brown finish and molded wood-look texture are designed to complement outdoor spaces without the routine painting or staining required by wood siding. The double-wall resin panels are reinforced with steel for added structural support.

The gable-roof interior provides approximately 420 cubic feet of storage capacity across about 70.5 square feet of floor area. Wide double doors make it easier to move larger items through the front opening. A window and roof skylight bring natural light into the interior, while built-in ventilation helps air circulate. The included floor panel provides a stable finished surface for typical stored items. Two shelves with brackets are included to help organize smaller supplies.

The shed is supplied as a kit and requires assembly on a firm, level, properly prepared foundation. Allow enough clear space for the assembled footprint, door swing, installation, and access around the structure. Secure the shed to a suitable base using the manufacturer's instructions and verify local building-code or permit requirements before installation. A compatible padlock is not included.

### Features

- Keter Factor 8×8, US model 213563, in taupe-brown
- Approximately 70.5 sq. ft. floor area and 420 cu. ft. storage capacity
- Double-wall, weather-resistant polypropylene resin panels with steel reinforcement
- Molded wood-look texture; designed to resist peeling, rusting, fading, and denting
- Gable roof with skylight and side window for natural light
- Built-in ventilation to help reduce moisture buildup
- Wide, lockable double doors; padlock not included
- Included floor panel and two shelves with brackets
- Assembly required; install on a firm, level foundation and follow the manufacturer's anchoring instructions
- Keter limited 10-year warranty; terms and exclusions apply

### Specifications

| Specification | Details |
|---|---|
| Brand | Keter |
| Product | Factor resin outdoor storage shed |
| Model / MPN | 213563 |
| Color | Taupe-brown |
| Nominal size | 8 ft. × 8 ft. |
| Exterior dimensions | Approximately 101 in. W × 100.5 in. D × 95.5 in. H |
| Interior dimensions | Approximately 93 in. W × 93.5 in. D × 94 in. H |
| Floor area | Approximately 70.49 sq. ft. |
| Storage capacity | Approximately 420 cu. ft. |
| Door opening | Approximately 54.5 in. W × 73.6 in. H |
| Construction | Double-wall polypropylene resin with steel reinforcement |
| Roof | Gable roof with skylight |
| Natural light | Side window and roof skylight |
| Ventilation | Built-in ventilation |
| Included organization | Two shelves with brackets |
| Floor | Floor panel included |
| Locking | Lockable doors; padlock not included |
| Assembly | Required; foundation and site preparation required |
| Warranty | Keter limited 10-year warranty; see manufacturer terms |

### Before installation

Measure the intended location and confirm that it accommodates the assembled dimensions, door clearance, and access for assembly. Prepare a firm, level foundation before construction. Review the Keter manual for anchoring, wind exposure, maintenance, and assembly requirements; local permits may apply.`;

async function main() {
  const existing = await supabase.from('products').select('id,slug,meta')
    .eq('slug', slug).maybeSingle();
  if (existing.error) throw existing.error;
  const productSlug = existing.data?.slug || slug;
  const imageUrls: string[] = [];
  const seenHashes = new Set<string>();

  for (let index = 0; index < sourceImages.length; index += 1) {
    let response: Response | undefined;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      response = await fetch(sourceImages[index], {
        headers: { 'user-agent': 'Mozilla/5.0 Takimia catalog import', referer: sourceUrl },
      });
      if (response.ok) break;
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, attempt * 700));
    }
    if (!response?.ok) {
      console.warn(`Skipped unavailable image ${index + 1} after retries (HTTP ${response?.status ?? 'no response'}).`);
      continue;
    }
    const contentType = response.headers.get('content-type') || 'image/jpeg';
    if (!contentType.startsWith('image/')) throw new Error(`Source image ${index + 1} is not an image.`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length < 10_000) throw new Error(`Source image ${index + 1} is unexpectedly small.`);
    const hash = createHash('sha256').update(bytes).digest('hex');
    if (seenHashes.has(hash)) {
      console.log(`Skipped duplicate image ${index + 1}.`);
      continue;
    }
    seenHashes.add(hash);

    const extension = contentType.includes('png') ? 'png' : contentType.includes('webp') ? 'webp' : 'jpg';
    const objectPath = `${productSlug}/gallery-${String(index + 1).padStart(2, '0')}.${extension}`;
    const upload = await supabase.storage.from('product-images').upload(objectPath, bytes, { contentType, upsert: true });
    if (upload.error) throw new Error(`Storage upload failed for image ${index + 1}: ${upload.error.message}`);
    const publicUrl = supabase.storage.from('product-images').getPublicUrl(objectPath).data.publicUrl;
    const imageCheck = await fetch(publicUrl, { method: 'HEAD' });
    if (!imageCheck.ok) throw new Error(`Hosted image ${index + 1} returned ${imageCheck.status}.`);
    imageUrls.push(publicUrl);
    console.log(`Downloaded and verified image ${index + 1}/${sourceImages.length} (${bytes.length} bytes).`);
  }
  if (imageUrls.length < 4) throw new Error(`Only ${imageUrls.length} product images were available; refusing to save an incomplete gallery.`);

  const payload = {
    id: existing.data?.id || productSlug,
    slug: productSlug,
    title: 'Keter Factor 8×8 ft. Resin Outdoor Storage Shed, Taupe-Brown (213563)',
    description,
    price: 519.60,
    images: imageUrls,
    condition: 'New',
    category: 'Outdoor Storage Sheds',
    brand: 'Keter',
    payee_email: '',
    checkout_link: '',
    checkout_flow: 'buymeacoffee',
    currency: 'USD',
    rating: 0,
    review_count: 0,
    reviews: [],
    meta: {
      ...cleanImportMeta(existing.data?.meta),
      published: false,
      gmc_enabled: false,
      model_number: '213563',
      mpn: '213563',
      specifications_source: specificationsSource,
      price_review_required: true,
    },
    in_stock: true,
    is_featured: false,
    listed_by: 'jebbar',
    seller_id: '20b2cfa3-576c-493d-a9eb-4867ec60412b',
    collections: ['Outdoor Storage Sheds', 'Garden Storage', 'Outdoor Structures'],
    published: false,
  };

  const saved = existing.data
    ? await supabase.from('products').update(payload).eq('id', existing.data.id)
      .select('id,slug,title,price,images,brand,category,collections,published,meta').single()
    : await supabase.from('products').insert(payload)
      .select('id,slug,title,price,images,brand,category,collections,published,meta').single();
  if (saved.error) throw saved.error;
  if (saved.data.images.length !== imageUrls.length || saved.data.published !== false ||
      saved.data.meta?.gmc_enabled !== false || saved.data.meta?.published !== false) {
    throw new Error('Post-save verification failed.');
  }
  console.log(JSON.stringify({
    action: existing.data ? 'updated' : 'created',
    id: saved.data.id,
    slug: saved.data.slug,
    title: saved.data.title,
    price: saved.data.price,
    imageCount: saved.data.images.length,
    imageHosts: [...new Set(saved.data.images.map((url: string) => new URL(url).host))],
    published: saved.data.published,
    gmcEnabled: saved.data.meta.gmc_enabled,
    mpn: saved.data.meta.mpn,
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
