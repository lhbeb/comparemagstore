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

const slug = 'lg-wm3700hva-4-5-cu-ft-smart-front-load-washer-graphite-steel';
const sourceUrl = 'https://penvora.shop/product/lg-4-5-cu-ft-high-efficiency-stackable-smart-front-load-washer-with-steam-and-6motion-technology-graphite-steel/';
const specificationsSource = 'https://www.lg.com/us/business/washers/lg-wm3700hva';
const sourceImages = [
  'https://penvora.shop/wp-content/uploads/2026/09/6181257cv16d-scaled-1-1.jpg',
  'https://penvora.shop/wp-content/uploads/2026/09/6181257_sd-scaled-1-1.jpg',
  'https://penvora.shop/wp-content/uploads/2026/09/6181257cv2d-scaled-1-1.jpg',
];

const description = `## LG WM3700HVA 4.5 cu. ft. Smart Front-Load Washer – Graphite Steel

The LG WM3700HVA is a full-size, 4.5 cu. ft. front-load washer in Graphite Steel. Its 6Motion™ wash technology uses different drum motions to care for fabrics, while LG Steam™ and the Allergiene™ cycle provide additional options for selected laundry loads. The washer is ENERGY STAR® certified and uses an inverter direct-drive motor.

Built-in Wi-Fi connects the washer with the LG ThinQ® app for remote cycle control, cycle status notifications, energy monitoring, and Smart Diagnosis™. The 12-program selection includes everyday and specialty choices such as Normal, Heavy Duty, Bedding, Sanitary, Allergiene™, Tub Clean, Bright White, Permanent Press, Delicates, Towels, Speed Wash, and downloadable programs. Actual cycle availability depends on the controls and the app-supported options for this model.

Steam can be selected for compatible cycles to help treat fabrics, and ColdWash™ offers a lower-temperature wash option. A load-sensing system adjusts water use to the load. The stainless-steel drum and front-load format are designed for regular household laundry; the washer can be stacked with a compatible dryer using the separately sold KSTK1 kit. A compatible SideKick™ pedestal washer or pedestal can also be purchased separately. Confirm clearances, hookups, stacking hardware, and delivery/installation details before purchase.

### Highlights

- 4.5 cu. ft. front-load capacity
- 6Motion™ wash technology and LG Steam™
- Allergiene™ cycle; LG identifies this washer line as AAFA certified
- Wi-Fi with LG ThinQ® app features including remote start, cycle monitoring, and Smart Diagnosis™
- 12 wash programs, including Speed Wash, Tub Clean, Bedding, and Delicates
- ColdWash™ option and load sensing
- ENERGY STAR® certified
- Stackable with compatible hardware (stacking kit sold separately)
- Graphite Steel finish

### Specifications

| Specification | Details |
|---|---|
| Brand | LG |
| Model | WM3700HVA |
| UPC | 048231024600 |
| Product type | Smart front-load clothes washer |
| Finish | Graphite Steel |
| Capacity | 4.5 cu. ft. |
| Wash technology | 6Motion™, LG Steam™, ColdWash™ option |
| Wash programs | 12 |
| Connectivity | Wi-Fi; LG ThinQ® app; Smart Diagnosis™ |
| Motor | Inverter Direct Drive |
| Maximum spin speed | 1,300 RPM |
| Electrical requirements | 120 V, 10 A |
| ENERGY STAR® | Certified |
| Product dimensions (W × H × D) | 27 × 39 × 30.25 in |
| Depth with door open | 55 in |
| Product weight | 202.8 lb (manufacturer US specification sheet) |
| Compatible electric dryer | DLEX3700V (Graphite Steel), sold separately |
| Compatible gas dryer | DLGX3701V (Graphite Steel), sold separately |
| Compatible stacking kit | KSTK1, sold separately |
| Compatible pedestal / SideKick™ | WDP4V / WD100CV, sold separately |

### Included and compatibility notes

This listing is for the washer only. Matching dryer, stacking kit, pedestal, SideKick™ mini washer, fill hoses, and installation services are not included unless listed above. LG lists one year of parts-and-labor coverage and extended coverage for the direct-drive motor; review the manufacturer warranty terms for full conditions and exclusions. Follow the installation and care instructions in the owner's manual.`;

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
    title: 'LG WM3700HVA 4.5 cu. ft. Smart Front-Load Washer with Steam, 6Motion, Graphite Steel',
    description,
    price: 349.99,
    images: imageUrls,
    condition: 'New',
    category: 'Washers',
    brand: 'LG',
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
      model_number: 'WM3700HVA',
      mpn: 'WM3700HVA',
      gtin: '048231024600',
      specifications_source: specificationsSource,
      price_review_required: true,
    },
    in_stock: true,
    is_featured: false,
    listed_by: 'jebbar',
    seller_id: '20b2cfa3-576c-493d-a9eb-4867ec60412b',
    collections: ['Washers', 'Laundry Appliances', 'Front-Load Washers'],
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
