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

const slug = 'ge-38-cu-ft-washer-59-cu-ft-electric-dryer-laundry-center-diamond-gray';
const sellerId = 'c4d811e1-04f7-47d2-8115-3f1f329bd86a';
const sourceImages = [
  'https://zexri.us/wp-content/uploads/2026/10/6313655_sd.jpg',
  'https://zexri.us/wp-content/uploads/2026/10/d88daa3e-bc4d-4cad-bb1e-7922226260f1.jpg',
  'https://zexri.us/wp-content/uploads/2026/10/360263f4-8fd0-4758-90bc-a0e4718fd05c_996344c6-a158-4b3c-8385-68e5a4f057c1.jpg',
  'https://zexri.us/wp-content/uploads/2026/10/a1349abe-e3b0-4b71-9cca-0e267094db40.jpg',
  'https://zexri.us/wp-content/uploads/2026/10/6313655cv13d.jpg',
  'https://zexri.us/wp-content/uploads/2026/10/6313655cv15d.jpg',
  'https://zexri.us/wp-content/uploads/2026/10/c5d169f3-fce3-495b-b7e7-4d5c8917e7e0.jpg',
];

const description = `## GE Unitized Spacemaker Laundry Center

**Model:** \`GUD27ESPMDG\`

Wash and dry everyday loads in one space-saving vertical unit. This Diamond Gray GE laundry center pairs a 3.8 cu. ft. top-load washer with a 5.9 cu. ft. electric dryer, making it practical for apartments, utility rooms, and other compact laundry spaces.

### Highlights

- 3.8 cu. ft. washer with a durable stainless-steel basket
- 5.9 cu. ft. electric dryer with Auto Dry
- 11 wash cycles for everyday fabrics, delicates, and bulky loads
- Six wash and rinse temperature combinations
- Rotary electromechanical controls designed for straightforward operation
- Unitized vertical layout saves floor space
- Diamond Gray finish

### Specifications

| Specification | Details |
| --- | --- |
| Brand | GE |
| Model | \`GUD27ESPMDG\` |
| Product type | Unitized washer and electric dryer |
| Washer capacity | 3.8 cu. ft. |
| Dryer capacity | 5.9 cu. ft. |
| Washer cycles | 11 |
| Washer basket | Stainless steel |
| Dimensions | 75.875 in. H × 26.75 in. W × 30.875 in. D |
| Finish | Diamond Gray |

Please verify the installation opening, electrical service, dryer vent, water connections, drain, and local installation requirements before ordering.`;

function extension(contentType: string, url: string) {
  if (contentType.includes('webp') || url.endsWith('.webp')) return 'webp';
  if (contentType.includes('png') || url.endsWith('.png')) return 'png';
  return 'jpg';
}

async function main() {
  const existing = await supabase.from('products').select('id,meta,checkout_link').eq('slug', slug).maybeSingle();
  if (existing.error) throw existing.error;

  const imageUrls: string[] = [];
  const hashes = new Set<string>();
  for (let index = 0; index < sourceImages.length; index += 1) {
    const sourceUrl = sourceImages[index];
    const response = await fetch(sourceUrl, {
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
    const objectPath = `${slug}/gallery-${String(imageUrls.length + 1).padStart(2, '0')}.${extension(contentType, sourceUrl)}`;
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
  if (imageUrls.length !== 7) throw new Error(`Expected seven unique gallery images, found ${imageUrls.length}.`);

  const priorMeta = existing.data?.meta && typeof existing.data.meta === 'object' ? existing.data.meta : {};
  const payload = {
    id: existing.data?.id || slug,
    slug,
    title: 'GE 3.8 Cu. Ft. Washer and 5.9 Cu. Ft. Electric Dryer Laundry Center, Diamond Gray',
    description,
    price: 733.32,
    images: imageUrls,
    condition: 'Brand New',
    category: 'Laundry Centers',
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
      model_number: 'GUD27ESPMDG',
      mpn: 'GUD27ESPMDG',
      sku: '6313655',
      gmc_color: 'Diamond Gray',
      gmc_product_type: 'Laundry Centers',
    },
    in_stock: true,
    is_featured: false,
    listed_by: 'jebbar',
    seller_id: sellerId,
    collections: ['Laundry Centers', 'Washers & Dryers', 'Home Appliances'],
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
