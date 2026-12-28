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

const slug = '10x14-ft-wall-mounted-lean-to-gazebo-grey';
const sellerId = '20b2cfa3-576c-493d-a9eb-4867ec60412b';
const sourceImages = [
  'https://penvora.shop/wp-content/uploads/2026/10/1014-ft-outdoor-metal-flexible-top-lean-to-gazebo-pergola-with-sloped-roof-heavy-duty-wall-mounted-patio-awnings-with-powder-coated-steel-frame-for-lawn-garden-3678922-2.jpg',
  'https://penvora.shop/wp-content/uploads/2026/10/1014-ft-outdoor-metal-flexible-top-lean-to-gazebo-pergola-with-sloped-roof-heavy-duty-wall-mounted-patio-awnings-with-powder-coated-steel-frame-for-lawn-garden-8088811-1.jpg',
  'https://penvora.shop/wp-content/uploads/2026/10/1014-ft-outdoor-metal-flexible-top-lean-to-gazebo-pergola-with-sloped-roof-heavy-duty-wall-mounted-patio-awnings-with-powder-coated-steel-frame-for-lawn-garden-8926364-1.jpg',
  'https://penvora.shop/wp-content/uploads/2026/10/1014-ft-outdoor-metal-flexible-top-lean-to-gazebo-pergola-with-sloped-roof-heavy-duty-wall-mounted-patio-awnings-with-powder-coated-steel-frame-for-lawn-garden-6789170-1.jpg',
  'https://penvora.shop/wp-content/uploads/2026/10/1014-ft-outdoor-metal-flexible-top-lean-to-gazebo-pergola-with-sloped-roof-heavy-duty-wall-mounted-patio-awnings-with-powder-coated-steel-frame-for-lawn-garden-2960258-1.jpg',
  'https://penvora.shop/wp-content/uploads/2026/10/1014-ft-outdoor-metal-flexible-top-lean-to-gazebo-pergola-with-sloped-roof-heavy-duty-wall-mounted-patio-awnings-with-powder-coated-steel-frame-for-lawn-garden-1956798-1.jpg',
  'https://penvora.shop/wp-content/uploads/2026/10/1014-ft-outdoor-metal-flexible-top-lean-to-gazebo-pergola-with-sloped-roof-heavy-duty-wall-mounted-patio-awnings-with-powder-coated-steel-frame-for-lawn-garden-3108792-1.jpg',
];

const description = `<h2>10 x 14 ft. Wall-Mounted Lean-To Gazebo</h2>
<p>Create a sheltered outdoor area beside your home with this 10 x 14 ft. lean-to gazebo. Its sloped polycarbonate roof directs rain away from the covered area, while the powder-coated steel frame provides a stable structure for a patio, deck, garden, hot tub, or outdoor dining setup.</p>
<h3>Key features</h3>
<ul>
  <li>Wall-mounted lean-to design for space-efficient coverage</li>
  <li>Powder-coated steel frame with reinforced square legs</li>
  <li>Polycarbonate roof panels designed to disperse impact and resist water buildup</li>
  <li>Rated for winds of approximately 30–35 mph when correctly mounted and anchored</li>
  <li>Supports up to 60 lb/m² of snow, with a maximum snow depth of approximately 4 inches</li>
  <li>Grey finish suited to patios, decks, gardens, and poolside areas</li>
</ul>
<h3>Specifications</h3>
<table><tbody>
  <tr><th>Overall size</th><td>168 in. L x 120 in. W x 97.68 in. H</td></tr>
  <tr><th>Nominal coverage</th><td>10 x 14 ft.</td></tr>
  <tr><th>Frame material</th><td>Powder-coated steel</td></tr>
  <tr><th>Roof material</th><td>Polycarbonate panels</td></tr>
  <tr><th>Color</th><td>Grey</td></tr>
  <tr><th>Product weight</th><td>174 lb</td></tr>
  <tr><th>Wind resistance</th><td>Approximately 30–35 mph when properly anchored</td></tr>
  <tr><th>Snow load</th><td>Up to 60 lb/m²; approximately 4 in. maximum snow depth</td></tr>
  <tr><th>Assembly</th><td>Required; installation manual included</td></tr>
  <tr><th>Recommended assembly team</th><td>3–4 people</td></tr>
</tbody></table>
<h3>Package and installation</h3>
<p>The gazebo ships in two separate parcels, which may arrive at different times. It must be securely fixed to a suitable wall and anchored to the ground. Check the mounting surface, local building requirements, and weather conditions before installation.</p>`;

function extension(contentType: string, url: string) {
  if (contentType.includes('webp') || url.endsWith('.webp')) return 'webp';
  if (contentType.includes('png') || url.endsWith('.png')) return 'png';
  return 'jpg';
}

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
    const objectPath = `${slug}/gallery-${String(imageUrls.length + 1).padStart(2, '0')}.${extension(contentType, sourceUrl)}`;
    const upload = await supabase.storage.from('product-images').upload(objectPath, bytes, {
      contentType,
      upsert: true,
    });
    if (upload.error) throw new Error(`Image upload failed for ${objectPath}: ${upload.error.message}`);
    const publicUrl = supabase.storage.from('product-images').getPublicUrl(objectPath).data.publicUrl;
    const check = await fetch(publicUrl, { method: 'HEAD' });
    if (!check.ok) throw new Error(`Hosted image ${imageUrls.length + 1} returned HTTP ${check.status}.`);
    imageUrls.push(publicUrl);
  }
  if (imageUrls.length < 4) throw new Error(`Expected at least four unique gallery images, found ${imageUrls.length}.`);

  const priorMeta = existing.data?.meta && typeof existing.data.meta === 'object' ? existing.data.meta : {};
  const payload = {
    id: existing.data?.id || slug,
    slug,
    title: '10 x 14 ft. Wall-Mounted Lean-To Gazebo with Polycarbonate Roof, Grey',
    description,
    price: 1040,
    original_price: 1594.99,
    images: imageUrls,
    condition: 'Brand New',
    category: 'Gazebos & Pergolas',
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
      model_number: 'Qad1015Saq',
      mpn: 'Qad1015Saq',
      sku: 'Qad1015Saq',
      gmc_color: 'Grey',
      gmc_size: '10 x 14 ft.',
    },
    in_stock: false,
    is_featured: false,
    listed_by: 'jebbar',
    seller_id: sellerId,
    collections: ['Gazebos & Pergolas', 'Patio & Outdoor Living'],
    published: true,
  };

  const saved = existing.data
    ? await supabase.from('products').update(payload).eq('id', existing.data.id)
      .select('id,slug,title,price,original_price,images,checkout_flow,published,in_stock,meta').single()
    : await supabase.from('products').insert(payload)
      .select('id,slug,title,price,original_price,images,checkout_flow,published,in_stock,meta').single();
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
