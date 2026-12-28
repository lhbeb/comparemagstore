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

const slug = 'handy-home-meridian-8x10-installed-wood-storage-shed-60758-5';
const sourceUrl = 'https://penvora.shop/product/installed-meridian-8-ft-x-10-ft-wood-storage-shed-with-autumn-brown-shingles/';
const specificationsSource = 'https://www.homedepot.com/p/301291452';
const installationSource = 'https://www.homedepot.com/catalog/pdfImages/bc/bcf899b6-e60e-44d9-baac-db054f50d098.pdf';
const sourceImages = [
  'https://penvora.shop/wp-content/uploads/2026/09/shopping-2022-06-29T192516.020.jpg',
  'https://penvora.shop/wp-content/uploads/2026/09/multi-handy-home-products-wood-sheds-60779-0-c3_145_1c5f7d4c-5d3c-44d5-8038-54cb9c8f3d13.jpg',
  'https://penvora.shop/wp-content/uploads/2026/09/multi-handy-home-products-wood-sheds-60779-0-76_145_a14346c4-21a4-4b02-878c-977c8766a52e.jpg',
  'https://penvora.shop/wp-content/uploads/2026/09/multi-handy-home-products-wood-sheds-60779-0-44_145_5e75d64e-9f11-4324-a77a-630b024aea67.jpg',
  'https://penvora.shop/wp-content/uploads/2026/09/multi-handy-home-products-wood-sheds-60779-0-fa_145_1796138d-2453-48e5-bd40-779c228d27ce.jpg',
  'https://penvora.shop/wp-content/uploads/2026/09/multi-handy-home-products-wood-sheds-60779-0-fa_145_36481f6b-1dcb-4c02-b254-f4d1083cc1bd.jpg',
  'https://penvora.shop/wp-content/uploads/2026/09/shopping-2022-06-29T190159.511_bb4266f4-7223-4b8a-bbc5-0253b7596534.jpg',
];

const description = `## Handy Home Products Meridian 8 ft. × 10 ft. Installed Wood Storage Shed — Autumn Brown Shingles (60758-5)

The Handy Home Products Meridian is an 8 ft. × 10 ft. wood storage building designed for residential outdoor storage. Its configuration includes an 80 sq. ft. floor system, Autumn Brown roof shingles, roofing felt, drip edge, and one window. Its 2×4 wood framing, engineered wood siding, and tall gable profile provide enclosed storage for garden equipment, bicycles, outdoor furniture, seasonal items, and long-handled tools.

The building has approximately 607 cu. ft. of stated storage capacity, 6 ft. 4 in. side walls, and a 9 ft. 2 in. roof peak. Pre-hung double doors provide a wide entry, and full-length galvanized hinges support the doors. A keyed locking handle and paintable arched gable vent are included. The factory-primed engineered siding is ready for exterior paint; paint is not included and must be applied after installation in accordance with the manufacturer’s care instructions.

### Included with this installed configuration

- Meridian 8 ft. × 10 ft. wood shed, assembled on-site
- Delivery and professional installation, subject to service-area eligibility
- Standard wood floor system for this 8×10 configuration: treated 2×4 frame with 16 in. on-center joists and OSB decking
- Autumn Brown shingles, roof felt, and drip edge
- One window, pre-hung double doors, keyed locking handle, and arched gable vent
- Factory-primed engineered wood siding; exterior paint sold separately

### Specifications

| Specification | Details |
|---|---|
| Brand | Handy Home Products |
| Series | Meridian |
| Product type | Installed wood storage shed |
| Model / MPN | 60758-5 (Autumn Brown shingles configuration) |
| Nominal dimensions | 8 ft. W × 10 ft. D |
| Floor area | 80 sq. ft. |
| Storage capacity | Approximately 607 cu. ft. |
| Side-wall height | 6 ft. 4 in. |
| Peak height | 9 ft. 2 in. |
| Door opening | 48 in. wide, double doors |
| Framing | 2×4 wood construction |
| Siding | Factory-primed engineered wood siding, treated to resist rot and decay |
| Roof | Gable roof with Autumn Brown shingles, felt, and drip edge included |
| Floor | Treated 2×4 frame, 16 in. on-center joists, OSB decking |
| Window | One included; additional windows are optional accessories |
| Security and ventilation | Keyed locking handle and paintable arched gable vent |
| Installation | Delivered and built on-site; service-area eligibility and site requirements apply |
| Warranty | 12-year limited material warranty and 1-year labor warranty; terms apply |

### Installation and site requirements

This model is assembled on-site rather than delivered as a boxed shed kit. Site preparation, installation eligibility, scheduling, and any applicable permit requirements depend on the property and delivery location. Confirm service availability and installation terms before purchase.`;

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
    if (bytes.length < 10_000) {
      console.warn(`Skipped low-resolution image ${index + 1} (${bytes.length} bytes).`);
      continue;
    }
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
  if (imageUrls.length < 2) throw new Error(`Only ${imageUrls.length} full-resolution product images were available; refusing to save an incomplete gallery.`);

  const payload = {
    id: existing.data?.id || productSlug,
    slug: productSlug,
    title: 'Handy Home Meridian 8×10 Wood Storage Shed, Autumn Brown Shingles (60758-5)',
    description,
    price: 839.30,
    images: imageUrls,
    condition: 'New',
    category: 'Outdoor Storage Sheds',
    brand: 'Handy Home Products',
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
      model_number: '60758-5',
      mpn: '60758-5',
      specifications_source: specificationsSource,
      installation_source: installationSource,
      fulfillment_type: 'on-site-installation',
      installation_eligibility_review_required: true,
      installation_review_note: 'Confirm Takimia can fulfill on-site installation for the destination and meet site-preparation, scheduling, cancellation, and warranty terms before publishing.',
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
    priceReviewRequired: saved.data.meta.price_review_required,
    installationEligibilityReviewRequired: saved.data.meta.installation_eligibility_review_required,
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
