import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { createHash } from 'node:crypto';

dotenv.config({ path: '.env.local' });

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !serviceRoleKey) throw new Error('Missing Takimia Supabase credentials.');

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const slug = 'ge-219-cu-ft-garage-ready-top-freezer-refrigerator-stainless-steel';
const sellerId = 'c4d811e1-04f7-47d2-8115-3f1f329bd86a';
const sourceImages = [
  'https://zexri.us/wp-content/uploads/2026/10/6494735_sd.jpg',
  'https://zexri.us/wp-content/uploads/2026/10/893a0b40-81dc-4e8a-b5f8-2060280aa7bd_203842d7-2e96-4454-b8c6-1d8156ace163.jpg',
  'https://zexri.us/wp-content/uploads/2026/10/6494735_rd.jpg',
  'https://zexri.us/wp-content/uploads/2026/10/6494735cv11d.jpg',
  'https://zexri.us/wp-content/uploads/2026/10/6494735cv12d.jpg',
  'https://zexri.us/wp-content/uploads/2026/10/6494735cv13d.jpg',
  'https://zexri.us/wp-content/uploads/2026/10/09ea3d82-cf30-4117-a656-88910f1e5c69.jpg',
];

const description = `## GE 21.9 Cu. Ft. Garage-Ready Top-Freezer Refrigerator

**Model:** \`GTS22KYNRFS\`

This GE refrigerator combines a familiar top-freezer layout with 21.9 cu. ft. of storage and a garage-ready design. Its 33-inch-wide cabinet provides practical fresh-food and freezer space for a kitchen, utility area, or compatible garage installation.

### Highlights

- 21.9 cu. ft. total storage capacity
- Garage-ready design for a wider range of installation locations
- Traditional top-freezer configuration
- 33-inch nominal cabinet width
- Separate refrigerator and freezer compartments
- Stainless-steel finish

### Specifications

| Specification | Details |
| --- | --- |
| Brand | GE |
| Model | \`GTS22KYNRFS\` |
| Configuration | Top-freezer refrigerator |
| Total capacity | 21.9 cu. ft. |
| Nominal width | 33 in. |
| Dimensions | 66.375 in. H × 32.75 in. W × 34.5 in. D |
| Installation designation | Garage ready |
| Finish | Stainless steel |

Measure the installation opening, delivery path, door swing, ventilation clearance, and electrical outlet before ordering. Confirm that the intended installation environment meets the manufacturer’s operating requirements.`;

async function main() {
  const existing = await supabase.from('products').select('id,meta,checkout_link').eq('slug', slug).maybeSingle();
  if (existing.error) throw existing.error;

  const imageUrls: string[] = [];
  const hashes = new Set<string>();
  for (let index = 0; index < sourceImages.length; index += 1) {
    const response = await fetch(sourceImages[index], {
      headers: { 'user-agent': 'Mozilla/5.0 Takimia catalog import' },
    });
    if (!response.ok) throw new Error(`Source image ${index + 1} returned HTTP ${response.status}.`);
    const contentType = response.headers.get('content-type') || 'image/jpeg';
    if (!contentType.startsWith('image/')) throw new Error(`Source image ${index + 1} is not an image.`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length < 10_000) throw new Error(`Source image ${index + 1} is unexpectedly small.`);
    const hash = createHash('sha256').update(bytes).digest('hex');
    if (hashes.has(hash)) continue;
    hashes.add(hash);
    const objectPath = `${slug}/gallery-${String(imageUrls.length + 1).padStart(2, '0')}.jpg`;
    const upload = await supabase.storage.from('product-images').upload(objectPath, bytes, {
      contentType,
      upsert: true,
    });
    if (upload.error) throw new Error(`Image upload failed for ${objectPath}: ${upload.error.message}`);
    const publicUrl = supabase.storage.from('product-images').getPublicUrl(objectPath).data.publicUrl;
    const imageCheck = await fetch(publicUrl, { method: 'HEAD' });
    if (!imageCheck.ok) throw new Error(`Hosted image ${imageUrls.length + 1} returned HTTP ${imageCheck.status}.`);
    imageUrls.push(publicUrl);
  }
  if (imageUrls.length !== sourceImages.length) {
    throw new Error(`Expected ${sourceImages.length} unique gallery images, found ${imageUrls.length}.`);
  }

  const priorMeta = existing.data?.meta && typeof existing.data.meta === 'object' ? existing.data.meta : {};
  const payload = {
    id: existing.data?.id || slug,
    slug,
    title: 'GE 21.9 Cu. Ft. Garage-Ready Top-Freezer Refrigerator, Stainless Steel',
    description,
    price: 334.65,
    images: imageUrls,
    condition: 'Brand New',
    category: 'Refrigerators',
    brand: 'GE',
    payee_email: '',
    checkout_link: existing.data?.checkout_link || '',
    checkout_flow: 'buymeacoffee',
    currency: 'USD',
    rating: 0,
    review_count: 0,
    reviews: [],
    meta: {
      ...priorMeta,
      published: true,
      gmc_enabled: false,
      rotate_links: false,
      targetMarket: 'us',
      model_number: 'GTS22KYNRFS',
      mpn: 'GTS22KYNRFS',
      sku: '6494735',
      gmc_color: 'Stainless Steel',
      gmc_size: '33 in. wide; 21.9 cu. ft.',
      gmc_product_type: 'Top-Freezer Refrigerators',
    },
    in_stock: true,
    is_featured: false,
    listed_by: 'jebbar',
    seller_id: sellerId,
    collections: ['Refrigerators', 'Kitchen Appliances', 'Home Appliances'],
    published: true,
  };

  const saved = existing.data
    ? await supabase.from('products').update(payload).eq('id', existing.data.id)
      .select('id,slug,title,price,images,checkout_link,checkout_flow,published,in_stock,meta').single()
    : await supabase.from('products').insert(payload)
      .select('id,slug,title,price,images,checkout_link,checkout_flow,published,in_stock,meta').single();
  if (saved.error) throw saved.error;

  console.log(JSON.stringify({
    action: existing.data ? 'updated' : 'created',
    ...saved.data,
    uniqueImageCount: hashes.size,
    imageHosts: [...new Set(saved.data.images.map((url: string) => new URL(url).host))],
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
