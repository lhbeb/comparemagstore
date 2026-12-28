import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { cleanImportMeta } from './clean-import-meta';
import { createHash } from 'node:crypto';

dotenv.config({ path: '.env.local' });
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !serviceRoleKey) throw new Error('Missing Takimia Supabase credentials.');

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const slug = 'cub-cadet-cc30e-electric-riding-mower-33ba27jdb10';
const sourceUrl = 'https://penvora.shop/product/cub-cadet-cc30e-riding-lawn-electric-mower-33ba27jdb10/';
const specificationsSource = 'https://www.cubcadet.ca/en/electric-riding-lawn-mowers/cc-30e/33BA27JDB10.html';
const sourceImages = [
  'https://penvora.shop/wp-content/uploads/2026/07/CUBCADET4.jpg',
  'https://penvora.shop/wp-content/uploads/2026/07/CUBCADET3.jpg',
  'https://penvora.shop/wp-content/uploads/2026/07/CUBCADET1.jpg',
  'https://penvora.shop/wp-content/uploads/2026/07/CUBCADET2.jpg',
  'https://penvora.shop/wp-content/uploads/2026/07/CUBCADET.jpg',
];

const description = `## Cub Cadet CC30E Electric Mini Riding Mower

The Cub Cadet CC30E is a compact, battery-powered riding mower for residential lawns where a seated riding position and a smaller 30-inch cutting deck are useful. Its electric drive eliminates gasoline, engine oil, spark plugs, and routine engine-related servicing. The mower is designed for convenient storage and close maneuvering compared with larger lawn tractors; check your gate, shed, and storage clearances before ordering.

This model (manufacturer model 33BA27JDB10) uses a 56V MAX lithium-ion battery rated at 30Ah and 1,500Wh. Cub Cadet specifies mowing up to one acre or about one hour per charge, depending on grass, terrain, and operating conditions. A full recharge takes approximately four hours using the included charger and a standard 110V household outlet. Runtime is an estimate, not a guaranteed coverage area; tall or wet grass, slopes, and frequent blade engagement can reduce it.

The 30-inch, single-blade steel cutting deck uses side discharge. An adjustable seat and cruise control support a more comfortable mowing session, while the compact rider layout helps with smaller residential properties. Battery-powered operation avoids exhaust at the mower during use, though charging and battery care should follow the included operator's manual.

### Features

- Compact electric mini riding mower for residential lawn care
- 56V MAX lithium-ion battery: 30Ah / 1,500Wh
- Manufacturer-estimated mowing capacity up to one acre or one hour per charge
- Approximately four-hour full recharge using a standard 110V outlet
- 30-inch, single-blade cutting deck with side discharge
- Adjustable seat and cruise control
- No gasoline engine, engine oil changes, oil filters, or spark plugs
- Manufacturer limited warranty: 3 years for residential mower use and 4 years for the battery; terms and exclusions apply

### Specifications

| Specification | Details |
|---|---|
| Brand | Cub Cadet |
| Model | CC30E Electric Mini Riding Mower |
| Manufacturer model number | 33BA27JDB10 |
| Equipment type | Battery-powered riding lawn mower |
| Battery | Lithium-ion, 56V MAX, 30Ah, 1,500Wh |
| Estimated runtime | Up to 1 hour or 1 acre per charge (conditions affect results) |
| Approximate full recharge time | 4 hours |
| Charging input | Standard 110V household outlet; included charger |
| Cutting width | 30 in |
| Blade configuration | Single blade |
| Discharge | Side discharge |
| Controls / comfort | Cruise control; adjustable seat |
| Mower warranty | 3-year limited residential warranty |
| Battery warranty | 4-year limited warranty |

Review the operator's manual for assembly, charging, battery storage, mowing limits, and safe operation.`;

async function main() {
  const existing = await supabase.from('products').select('id,slug,meta')
    .eq('slug', slug).maybeSingle();
  if (existing.error) throw existing.error;
  const productSlug = existing.data?.slug || slug;
  const imageUrls: string[] = [];
  const seenHashes = new Set<string>();

  for (let index = 0; index < sourceImages.length; index += 1) {
    const response = await fetch(sourceImages[index], {
      headers: { 'user-agent': 'Mozilla/5.0 Takimia catalog import' },
    });
    if (!response.ok) throw new Error(`Source image ${index + 1} returned ${response.status}.`);
    const contentType = response.headers.get('content-type') || 'image/jpeg';
    if (!contentType.startsWith('image/')) throw new Error(`Source image ${index + 1} is not an image.`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length < 10_000) throw new Error(`Source image ${index + 1} is unexpectedly small.`);
    const hash = createHash('sha256').update(bytes).digest('hex');
    if (seenHashes.has(hash)) {
      console.log(`Skipped duplicate image ${index + 1}.`);
      continue;
    }
    seenHashes.add(hash);

    const extension = contentType.includes('png') ? 'png' : contentType.includes('webp') ? 'webp' : 'jpg';
    const objectPath = `${productSlug}/gallery-${String(index + 1).padStart(2, '0')}.${extension}`;
    const upload = await supabase.storage.from('product-images').upload(objectPath, bytes, {
      contentType,
      upsert: true,
    });
    if (upload.error) throw new Error(`Storage upload failed for image ${index + 1}: ${upload.error.message}`);
    const publicUrl = supabase.storage.from('product-images').getPublicUrl(objectPath).data.publicUrl;
    const imageCheck = await fetch(publicUrl, { method: 'HEAD' });
    if (!imageCheck.ok) throw new Error(`Hosted image ${index + 1} returned ${imageCheck.status}.`);
    imageUrls.push(publicUrl);
    console.log(`Downloaded and verified image ${index + 1}/${sourceImages.length} (${bytes.length} bytes).`);
  }

  const payload = {
    id: existing.data?.id || productSlug,
    slug: productSlug,
    title: 'Cub Cadet CC30E 30-Inch Electric Mini Riding Mower',
    description,
    price: 654.09,
    images: imageUrls,
    condition: 'New',
    category: 'Lawn Mowers',
    brand: 'Cub Cadet',
    payee_email: '',
    checkout_link: '',
    checkout_flow: 'buymeacoffee',
    currency: 'USD',
    rating: 0,
    review_count: 0,
    reviews: [],
    meta: {
      ...cleanImportMeta(existing.data?.meta),
      published: false,
      gmc_enabled: false,
      model_number: '33BA27JDB10',
      mpn: '33BA27JDB10',
      specifications_source: specificationsSource,
      price_review_required: true,
    },
    in_stock: true,
    is_featured: false,
    listed_by: 'jebbar',
    seller_id: '20b2cfa3-576c-493d-a9eb-4867ec60412b',
    collections: ['Lawn Mowers', 'Outdoor Power Equipment', 'Electric Riding Mowers'],
    published: false,
  };

  const saved = existing.data
    ? await supabase.from('products').update(payload).eq('id', existing.data.id)
      .select('id,slug,title,price,images,brand,category,collections,published,meta').single()
    : await supabase.from('products').insert(payload)
      .select('id,slug,title,price,images,brand,category,collections,published,meta').single();
  if (saved.error) throw saved.error;
  if (saved.data.images.length !== seenHashes.size || saved.data.published !== false ||
      saved.data.meta?.gmc_enabled !== false || saved.data.meta?.published !== false) {
    throw new Error('Post-save verification failed.');
  }
  console.log(JSON.stringify({
    action: existing.data ? 'updated' : 'created',
    id: saved.data.id,
    slug: saved.data.slug,
    title: saved.data.title,
    price: saved.data.price,
    imageCount: saved.data.images.length,
    imageHosts: [...new Set(saved.data.images.map((url: string) => new URL(url).host))],
    published: saved.data.published,
    gmcEnabled: saved.data.meta.gmc_enabled,
    mpn: saved.data.meta.mpn,
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
