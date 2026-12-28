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

const slug = 'canon-eos-r5-mark-ii-rf24-105mm-f4-l-is-usm-lens-black';
const sellerId = 'c4d811e1-04f7-47d2-8115-3f1f329bd86a';
const imageNames = [
  '519a48b4-2426-4627-a51a-dbef8e6bd774.jpg',
  '6590048_rd.jpg',
  'd26ff4ce-b5cd-4d5e-8b2a-8c7c6df71e30.jpg',
  '6590048cv1d.jpg',
  '6590048cv2d.jpg',
  '6590048cv11d.jpg',
  '6590048cv12d.jpg',
];
const sourceImages = imageNames.map((name) => `https://zexri.us/wp-content/uploads/2026/10/${name}`);

const description = `## Canon EOS R5 Mark II Camera and RF24-105mm F4 L Lens Kit

**Camera model:** \`EOS R5 Mark II\`  
**Kit model:** \`6536C012\`  
**Lens model:** \`RF24-105mm F4 L IS USM\`

This versatile Canon kit combines a professional full-frame mirrorless body with a constant-aperture L-series zoom lens. The EOS R5 Mark II is built around a 45MP back-illuminated stacked sensor, DIGIC Accelerator, and DIGIC X processor for high-resolution stills, fast subject tracking, and detailed 8K video.

### Highlights

- 45MP full-frame back-illuminated stacked CMOS sensor
- 8K RAW video recording
- Continuous shooting up to 30 fps with the electronic shutter
- In-body image stabilization
- Advanced subject detection and tracking
- CFexpress Type B and SD UHS-II memory-card slots
- Includes the RF24-105mm F4 L IS USM stabilized zoom lens
- Constant f/4 maximum aperture throughout the 24-105mm range

### Specifications

| Specification | Details |
| --- | --- |
| Brand | Canon |
| Camera model | \`EOS R5 Mark II\` |
| Kit model | \`6536C012\` |
| Camera type | Full-frame mirrorless interchangeable-lens camera |
| Sensor resolution | 45 megapixels |
| Maximum video format | 8K RAW |
| Lens mount | Canon RF |
| Included lens | \`RF24-105mm F4 L IS USM\` |
| Lens range | 24-105mm |
| Maximum aperture | Constant f/4 |
| Color | Black |

Memory cards and optional accessories are sold separately unless they are specifically listed as included with the order.`;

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
    title: 'Canon EOS R5 Mark II 8K Mirrorless Camera with RF24-105mm F4 L IS USM Lens, Black',
    description,
    price: 927.32,
    images: imageUrls,
    condition: 'Brand New',
    category: 'Cameras',
    brand: 'Canon',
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
      model_number: 'EOS R5 Mark II',
      mpn: '6536C012',
      sku: '6590048',
      gmc_color: 'Black',
      gmc_size: 'RF24-105mm F4 L IS USM lens kit',
      gmc_product_type: 'Electronics > Cameras > Digital Cameras',
    },
    in_stock: true,
    is_featured: false,
    listed_by: 'jebbar',
    seller_id: sellerId,
    collections: ['Cameras', 'Electronics', 'Photography'],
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
