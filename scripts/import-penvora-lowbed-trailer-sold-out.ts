import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';

dotenv.config({ path: '.env.local' });

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !serviceRoleKey) throw new Error('Missing Takimia Supabase credentials.');

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const slug = '16000-lb-gvwr-lowbed-equipment-float-trailer';
const sellerId = '20b2cfa3-576c-493d-a9eb-4867ec60412b';
const sourceImage = 'https://penvora.shop/wp-content/uploads/2026/10/16000-gvwr-lowbed-equipment-float-trailer-7872391.png';

const description = `<h2>16,000 lb GVWR Lowbed Equipment Float Trailer</h2>
<p>This lowbed equipment trailer is designed to transport construction machinery, landscaping equipment, and other heavy loads. Its low-profile deck helps simplify loading and unloading, while the reinforced steel structure is intended for demanding work and job-site use.</p>
<h3>Key features</h3>
<ul>
  <li>16,000 lb gross vehicle weight rating</li>
  <li>Lowbed deck design for easier equipment loading and unloading</li>
  <li>Heavy-duty steel frame</li>
  <li>Reinforced construction for regular equipment transport</li>
  <li>Dual high-capacity axle configuration</li>
  <li>Heavy-duty tires suited to equipment hauling</li>
  <li>Suitable for construction, landscaping, and industrial applications</li>
</ul>
<h3>Specifications</h3>
<table><tbody>
  <tr><th>GVWR</th><td>16,000 lb</td></tr>
  <tr><th>Trailer type</th><td>Lowbed equipment float trailer</td></tr>
  <tr><th>Frame material</th><td>Heavy-duty steel</td></tr>
  <tr><th>Axle configuration</th><td>Dual axle</td></tr>
  <tr><th>Intended use</th><td>Construction, landscaping, machinery, and industrial equipment transport</td></tr>
  <tr><th>Model / SKU</th><td>Qad1220Saq</td></tr>
</tbody></table>
<p>Confirm the tow vehicle rating, hitch compatibility, load distribution, braking requirements, and local registration rules before use. The combined trailer and cargo weight must remain within all applicable vehicle, hitch, axle, and tire limits.</p>`;

async function main() {
  const existing = await supabase.from('products').select('id,meta').eq('slug', slug).maybeSingle();
  if (existing.error) throw existing.error;

  const response = await fetch(sourceImage, {
    headers: { 'user-agent': 'Mozilla/5.0 Takimia catalog import' },
  });
  if (!response.ok) throw new Error(`Source image returned HTTP ${response.status}.`);
  const contentType = response.headers.get('content-type') || 'image/png';
  if (!contentType.startsWith('image/')) throw new Error('Source image response is not an image.');
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < 10_000) throw new Error('Source image is unexpectedly small.');

  const objectPath = `${slug}/gallery-01.png`;
  const upload = await supabase.storage.from('product-images').upload(objectPath, bytes, {
    contentType,
    upsert: true,
  });
  if (upload.error) throw new Error(`Image upload failed: ${upload.error.message}`);
  const imageUrl = supabase.storage.from('product-images').getPublicUrl(objectPath).data.publicUrl;
  const imageCheck = await fetch(imageUrl, { method: 'HEAD' });
  if (!imageCheck.ok) throw new Error(`Hosted image returned HTTP ${imageCheck.status}.`);

  const priorMeta = existing.data?.meta && typeof existing.data.meta === 'object' ? existing.data.meta : {};
  const payload = {
    id: existing.data?.id || slug,
    slug,
    title: '16,000 lb GVWR Lowbed Equipment Float Trailer',
    description,
    price: 651.25,
    images: [imageUrl],
    condition: 'Brand New',
    category: 'Equipment Trailers',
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
      model_number: 'Qad1220Saq',
      mpn: 'Qad1220Saq',
      sku: 'Qad1220Saq',
      gmc_product_type: 'Equipment Trailers',
    },
    in_stock: false,
    is_featured: false,
    listed_by: 'jebbar',
    seller_id: sellerId,
    collections: ['Equipment Trailers', 'Outdoor Power Equipment'],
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
    imageHost: new URL(saved.data.images[0]).host,
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
