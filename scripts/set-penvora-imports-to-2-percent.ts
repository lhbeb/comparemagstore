import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';

dotenv.config({ path: '.env.local' });
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !serviceRoleKey) throw new Error('Missing Takimia Supabase credentials.');

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const listedPrices: Record<string, number> = {
  'lg-wm4200hwa-front-load-washer-6419622': 370.99,
  'lg-wt7400cw-top-load-washer-6492268': 300.99,
  'cub-cadet-cc30e-electric-riding-mower-33ba27jdb10': 654.09,
  'keter-factor-8x8-resin-outdoor-storage-shed-213563': 519.60,
  'lg-wm3700hva-4-5-cu-ft-smart-front-load-washer-graphite-steel': 349.99,
  'dr-power-pro-26-field-brush-mower-at45326ben': 405.99,
  'lifetime-60120-8x20-outdoor-storage-shed-desert-sand': 489.99,
  'handy-home-meridian-8x10-installed-wood-storage-shed-60758-5': 839.30,
};

async function main() {
  const { data, error } = await supabase.from('products')
    .select('id,slug,title,price,published,meta')
    .in('slug', Object.keys(listedPrices));
  if (error) throw error;
  if (!data?.length) throw new Error('No products from the import price list were found.');

  const results = [];
  for (const product of data) {
    const sourcePrice = listedPrices[product.slug];
    if (!Number.isFinite(sourcePrice)) throw new Error(`Missing source price audit value for ${product.slug}`);
    const oldPrice = Math.round((sourcePrice * 0.02 + Number.EPSILON) * 100) / 100;
    const correctedPrice = Math.round((sourcePrice * 0.98 + Number.EPSILON) * 100) / 100;
    if (Number(product.price) !== oldPrice || Number(product.meta?.price_before_adjustment) !== sourcePrice) {
      throw new Error(`Price changed unexpectedly for ${product.slug}: ${product.price}`);
    }
    const updatedMeta = {
      ...(product.meta && typeof product.meta === 'object' ? product.meta : {}),
      price_adjustment: '2_percent_off_listed_price',
      price_before_adjustment: sourcePrice,
      published: false,
      gmc_enabled: false,
    };
    const saved = await supabase.from('products')
      .update({ price: correctedPrice, published: false, meta: updatedMeta })
      .eq('id', product.id)
      .eq('price', oldPrice)
      .select('id,slug,title,price,published,meta')
      .single();
    if (saved.error) throw new Error(`Price update failed for ${product.slug}: ${saved.error.message}`);
    if (Number(saved.data.price) !== correctedPrice || saved.data.meta?.price_adjustment !== '2_percent_off_listed_price') {
      throw new Error(`Corrected price verification failed for ${product.slug}`);
    }
    results.push({
      slug: saved.data.slug,
      listedPrice: sourcePrice,
      previousPrice: oldPrice,
      correctedPrice: saved.data.price,
      published: saved.data.published,
      gmcEnabled: saved.data.meta?.gmc_enabled,
    });
  }

  if (!results.length) throw new Error('No products matched the import price list.');
  console.log(JSON.stringify({ updatedCount: results.length, rule: '98% of listed price (2% off), rounded to cents', products: results }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
