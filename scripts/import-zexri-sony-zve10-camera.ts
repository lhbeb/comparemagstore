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

const slug = 'sony-zv-e10-mirrorless-camera-16-50mm-lens-black';
const sellerId = 'c4d811e1-04f7-47d2-8115-3f1f329bd86a';
const imageNames = [
  '1627386436_IMG_1578940.jpg',
  '1627386436_IMG_1578942.jpg',
  '1627386436_IMG_1578939.jpg',
  '1627386436_IMG_1578941.jpg',
  'sony_zv_e10_mirrorless_camera_with_1627386359_1655301.jpg',
  '1627386436_IMG_1578943.jpg',
  '1627386436_IMG_1578944.jpg',
  '1627386436_IMG_1578945.jpg',
  '1627386436_IMG_1578946.jpg',
  '1627386436_IMG_1578947.jpg',
  '1627386436_IMG_1578952.jpg',
  '1627386436_IMG_1578953.jpg',
];
const sourceImages = imageNames.map((name) => `https://zexri.us/wp-content/uploads/2026/10/${name}`);

const description = `## Sony ZV-E10 Mirrorless Camera Lens Kit

**Model:** \`ZV-E10L\`  
**Manufacturer part number:** \`ILCZV-E10L/B\`

Built for video creators and everyday photography, the Sony ZV-E10L combines a 24.2MP APS-C sensor with interchangeable E-mount lenses and creator-focused controls. This black kit includes the compact 16-50mm F3.5-5.6 power-zoom lens.

### Highlights

- 24.2MP APS-C Exmor CMOS sensor with BIONZ X processing
- Records 4K video up to 30p using oversampled 6K data
- Full HD recording up to 120p for slow-motion footage
- 425 phase-detection and 425 contrast-detection autofocus points
- Real-time Eye AF and subject tracking
- Side-opening 3-inch vari-angle touchscreen
- Directional three-capsule microphone with included windscreen
- Dedicated microphone and headphone connections
- USB streaming support for a simple computer connection

### Specifications

| Specification | Details |
| --- | --- |
| Brand | Sony |
| Model | \`ZV-E10L\` |
| Manufacturer part number | \`ILCZV-E10L/B\` |
| Camera type | APS-C mirrorless interchangeable-lens camera |
| Sensor resolution | 24.2 megapixels |
| Included lens | E PZ 16-50mm F3.5-5.6 OSS power zoom |
| Maximum video resolution | 4K at 30p |
| Display | 3-inch vari-angle touchscreen |
| Lens mount | Sony E-mount |
| Color | Black |

Memory cards and optional accessories are sold separately unless they are specifically listed as included with the order.`;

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
  if (imageUrls.length < 3) throw new Error(`Expected at least three unique gallery images, found ${imageUrls.length}.`);

  const priorMeta = existing.data?.meta && typeof existing.data.meta === 'object' ? existing.data.meta : {};
  const payload = {
    id: existing.data?.id || slug,
    slug,
    title: 'Sony ZV-E10 Mirrorless Camera with 16-50mm Lens, Black',
    description,
    price: 421.95,
    images: imageUrls,
    condition: 'Brand New',
    category: 'Cameras',
    brand: 'Sony',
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
      model_number: 'ZV-E10L',
      mpn: 'ILCZV-E10L/B',
      sku: 'ILCZV-E10L/B',
      gmc_color: 'Black',
      gmc_size: '16-50mm lens kit',
      gmc_product_type: 'Electronics > Cameras > Digital Cameras',
    },
    in_stock: true,
    is_featured: false,
    listed_by: 'jebbar',
    seller_id: sellerId,
    collections: ['Cameras', 'Electronics', 'Content Creation'],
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
