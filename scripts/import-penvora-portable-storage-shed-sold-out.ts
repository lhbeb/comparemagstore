import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';

dotenv.config({ path: '.env.local' });

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !serviceRoleKey) throw new Error('Missing Takimia Supabase credentials.');

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const slug = '4-ft-x-391-ft-portable-fabric-storage-shed-steel-frame';
const sellerId = '20b2cfa3-576c-493d-a9eb-4867ec60412b';
const sourceImage = 'https://penvora.shop/wp-content/uploads/2026/09/4_ft._W_x_3.91_ft._D_Plastic_Portable_Storage_Shed_2-1.jpg';

const description = `<h2>4 ft. x 3.91 ft. Portable Storage Shed</h2>
<p>This compact portable shed provides covered storage beside a house or on a patio or deck. Its slip-fit carbon-steel frame and fitted 300D polyester cover create a practical space for garden tools, outdoor accessories, and other household items without requiring permanent construction.</p>
<h3>Key features</h3>
<ul>
  <li>Compact 4 ft. wide by 3.91 ft. deep footprint</li>
  <li>One-inch carbon-steel tube frame</li>
  <li>Powder-coated frame finish for corrosion and rust resistance</li>
  <li>Water-resistant 300D polyester cover</li>
  <li>Cover material helps shield stored items from UVA and UVB exposure</li>
  <li>Bungee-cord rail tension system keeps the cover attached and taut</li>
  <li>Slip-fit frame assembly requires no tools</li>
  <li>Single-door access</li>
</ul>
<h3>Specifications</h3>
<table><tbody>
  <tr><th>Nominal size</th><td>4 ft. W x 3.91 ft. D</td></tr>
  <tr><th>Frame</th><td>One-inch carbon-steel tubing</td></tr>
  <tr><th>Frame finish</th><td>Powder coated</td></tr>
  <tr><th>Cover</th><td>Water-resistant 300D polyester</td></tr>
  <tr><th>Door style</th><td>Single door</td></tr>
  <tr><th>Assembly</th><td>Required; slip-fit, tool-free frame</td></tr>
  <tr><th>Typical assembly time</th><td>Less than 30 minutes</td></tr>
  <tr><th>SKU</th><td>4392</td></tr>
</tbody></table>
<p>Use the shed on a firm, level surface and secure it as appropriate for local wind and weather conditions. Water-resistant material is intended to protect against ordinary exposure but should not be treated as fully waterproof or suitable for extreme weather.</p>`;

async function main() {
  const existing = await supabase.from('products').select('id,meta').eq('slug', slug).maybeSingle();
  if (existing.error) throw existing.error;

  const response = await fetch(sourceImage, {
    headers: { 'user-agent': 'Mozilla/5.0 Takimia catalog import' },
  });
  if (!response.ok) throw new Error(`Source image returned HTTP ${response.status}.`);
  const contentType = response.headers.get('content-type') || 'image/jpeg';
  if (!contentType.startsWith('image/')) throw new Error('Source image response is not an image.');
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < 10_000) throw new Error('Source image is unexpectedly small.');

  const objectPath = `${slug}/gallery-01.jpg`;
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
    title: '4 ft. x 3.91 ft. Portable Fabric Storage Shed with Steel Frame',
    description,
    price: 175.31,
    images: [imageUrl],
    condition: 'Brand New',
    category: 'Outdoor Storage Sheds',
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
      model_number: '4392',
      mpn: '4392',
      sku: '4392',
      gmc_size: '4 ft. W x 3.91 ft. D',
      gmc_material: '300D polyester cover; carbon-steel frame',
      gmc_product_type: 'Outdoor Storage Sheds',
    },
    in_stock: false,
    is_featured: false,
    listed_by: 'jebbar',
    seller_id: sellerId,
    collections: ['Outdoor Storage Sheds', 'Patio & Outdoor Living'],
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
