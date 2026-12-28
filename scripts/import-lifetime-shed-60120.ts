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

const slug = 'lifetime-60120-8x20-outdoor-storage-shed-desert-sand';
const sourceUrl = 'https://penvora.shop/product/outdoor-storage-shed-8%e2%80%b2-x-20%e2%80%b2-desert-sand-lifetime/';
const specificationsSource = 'https://www.lifetime.com/lifetime-60120-8-foot-x-20-foot-outdoor-storage-shed';
const sourceImages = [
  'https://penvora.shop/wp-content/uploads/2026/09/8_ft._W_x_20_ft._D_Plastic_Storage_Shed_2-1.jpg',
  'https://www.lifetime.com/imageblocks/product/main/0e45e7da-9b22-44b6-91d5-5675d61fd2db.jpg',
  'https://www.lifetime.com/imageblocks/product/main/83024b4b-721a-499e-9d45-08adcb647cb3.jpg',
  'https://www.lifetime.com/imageblocks/product/main/c0b1d654-5de8-48a1-b375-7d9bb356240e.jpg',
  'https://www.lifetime.com/imageblocks/product/main/725f2732-94bf-4dc8-9015-f227ec12e65e.jpg',
  'https://www.lifetime.com/imageblocks/product/main/4eedb5a5-32fb-4657-8cbb-581e11090ea2.jpg',
  'https://www.lifetime.com/imageblocks/product/main/5241d5d5-64d9-4ed4-af6c-abe285517767.jpg',
  'https://www.lifetime.com/imageblocks/product/main/f16675bd-d0d6-46ad-886d-999b3f544e17.jpg',
  'https://www.lifetime.com/imageblocks/product/main/fd47f1ad-7d8e-45cd-aaf8-0f193f2d0e5b.jpg',
  'https://www.lifetime.com/imageblocks/product/main/1e2b2c87-988d-4f6f-be6d-8fe90534c0d4.jpg',
  'https://www.lifetime.com/imageblocks/product/main/13cb40a6-b674-4ad7-81ac-0e694f316f5d.jpg',
  'https://www.lifetime.com/imageblocks/product/main/860745e4-fd3a-400b-a593-5fa44fcc63e6.jpg',
  'https://www.lifetime.com/imageblocks/product/main/789ce551-781b-4021-93ce-55b6c0f03440.jpg',
  'https://www.lifetime.com/imageblocks/product/main/db1c9244-745d-42c5-bb3d-1fe158ccdf1e.jpg',
  'https://www.lifetime.com/imageblocks/product/main/00f25b0f-4576-4535-ae4d-56ff9b3b42ee.jpg',
];

const description = `## Lifetime 8 ft. × 20 ft. Outdoor Storage Shed – Desert Sand (Model 60120)

The Lifetime 60120 is a large, low-maintenance outdoor storage shed with an 8-by-20-foot nominal footprint. Its steel-reinforced, double-wall high-density polyethylene (HDPE) construction is designed for residential storage of garden equipment, outdoor furniture, bicycles, and seasonal items. Molded wood-grain panels give the Desert Sand exterior a textured appearance without the routine painting or staining associated with wood siding.

Inside, the shed provides approximately 146 square feet of floor area and about 1,008.5 cubic feet of storage volume. A 90-inch adjustable shelf, four corner shelves, and peg strips help organize smaller tools and supplies, while the broad double-door opening is designed for bringing larger items in and out. The doors can be positioned at either end during assembly, allowing the entry orientation to be chosen for the site.

Seven steel A-frame roof trusses reinforce the high-pitched roof. A full-length ridge skylight and two windows bring natural light into the interior; screened vents support airflow. The included textured HDPE floor is designed to resist slipping, stains, oil, and solvents. The shed must be assembled on a suitable, level foundation. The foundation/base is not included, and local building codes may require a permit. Plan for the assembled dimensions, site access, foundation preparation, and multi-box freight delivery before ordering.

### Features

- Lifetime model 60120, 8 ft. × 20 ft. nominal size, Desert Sand finish
- Steel-reinforced double-wall HDPE wall panels and seven steel A-frame roof trusses
- High-pitched roof with full-length ridge skylight and two windows
- Two screened vents for airflow
- Lockable steel-reinforced double doors with an exterior padlock loop; padlock not included
- Included floor, one 90-inch adjustable shelf, four corner shelves, and peg-strip set
- Doors can be installed at either end during assembly
- UV-protected, stain-resistant exterior designed for low-maintenance use
- Assembly required; foundation is required but not included
- 10-year limited manufacturer warranty; terms and exclusions apply

### Specifications

| Specification | Details |
|---|---|
| Brand | Lifetime |
| Product | Outdoor Storage Shed |
| Model / MPN | 60120 |
| Color | Desert Sand / tan and dark brown |
| Nominal dimensions | 8 ft. W × 20 ft. D |
| Overall roof dimensions | 96 in. W × 240 in. D × 96 in. H |
| Interior dimensions | 90 in. W × 234 in. D × 94 in. H |
| Approximate floor area | 146.2 sq. ft. |
| Approximate storage capacity | 1,008.5 cu. ft. |
| Door opening | 56 in. W × 76 in. H |
| Wall thickness | 1.5 in. |
| Construction | Steel-reinforced double-wall HDPE; powder-coated steel supports |
| Roof support | Seven steel A-frame trusses; 6:12 roof pitch |
| Windows and lighting | Two windows and full-length ridge skylight |
| Ventilation | Two screened vents |
| Floor | Textured double-wall HDPE floor included |
| Organization | One 90 in. shelf, four corner shelves, and peg-strip set |
| Product weight | Approximately 846 lb |
| Foundation | Required; not included |
| Assembly | Required; full assembly needed |
| Warranty | 10-year limited manufacturer warranty |

### Important site and delivery planning

The shed ships unassembled and in multiple cartons. The listed product weight is substantial; plan for freight delivery, unloading, moving the cartons to the build location, and assistance with assembly. Prepare a level foundation that meets the manufacturer's installation instructions and verify local permit requirements.`;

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
        headers: {
          'user-agent': 'Mozilla/5.0 Takimia catalog import',
          referer: 'https://www.lifetime.com/',
        },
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
    const upload = await supabase.storage.from('product-images').upload(objectPath, bytes, {
      contentType,
      upsert: true,
    });
    if (upload.error) throw new Error(`Storage upload failed for image ${index + 1}: ${upload.error.message}`);
    const publicUrl = supabase.storage.from('product-images').getPublicUrl(objectPath).data.publicUrl;
    const imageCheck = await fetch(publicUrl, { method: 'HEAD' });
    if (!imageCheck.ok) throw new Error(`Hosted image ${index + 1} returned ${imageCheck.status}.`);
    imageUrls.push(publicUrl);
    console.log(`Downloaded and verified image ${index + 1}/${sourceImages.length} (${bytes.length} bytes).`);
  }
  if (imageUrls.length < 8) throw new Error(`Only ${imageUrls.length} unique product images were available; refusing to save an incomplete gallery.`);

  const payload = {
    id: existing.data?.id || productSlug,
    slug: productSlug,
    title: 'Lifetime 8 ft. × 20 ft. Outdoor Storage Shed, Desert Sand (60120)',
    description,
    price: 489.99,
    images: imageUrls,
    condition: 'New',
    category: 'Outdoor Storage Sheds',
    brand: 'Lifetime',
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
      model_number: '60120',
      mpn: '60120',
      gtin: '081483801698',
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
  if (saved.data.images.length !== seenHashes.size || saved.data.published !== false ||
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
