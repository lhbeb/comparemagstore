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

const slug = 'ge-251-cu-ft-side-by-side-refrigerator-ice-water-stainless-steel';
const sellerId = 'c4d811e1-04f7-47d2-8115-3f1f329bd86a';
const sourceImages = [
  'https://zexri.us/wp-content/uploads/2026/10/6330674_sd.jpg',
  'https://zexri.us/wp-content/uploads/2026/10/2e024d01-b093-41db-bc33-e0632d4003a1.jpg',
  'https://zexri.us/wp-content/uploads/2026/10/6330674_rd.jpg',
  'https://zexri.us/wp-content/uploads/2026/10/6330674cv1d.jpg',
  'https://zexri.us/wp-content/uploads/2026/10/6330674cv2d.jpg',
  'https://zexri.us/wp-content/uploads/2026/10/6330674cv4d.jpg',
  'https://zexri.us/wp-content/uploads/2026/10/6330674cv11d.jpg',
];

const description = `## GE 25.3 Cu. Ft. Side-by-Side Refrigerator

**Model:** \`GSS25GYPFS\`

Organize fresh and frozen food in a full-size GE side-by-side refrigerator with 25.3 cu. ft. of total capacity. The fingerprint-resistant stainless-steel finish helps reduce visible smudges, while the external dispenser puts chilled water, cubed ice, and crushed ice within easy reach.

### Highlights

- 25.3 cu. ft. total capacity
- External dispenser for chilled water, cubed ice, and crushed ice
- Fingerprint-resistant stainless-steel exterior
- Edge-to-edge shelving makes better use of the cabinet width
- Adjustable slide-out and spill-proof glass shelves
- Upfront electronic touch temperature controls
- Door alarm, child lock, and dispenser LED light

### Specifications

| Specification | Details |
| --- | --- |
| Brand | GE |
| Model | \`GSS25GYPFS\` |
| Configuration | Side-by-side refrigerator |
| Total capacity | 25.3 cu. ft. |
| Fresh-food capacity | 16.07 cu. ft. |
| Freezer capacity | 9.25 cu. ft. |
| Dimensions | 69.625 in. H × 35.75 in. W × 34.75 in. D |
| Dispenser | External water, cubed ice, and crushed ice |
| Finish | Fingerprint-resistant stainless steel |

Measure the installation opening, delivery path, door swing, ventilation clearance, water-line position, and electrical outlet before ordering.`;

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
    title: 'GE 25.3 Cu. Ft. Side-by-Side Refrigerator with External Ice & Water, Stainless Steel',
    description,
    price: 483.06,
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
      model_number: 'GSS25GYPFS',
      mpn: 'GSS25GYPFS',
      sku: '6330674',
      gmc_color: 'Stainless Steel',
      gmc_size: '36 in. wide; 25.3 cu. ft.',
      gmc_product_type: 'Side-by-Side Refrigerators',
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
