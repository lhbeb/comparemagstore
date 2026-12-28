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

const slug = 'champion-100425-34-ton-338cc-horizontal-vertical-log-splitter';
const sourceImages = [
  'https://belibags.com/wp-content/uploads/2026/06/Champion-100425-34-Ton-338cc-Horizontal-Vertical-Log-Splitter.webp',
  'https://belibags.com/wp-content/uploads/2026/06/Champion-100425-34-Ton-338cc-Horizontal-Vertical-Log-Splitter2.jpeg',
  'https://belibags.com/wp-content/uploads/2026/06/Champion-100425-34-Ton-338cc-Horizontal-Vertical-Log-Splitter1.jpeg',
];

const description = `<h2>Champion 100425 34-Ton Gas Log Splitter</h2>
<p>Built for demanding residential and property-maintenance work, the Champion 100425 combines a 338cc OHV gasoline engine with a 34-ton hydraulic splitting force. Its full-beam design handles logs up to 24 inches long and up to 100 pounds, while the horizontal or vertical operating positions make larger rounds easier to manage.</p>
<p>The two-stage hydraulic pump delivers up to 3,600 PSI and a 13 GPM maximum flow rate for an approximately 16-second cycle time. Integrated log catchers, an automatic return detent valve, DOT-approved tires, and a 2-inch ball coupler support efficient work and towing between locations.</p>
<h3>Key features</h3>
<ul>
  <li>34 tons of hydraulic splitting force</li>
  <li>338cc 4-stroke single-cylinder OHV engine</li>
  <li>Horizontal and vertical splitting positions</li>
  <li>Approximately 16-second cycle time</li>
  <li>2-stage gear pump with up to 13 GPM flow</li>
  <li>Integrated log catchers and automatic return detent valve</li>
  <li>16-inch DOT-approved transport tires, rated for towing up to 45 mph</li>
  <li>2-inch ball hitch coupler</li>
</ul>
<h3>Specifications</h3>
<table><tbody>
  <tr><th>Brand</th><td>Champion Power Equipment</td></tr>
  <tr><th>Model</th><td>100425</td></tr>
  <tr><th>SKU</th><td>CHM-100425-34T-NEW</td></tr>
  <tr><th>Splitting force</th><td>34 tons</td></tr>
  <tr><th>Engine</th><td>338cc 4-stroke single-cylinder OHV</td></tr>
  <tr><th>Fuel capacity</th><td>1.6 gallons / 6.2 liters</td></tr>
  <tr><th>Starting system</th><td>Manual recoil with low-oil shutoff</td></tr>
  <tr><th>Hydraulic pump</th><td>2-stage gear pump, 13 GPM maximum flow</td></tr>
  <tr><th>Maximum pressure</th><td>3,600 PSI</td></tr>
  <tr><th>Cycle time</th><td>Approximately 16 seconds</td></tr>
  <tr><th>Maximum log length</th><td>24 inches / 61 cm</td></tr>
  <tr><th>Maximum log weight</th><td>100 lb / 45 kg</td></tr>
  <tr><th>Hydraulic system</th><td>6.8 gallons total; 5-gallon tank</td></tr>
  <tr><th>Tires</th><td>16-inch DOT-approved, 45 mph maximum towing speed</td></tr>
  <tr><th>Coupler</th><td>2-inch ball</td></tr>
  <tr><th>Net weight</th><td>566.6 lb / 257 kg</td></tr>
  <tr><th>Dimensions</th><td>89.5 in L x 51.3 in W x 40.6 in H</td></tr>
</tbody></table>
<p>Review the manufacturer documentation before assembly, towing, operation, maintenance, and storage. Use appropriate personal protective equipment and operate only on stable ground with the work area cleared of bystanders.</p>`;

function extension(contentType: string, url: string) {
  if (contentType.includes('webp') || url.endsWith('.webp')) return 'webp';
  if (contentType.includes('png') || url.endsWith('.png')) return 'png';
  return 'jpg';
}

async function main() {
  const existing = await supabase.from('products').select('id,meta,images').eq('slug', slug).maybeSingle();
  if (existing.error) throw existing.error;

  const imageUrls: string[] = [];
  const hashes = new Set<string>();
  for (let i = 0; i < sourceImages.length; i += 1) {
    const response = await fetch(sourceImages[i], { headers: { 'user-agent': 'Mozilla/5.0 Takimia catalog import' } });
    if (!response.ok) throw new Error(`Source image ${i + 1} returned HTTP ${response.status}.`);
    const contentType = response.headers.get('content-type') || 'image/jpeg';
    if (!contentType.startsWith('image/')) throw new Error(`Source image ${i + 1} is not an image.`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length < 10000) throw new Error(`Source image ${i + 1} is unexpectedly small.`);
    const hash = createHash('sha256').update(bytes).digest('hex');
    if (hashes.has(hash)) continue;
    hashes.add(hash);
    const objectPath = `${slug}/gallery-${String(i + 1).padStart(2, '0')}.${extension(contentType, sourceImages[i])}`;
    const upload = await supabase.storage.from('product-images').upload(objectPath, bytes, { contentType, upsert: true });
    if (upload.error) throw new Error(`Image upload failed: ${upload.error.message}`);
    const publicUrl = supabase.storage.from('product-images').getPublicUrl(objectPath).data.publicUrl;
    const check = await fetch(publicUrl, { method: 'HEAD' });
    if (!check.ok) throw new Error(`Hosted image ${i + 1} returned HTTP ${check.status}.`);
    imageUrls.push(publicUrl);
  }

  const priorMeta = existing.data?.meta && typeof existing.data.meta === 'object' ? existing.data.meta : {};
  const payload = {
    id: existing.data?.id || slug,
    slug,
    title: 'Champion 100425 34-Ton 338cc Gas Log Splitter, Horizontal/Vertical',
    description,
    price: 445,
    images: imageUrls,
    condition: 'Brand New',
    category: 'Log Splitters',
    brand: 'Champion',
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
      gmc_enabled: true,
      model_number: '100425',
      mpn: '100425',
      sku: 'CHM-100425-34T-NEW',
      targetMarket: 'us',
    },
    in_stock: true,
    is_featured: false,
    listed_by: 'jebbar',
    seller_id: '20b2cfa3-576c-493d-a9eb-4867ec60412b',
    collections: ['Log Splitters', 'Outdoor Power Equipment'],
    published: true,
  };

  const saved = existing.data
    ? await supabase.from('products').update(payload).eq('id', existing.data.id).select('id,slug,title,price,images,checkout_link,checkout_flow,published,in_stock,meta').single()
    : await supabase.from('products').insert(payload).select('id,slug,title,price,images,checkout_link,checkout_flow,published,in_stock,meta').single();
  if (saved.error) throw saved.error;
  console.log(JSON.stringify({ action: existing.data ? 'updated' : 'created', ...saved.data, imageHosts: [...new Set(saved.data.images.map((url: string) => new URL(url).host))] }, null, 2));
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
