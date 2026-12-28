import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';

dotenv.config({ path: '.env.local' });
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error('Missing Takimia Supabase credentials.');
const supabase = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });

const bernadySellerId = '20b2cfa3-576c-493d-a9eb-4867ec60412b';
const productSlugs = [
  'lg-wm4200hwa-front-load-washer-6419622',
  'lg-wt7400cw-top-load-washer-6492268',
  'cub-cadet-cc30e-electric-riding-mower-33ba27jdb10',
  'keter-factor-8x8-resin-outdoor-storage-shed-213563',
  'lg-wm3700hva-4-5-cu-ft-smart-front-load-washer-graphite-steel',
  'dr-power-pro-26-field-brush-mower-at45326ben',
  'lifetime-60120-8x20-outdoor-storage-shed-desert-sand',
  'handy-home-meridian-8x10-installed-wood-storage-shed-60758-5',
];

async function main() {
  const seller = await supabase.from('sellers').select('id,name').eq('id', bernadySellerId).single();
  if (seller.error) throw seller.error;
  if (seller.data.name !== 'Bernady Krzysztof') throw new Error(`Unexpected target seller: ${seller.data.name}`);

  const found = await supabase.from('products')
    .select('id,slug,title,seller_id')
    .in('slug', productSlugs);
  if (found.error) throw found.error;
  const products = found.data ?? [];
  if (products.length !== productSlugs.length) throw new Error(`Expected ${productSlugs.length} imported products, found ${products.length}; refusing bulk seller update.`);

  for (const product of products) {
    if (product.seller_id === bernadySellerId) continue;
    const updated = await supabase.from('products').update({ seller_id: bernadySellerId })
      .eq('id', product.id).eq('seller_id', product.seller_id)
      .select('id,seller_id').single();
    if (updated.error) throw new Error(`Seller update failed for ${product.slug}: ${updated.error.message}`);
  }

  const verified = await supabase.from('products').select('slug,title,seller_id')
    .in('slug', productSlugs);
  if (verified.error) throw verified.error;
  const rows = verified.data ?? [];
  if (rows.length !== productSlugs.length || rows.some((product) => product.seller_id !== bernadySellerId)) throw new Error(`Seller verification failed for imported products.`);
  console.log(JSON.stringify({ seller: seller.data.name, sellerId: bernadySellerId, verifiedCount: rows.length, products: rows }, null, 2));
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
