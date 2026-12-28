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

const slug = 'goplus-superfit-2-in-1-folding-under-desk-treadmill-225hp';
const sellerId = '20b2cfa3-576c-493d-a9eb-4867ec60412b';
const sourceSku = '15430609764576-2-in-1-folding-treadmill-with-dual-display-2-25hp-superfit-under-desk-electric-pad';
const imageNames = [
  '3215853-7', '9572526', '3924291', '2974468', '5239239',
  '3859936', '9999204', '8554604', '1643938', '1367114',
  '1964384', '2159454', '4353770', '3176744-1', '4463251-1',
];
const sourceImages = imageNames.map((name) =>
  `https://penvora.shop/wp-content/uploads/2026/10/2-in-1-folding-treadmill-with-dual-display-225hp-superfit-under-desk-electric-pad-${name}.jpg`,
);

const description = `<h2>Goplus SuperFit 2-in-1 Folding Treadmill</h2>
<p>Walk while working or raise the handrail for a faster run with this compact 2-in-1 treadmill. Its 2.25 HP motor, dual display, fold-flat design, transport wheels, and Bluetooth speaker make it suitable for a home gym, office, or under-desk setup.</p>
<h3>Key features</h3>
<ul>
  <li>Two operating modes: walking pad with the handrail folded and running treadmill with the handrail raised</li>
  <li>0.6–2.5 mph walking range and up to 7.5 mph running speed</li>
  <li>2.25 HP motor designed for quieter home and office operation</li>
  <li>Dual display for time, speed, distance, and calorie information</li>
  <li>Five-layer, non-slip running belt with shock-absorbing cushioning</li>
  <li>Bluetooth speaker and phone holder</li>
  <li>Remote, touch-button, and compatible app controls</li>
  <li>Fold-flat body and front transport wheels for compact storage</li>
</ul>
<h3>Specifications</h3>
<table><tbody>
  <tr><th>Motor</th><td>2.25 HP peak power</td></tr>
  <tr><th>Speed range</th><td>1–12 km/h (approximately 0.6–7.5 mph)</td></tr>
  <tr><th>Running area</th><td>40 x 16 in.</td></tr>
  <tr><th>Overall dimensions</th><td>49 x 27 x 42 in.</td></tr>
  <tr><th>Folded dimensions</th><td>52 x 27 x 5 in.</td></tr>
  <tr><th>Maximum user weight</th><td>265 lb</td></tr>
  <tr><th>Net weight</th><td>74 lb</td></tr>
  <tr><th>Power</th><td>AC 110 V, 60 Hz</td></tr>
  <tr><th>Available colors</th><td>Blue, red, and silver</td></tr>
  <tr><th>Control methods</th><td>Touch controls, remote control, and compatible app</td></tr>
</tbody></table>
<h3>Package contents</h3>
<ul>
  <li>2-in-1 folding treadmill</li>
  <li>Remote control (battery not included)</li>
  <li>Phone holder</li>
  <li>Safety key</li>
  <li>Power cord</li>
  <li>Instructions</li>
</ul>
<p>Place the treadmill on a firm, level surface with adequate clearance. Do not operate it on carpet where airflow to the motor may be restricted. Follow the supplied safety and maintenance instructions before use.</p>`;

async function main() {
  const existing = await supabase.from('products').select('id,meta').eq('slug', slug).maybeSingle();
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
  if (imageUrls.length < 4) throw new Error(`Expected at least four unique gallery images, found ${imageUrls.length}.`);

  const priorMeta = existing.data?.meta && typeof existing.data.meta === 'object' ? existing.data.meta : {};
  const payload = {
    id: existing.data?.id || slug,
    slug,
    title: 'Goplus SuperFit 2-in-1 Folding Under-Desk Treadmill, 2.25 HP',
    description,
    price: 150.99,
    images: imageUrls,
    condition: 'Brand New',
    category: 'Treadmills',
    brand: 'Goplus',
    payee_email: '',
    checkout_link: '',
    checkout_flow: 'buymeacoffee',
    currency: 'USD',
    rating: 0,
    review_count: 0,
    reviews: [],
    meta: {
      ...priorMeta,
      published: true,
      gmc_enabled: false,
      targetMarket: 'us',
      model_number: 'SuperFit 2-in-1 2.25HP',
      mpn: sourceSku,
      sku: sourceSku,
      gmc_product_type: 'Treadmills',
      source_price_range: '$150.99–$190.99',
    },
    in_stock: false,
    is_featured: false,
    listed_by: 'jebbar',
    seller_id: sellerId,
    collections: ['Treadmills', 'Fitness Equipment'],
    published: true,
  };

  const saved = existing.data
    ? await supabase.from('products').update(payload).eq('id', existing.data.id)
      .select('id,slug,title,price,images,checkout_flow,published,in_stock,meta').single()
    : await supabase.from('products').insert(payload)
      .select('id,slug,title,price,images,checkout_flow,published,in_stock,meta').single();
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
