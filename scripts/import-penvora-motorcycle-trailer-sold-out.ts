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

const slug = '2025-discovery-low-profile-touring-motorcycle-trailer';
const sellerId = '20b2cfa3-576c-493d-a9eb-4867ec60412b';
const imageNames = ['6996325', '9140555', '2636353', '3528146', '6614255', '8494264'];
const sourceImages = imageNames.map((name) =>
  `https://penvora.shop/wp-content/uploads/2026/10/2025-touring-motorcycle-trailer-low-profile-316-wheels-with-secure-locking-lid-${name}.jpg`,
);

const description = `<h2>2025 Discovery Touring Motorcycle Trailer</h2>
<p>This low-profile pull-behind trailer provides enclosed cargo space for touring motorcycles, cruisers, and trikes. A lockable, carpet-lined fiberglass compartment helps protect luggage, while the independent suspension and low center of gravity are designed to support stable handling across varied road surfaces.</p>
<h3>Key features</h3>
<ul>
  <li>Approximately 26 cu. ft. of enclosed cargo space</li>
  <li>Low-profile design for improved handling</li>
  <li>Lock-and-key cargo access</li>
  <li>Carpeted interior and carpeted lid</li>
  <li>Rubber weather seals around the cargo compartment</li>
  <li>Hand-laid fiberglass body with gelcoat finish</li>
  <li>Tubular chassis and tongue</li>
  <li>Integrated sway bar with dual independent A-arms</li>
  <li>Air-adjustable hydraulic shock absorbers</li>
  <li>3 x 16-inch motorcycle-style wheels</li>
  <li>GL1800-style saddlebag lights and 4-pin flat connector</li>
</ul>
<h3>Specifications</h3>
<table><tbody>
  <tr><th>Model year</th><td>2025</td></tr>
  <tr><th>Model family</th><td>Discovery</td></tr>
  <tr><th>Cargo capacity</th><td>Approximately 26 cu. ft.</td></tr>
  <tr><th>Body</th><td>Hand-laid fiberglass with gelcoat finish</td></tr>
  <tr><th>Chassis</th><td>Tubular chassis and tongue</td></tr>
  <tr><th>Suspension</th><td>Dual independent A-arms, integrated sway bar, and air-adjustable hydraulic shocks</td></tr>
  <tr><th>Wheels</th><td>3 x 16 in.</td></tr>
  <tr><th>Electrical connector</th><td>4-pin flat</td></tr>
  <tr><th>Coupler compatibility</th><td>Freedom Pivot Ball Hitch or compatible heim-joint/pin-hitch setup</td></tr>
  <tr><th>SKU</th><td>Qad1209Saq</td></tr>
</tbody></table>
<p>Verify the motorcycle or trike towing rating, hitch and coupler compatibility, tongue weight, lighting connection, load distribution, and local trailer regulations before use. Hitch hardware and professional paint or color matching may be separate from the trailer.</p>`;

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
  if (imageUrls.length !== 6) throw new Error(`Expected six unique gallery images, found ${imageUrls.length}.`);

  const priorMeta = existing.data?.meta && typeof existing.data.meta === 'object' ? existing.data.meta : {};
  const payload = {
    id: existing.data?.id || slug,
    slug,
    title: '2025 Discovery Low-Profile Touring Motorcycle Trailer, 26 cu. ft.',
    description,
    price: 674.5,
    images: imageUrls,
    condition: 'Brand New',
    category: 'Motorcycle Trailers',
    brand: 'Discovery',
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
      model_number: '2025 Discovery Touring',
      mpn: 'Qad1209Saq',
      sku: 'Qad1209Saq',
      gmc_material: 'Fiberglass body; tubular steel chassis',
      gmc_product_type: 'Motorcycle Trailers',
    },
    in_stock: false,
    is_featured: false,
    listed_by: 'jebbar',
    seller_id: sellerId,
    collections: ['Motorcycle Trailers', 'Motorcycle Accessories'],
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
