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

const slug = 'lg-295-cu-ft-4-door-smart-french-door-refrigerator-stainless-steel';
const sellerId = 'c4d811e1-04f7-47d2-8115-3f1f329bd86a';
const sourceImages = [
  'https://zexri.us/wp-content/uploads/2026/09/Lg-Lrmds3006-36-Wide-29-5-Cu-Ft-Energy-Star-Rated-French-Door-Refrigerator-PrintProof.088dbd172965ac1315c9f1df75b94432_cd7ed575-b7b8-43f3-9047-46ae30cb89c6.jpg',
  'https://zexri.us/wp-content/uploads/2026/09/7317ed90-5d70-4f1f-bb47-6e879853829f.765e8bf345f6f062aa913305d56504dc.jpg',
  'https://zexri.us/wp-content/uploads/2026/09/b27a0394-afa4-4521-8128-0ede2269df52.a1e71de5b42b2f95e947704e201eb35c-1.jpg',
];

const description = `## LG 30 Cu. Ft. 4-Door French Door Refrigerator

**Model:** \`LRMDS3006S\`

Designed for flexible family storage, this LG refrigerator combines a spacious 29.5 cu. ft. interior with Door-in-Door access, a temperature-adjustable Full-Convert drawer, and dual ice production. The PrintProof stainless-steel finish helps keep the exterior looking clean in a busy kitchen.

### Highlights

- Door-in-Door compartment keeps frequently used items within easy reach
- Full-Convert drawer offers five temperature settings for different foods and drinks
- Dual ice system includes slow-melting Craft Ice
- External dispenser provides filtered water, cubed ice, and crushed ice
- Measured Fill dispenses selected water amounts
- Smart Cooling Plus, Door Cooling+, and Multi-Air Flow help maintain consistent temperatures
- LG ThinQ Wi-Fi support with compatible Google Assistant and Amazon Alexa controls

### Specifications

| Specification | Details |
| --- | --- |
| Brand | LG |
| Model | \`LRMDS3006S\` |
| Configuration | Four-door French-door refrigerator |
| Total capacity | 29.5 cu. ft. |
| Refrigerator capacity | 17.0 cu. ft. |
| Full-Convert drawer | 3.6 cu. ft. |
| Freezer capacity | 8.9 cu. ft. |
| Dimensions with handles | 70.25 in. H × 35.75 in. W × 38.125 in. D |
| Finish | PrintProof stainless steel |

Measure the installation opening, delivery path, door swing, ventilation clearance, water-line position, and electrical outlet before ordering. Connected features require a compatible Wi-Fi network and the LG ThinQ app.`;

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
  if (imageUrls.length !== 3) throw new Error(`Expected three unique gallery images, found ${imageUrls.length}.`);

  const priorMeta = existing.data?.meta && typeof existing.data.meta === 'object' ? existing.data.meta : {};
  const payload = {
    id: existing.data?.id || slug,
    slug,
    title: 'LG 29.5 Cu. Ft. 4-Door Smart French Door Refrigerator, Stainless Steel',
    description,
    price: 558.71,
    images: imageUrls,
    condition: 'Brand New',
    category: 'Refrigerators',
    brand: 'LG',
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
      model_number: 'LRMDS3006S',
      mpn: 'LRMDS3006S',
      sku: '6859',
      gmc_color: 'Stainless Steel',
      gmc_size: '36 in. wide; 29.5 cu. ft.',
      gmc_product_type: 'French Door Refrigerators',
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
