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

const slug = '20-ft-single-use-steel-container-glass-windows-ac';
const sellerId = '20b2cfa3-576c-493d-a9eb-4867ec60412b';
const imageNames = ['4366955-1', '8904045-1', '9545678-1'];
const sourceImages = imageNames.map((name) =>
  `https://penvora.shop/wp-content/uploads/2026/10/20-standard-single-use-container-with-glass-windows-and-ac-${name}.jpg`,
);

const description = `<h2>20 ft. Single-Use Steel Container with Glass Windows and Air Conditioning</h2>
<p>This modified 20-foot steel container provides a secure, weather-resistant space with installed glass windows and an included air-conditioning system. Its portable format can support residential, commercial, storage, workshop, retail, or job-site applications where an enclosed and climate-controlled structure is needed.</p>
<h3>Key features</h3>
<ul>
  <li>20-foot standard container format</li>
  <li>Heavy-duty corrugated-steel construction</li>
  <li>Single-use / like-new container condition</li>
  <li>Installed glass windows for natural light</li>
  <li>Built-in air-conditioning unit included</li>
  <li>Lockable steel access for security</li>
  <li>Weather-resistant structure intended for outdoor placement</li>
  <li>Suitable for offices, workshops, kiosks, climate-controlled storage, or temporary workspace</li>
</ul>
<h3>Specifications</h3>
<table><tbody>
  <tr><th>Length</th><td>20 ft.</td></tr>
  <tr><th>Width</th><td>Approximately 8 ft.</td></tr>
  <tr><th>Height</th><td>Approximately 8.5 ft.</td></tr>
  <tr><th>Structure</th><td>Corrugated steel container</td></tr>
  <tr><th>Container condition</th><td>Single use / like new</td></tr>
  <tr><th>Windows</th><td>Installed glass windows</td></tr>
  <tr><th>Climate control</th><td>Air-conditioning system included</td></tr>
  <tr><th>Exterior finish</th><td>Industrial finish; color may vary</td></tr>
  <tr><th>SKU</th><td>7559</td></tr>
</tbody></table>
<h3>Included</h3>
<ul>
  <li>20-foot modified steel container</li>
  <li>Glass-window installation</li>
  <li>Air-conditioning system</li>
</ul>
<p>Site preparation, delivery access, foundations, anchoring, permits, electrical connection, and local building-code compliance are the buyer's responsibility. Confirm the exact exterior finish and utility requirements before installation.</p>`;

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
  if (imageUrls.length !== 3) throw new Error(`Expected three unique gallery images, found ${imageUrls.length}.`);

  const priorMeta = existing.data?.meta && typeof existing.data.meta === 'object' ? existing.data.meta : {};
  const payload = {
    id: existing.data?.id || slug,
    slug,
    title: '20 ft. Single-Use Steel Container with Glass Windows and AC',
    description,
    price: 951.99,
    images: imageUrls,
    condition: 'Brand New',
    category: 'Shipping Containers',
    brand: 'Unbranded',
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
      model_number: '7559',
      mpn: '7559',
      sku: '7559',
      gmc_size: '20 ft. x approximately 8 ft. x 8.5 ft.',
      gmc_material: 'Corrugated steel',
      gmc_product_type: 'Shipping Containers',
    },
    in_stock: false,
    is_featured: false,
    listed_by: 'jebbar',
    seller_id: sellerId,
    collections: ['Shipping Containers', 'Portable Buildings'],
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
