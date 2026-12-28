import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';

dotenv.config({ path: '.env.local' });

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error('Missing Takimia Supabase credentials.');

const supabase = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });

const repairs: Record<string, Array<[string, string]>> = {
  'jura-d6-automatic-coffee-machine-espresso-maker-platinum-one-touch-cappuccino': [
    ['a ** automatic espresso machine', 'a JURA automatic espresso machine'],
  ],
  'ecoflow-delta-3-classic-portable-power-station-1024wh-lifepo4-battery-1800w-ac-output-fast-charging-portable-backup-power': [
    ['** DELTA 3 Classic', 'EcoFlow DELTA 3 Classic'],
    ['* **Brand:** ', '* **Brand:** EcoFlow'],
  ],
  'keurig-k-elite': [
    ['** K-Elite Coffee Maker', 'Keurig K-Elite Coffee Maker'],
    ['**Brand:** ', '**Brand:** Keurig'],
  ],
  'de-longhi-classic-espresso-machine-stainless-steel': [
    ['** Classic Espresso Machine', "De'Longhi Classic Espresso Machine"],
  ],
  'ninja-luxe-cafe-6582908': [
    ['| ** Espresso** |', '| Espresso |'],
    ['| ** Coffee** |', '| Coffee |'],
    ['traditional ** espresso', 'traditional espresso'],
    ['everyday ** coffee', 'everyday coffee'],
  ],
  'ninja-autobarista-6680064': [
    ['** AutoBarista Fully Automatic Espresso Machine', 'Ninja AutoBarista Fully Automatic Espresso Machine'],
  ],
  'ninja-hot-iced-xl-6570530': [
    ['**Brand:** ', '**Brand:** Ninja'],
    ['** Hot & Iced XL Coffee Maker CM371', 'Ninja Hot & Iced XL Coffee Maker CM371'],
    ['the ** CM371**', 'the CM371'],
  ],
  'lg-wm3700hva-4-5-cu-ft-smart-front-load-washer-graphite-steel': [
    ['. lists one year of parts-and-labor coverage', ". LG's warranty information lists one year of parts-and-labor coverage"],
    ['- Allergiene™ cycle; identifies this washer line as AAFA certified', '- Allergiene™ cycle; LG identifies this washer line as AAFA-certified'],
  ],
  'lg-wt7400cw-top-load-washer-6492268': [
    ['\n\nspecification sheet lists one year for parts and labor', '\n\nThe manufacturer specification sheet lists one year for parts and labor'],
  ],
};

async function main() {
  const slugs = Object.keys(repairs);
  const { data: products, error } = await supabase
    .from('products')
    .select('id,slug,description')
    .in('slug', slugs);
  if (error) throw error;

  const bySlug = new Map((products ?? []).map((product) => [product.slug, product]));
  const prepared: Array<{ id: string; slug: string; description: string }> = [];

  for (const [slug, replacements] of Object.entries(repairs)) {
    const product = bySlug.get(slug);
    if (!product) throw new Error(`Product not found: ${slug}`);
    let description = String(product.description || '');
    for (const [before, after] of replacements) {
      if (!description.includes(before)) {
        throw new Error(`Expected text not found for ${slug}: ${before}`);
      }
      description = description.replace(before, after);
    }
    prepared.push({ id: product.id, slug, description });
  }

  for (const product of prepared) {
    const { error: saveError } = await supabase
      .from('products')
      .update({ description: product.description })
      .eq('id', product.id);
    if (saveError) throw new Error(`Could not repair ${product.slug}: ${saveError.message}`);
    console.log(`Repaired GMC description: ${product.slug}`);
  }

  console.log(`Updated ${prepared.length} product descriptions.`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
