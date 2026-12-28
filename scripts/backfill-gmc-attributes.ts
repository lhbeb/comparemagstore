import { config } from 'dotenv';
import path from 'path';
import { createClient } from '@supabase/supabase-js';
import { deriveGmcAttributes } from '../src/lib/gmc-attributes';

config({ path: path.resolve(process.cwd(), '.env.local') });

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { autoRefreshToken: false, persistSession: false } },
);

async function main() {
  const { data, error } = await supabase.from('products').select('id,title,category,meta');
  if (error) throw error;

  let updated = 0;
  for (const product of data || []) {
    const attributes = deriveGmcAttributes(product);
    const meta = { ...(product.meta || {}), gmc_category: attributes.googleProductCategory } as Record<string, unknown>;
    if (attributes.gender) meta.gmc_gender = attributes.gender;
    if (attributes.ageGroup) meta.gmc_age_group = attributes.ageGroup;

    const { error: updateError } = await supabase.from('products').update({ meta }).eq('id', product.id);
    if (updateError) throw new Error(`${product.id}: ${updateError.message}`);
    updated += 1;
  }
  console.log(`Backfilled GMC attributes for ${updated} products.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
