import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';

dotenv.config({ path: '.env.local' });
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !serviceRoleKey) throw new Error('Missing Takimia Supabase credentials.');
const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } });

const targets = [
  'handy-home-meridian-8x10-installed-wood-storage-shed-60758-5',
  'keter-factor-8x8-resin-outdoor-storage-shed-213563',
  'lifetime-60120-8x20-outdoor-storage-shed-desert-sand',
  'lg-wm3700hva-4-5-cu-ft-smart-front-load-washer-graphite-steel',
  'cub-cadet-cc30e-electric-riding-mower-33ba27jdb10',
  'dr-power-pro-26-field-brush-mower-at45326ben',
  'lg-wt7400cw-top-load-washer-6492268',
  'lg-wm4200hwa-front-load-washer-6419622',
  'breville-barista-express-impress-6513689',
];

const rowPatterns = [
  /^\s*\|\s*\*{0,2}(?:Penvora source SKU|Retailer source SKU|Retailer SKU|Best Buy catalog SKU|ASIN)\*{0,2}\s*\|[^\r\n]*\r?\n/gim,
];

function cleanDescription(value: string, slug: string): string {
  let description = value;
  for (const pattern of rowPatterns) description = description.replace(pattern, '');

  const replacements: Record<string, [RegExp, string][]> = {
    'handy-home-meridian-8x10-installed-wood-storage-shed-60758-5': [
      [/^The Meridian is an 8 ft\. × 10 ft\. wood storage building with delivery and on-site installation included in the source offer\./m,
        'The Handy Home Products Meridian is an 8 ft. × 10 ft. wood storage building designed for residential outdoor storage.'],
      [/\s*The source terms state the purchase is non-refundable after installation is complete\./g, ''],
      [/\s*Review the current installation checklist, service area, warranty, and cancellation terms before making this item available for sale\./g, ''],
    ],
    'keter-factor-8x8-resin-outdoor-storage-shed-213563': [
      [/\s*Confirm freight access and unloading arrangements with the seller before ordering\./g, ''],
    ],
    'lifetime-60120-8x20-outdoor-storage-shed-desert-sand': [
      [/\s*Confirm delivery access and all included components with the seller before purchase\./g, ''],
    ],
    'lg-wm3700hva-4-5-cu-ft-smart-front-load-washer-graphite-steel': [
      [/not included unless explicitly stated in the offer/gi, 'not included unless listed above'],
    ],
    'cub-cadet-cc30e-electric-riding-mower-33ba27jdb10': [
      [/\s*Confirm the seller's offer for included equipment, delivery method, and condition before ordering\./g, ''],
    ],
    'dr-power-pro-26-field-brush-mower-at45326ben': [
      [/attachments are not included unless explicitly shown in the selected offer/gi, 'compatible attachments are sold separately'],
      [/\s*This listing describes the mower and brush deck; confirm the seller's offer details for included accessories, freight arrangements, and final condition before ordering\./g, ''],
    ],
    'lg-wt7400cw-top-load-washer-6492268': [
      [/Penvora(?:’s|'s) product details indicate the drain hose is included and hot\/cold fill hoses are not, so confirm package contents before installation\./gi,
        'A drain hose is included; hot and cold fill hoses are not.'],
    ],
    'lg-wm4200hwa-front-load-washer-6419622': [
      [/LG(?:’s|'s) retailer specifications state that a drain hose is included and fill hoses are not; confirm included parts with the delivered unit\./gi,
        'A drain hose is included; fill hoses are not.'],
    ],
  };

  for (const [pattern, replacement] of replacements[slug] ?? []) description = description.replace(pattern, replacement);
  return description.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

function neutralStoragePath(imageUrl: string, slug: string, index: number): { oldPath: string; nextPath: string } {
  const marker = '/product-images/';
  const at = imageUrl.indexOf(marker);
  if (at < 0) throw new Error(`Cannot resolve storage object from image URL: ${imageUrl}`);
  const oldPath = decodeURIComponent(imageUrl.slice(at + marker.length));
  const extension = oldPath.match(/\.(avif|webp|png|jpe?g)$/i)?.[1]?.toLowerCase() || 'jpg';
  return { oldPath, nextPath: `${slug}/gallery-${String(index + 1).padStart(2, '0')}.${extension}` };
}

async function main() {
  const { data, error } = await supabase.from('products').select('id,slug,title,description,images,meta').in('slug', targets);
  if (error) throw error;
  if (data?.length !== targets.length) throw new Error(`Expected ${targets.length} selected products, found ${data?.length ?? 0}.`);

  const updated = [];
  for (const product of data) {
    let description = cleanDescription(product.description || '', product.slug);
    const imageUrls: string[] = [];
    for (let i = 0; i < (product.images || []).length; i += 1) {
      const imageUrl = product.images[i];
      if (!imageUrl.includes('/penvora-gallery-')) {
        imageUrls.push(imageUrl);
        continue;
      }
      const paths = neutralStoragePath(imageUrl, product.slug, i);
      const downloaded = await supabase.storage.from('product-images').download(paths.oldPath);
      if (downloaded.error) throw new Error(`Image download failed for ${product.slug}: ${downloaded.error.message}`);
      const bytes = Buffer.from(await downloaded.data.arrayBuffer());
      const contentType = downloaded.data.type || 'image/jpeg';
      const upload = await supabase.storage.from('product-images').upload(paths.nextPath, bytes, { contentType, upsert: true });
      if (upload.error) throw new Error(`Neutral image upload failed for ${product.slug}: ${upload.error.message}`);
      const publicUrl = supabase.storage.from('product-images').getPublicUrl(paths.nextPath).data.publicUrl;
      const checked = await fetch(publicUrl, { method: 'HEAD' });
      if (!checked.ok) throw new Error(`New image URL failed verification (${checked.status}) for ${product.slug}.`);
      imageUrls.push(`https://takimia.com/api/product-images/${paths.nextPath.split('/').map(encodeURIComponent).join('/')}`);
    }

    if (product.slug === 'lg-wm4200hwa-front-load-washer-6419622' || product.slug === 'lg-wt7400cw-top-load-washer-6492268') {
      description = description.replace(/^\|\s*LG(?:’s|'s) retailer specifications.*\r?\n/gim, '');
    }
    const remaining = /Penvora|Best Buy catalog SKU|(?:Retailer|Retailer source) SKU\s*\||ASIN\s*\||explicitly stated in the offer|explicitly shown in the selected offer|confirm the seller's offer|source offer|source terms state|before making this item available for sale|retailer specifications state|Penvora(?:’s|'s) product details/i;
    if (remaining.test(description)) throw new Error(`Unremoved feed-provenance text remains in ${product.slug}: ${description.match(remaining)?.[0]}`);

    const title = product.slug === 'handy-home-meridian-8x10-installed-wood-storage-shed-60758-5'
      ? 'Handy Home Meridian 8×10 Wood Storage Shed, Autumn Brown Shingles (60758-5)'
      : product.title;
    const saved = await supabase.from('products').update({ title, description, images: imageUrls }).eq('id', product.id)
      .select('id,slug,title,description,images').single();
    if (saved.error) throw new Error(`Product update failed for ${product.slug}: ${saved.error.message}`);
    if (/penvora/i.test(saved.data.images.join(' '))) throw new Error(`Penvora still appears in image URLs for ${product.slug}.`);
    updated.push({ slug: saved.data.slug, imageCount: saved.data.images.length, renamedImages: imageUrls.length - (product.images || []).filter((url: string) => !url.includes('/penvora-gallery-')).length });
  }
  console.log(JSON.stringify({ updatedCount: updated.length, products: updated }, null, 2));
}

main().catch(error => { console.error(error); process.exitCode = 1; });
