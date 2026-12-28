import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';

dotenv.config({ path: '.env.local' });

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !serviceRoleKey) throw new Error('Missing Takimia Supabase credentials.');
const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

type Rewrite = { slug: string; pattern: RegExp; replacement: string };

const rewrites: Rewrite[] = [
  {
    slug: 'de-longhi-magnifica-duo-fully-automatic-coffee-and-espresso-machine-ecam33080sxb-silver',
    pattern: /The \*\*De'Longhi Magnifica Duo ECAM29084SB\*\* is an excellent choice for anyone looking for[\s\S]*?results\.\s*$/,
    replacement: 'Its integrated grinder, one-touch drink recipes, and hot and cold milk carafes combine coffee preparation and milk frothing in one countertop appliance.',
  },
  {
    slug: 'jura-z10-automatic-coffee-machine-hot-cold-brew-espresso-maker-built-in-p-r-g-grinder-4-3-color-touchscreen',
    pattern: /With its premium design and advanced technology, the JURA Z10 is an excellent choice[\s\S]*?capabilities\./,
    replacement: 'The Z10 combines hot and cold drink preparation with an integrated grinder, touchscreen controls, and automatic milk preparation.',
  },
  {
    slug: 'breville-bambino-plus-espresso-machine-automatic-milk-frother-compact-espresso-maker-brushed-stainless-steel',
    pattern: /With its premium brushed stainless-steel finish, the Breville Bambino Plus combines[\s\S]*?maker\./,
    replacement: 'Its brushed stainless-steel finish and compact footprint suit a range of home coffee setups.',
  },
  {
    slug: 'jura-j8-twin-automatic-coffee-machine-diamond-black',
    pattern: /The \*\*JURA J8 Twin\*\* is an excellent choice[\s\S]*?coffee bean selections\./,
    replacement: 'Its two bean hoppers and grinders let users switch between coffee varieties, while the drink menu and Sweet Foam system provide additional preparation options.',
  },
  {
    slug: 'de-longhi-rivelia-fully-automatic-espresso-machine-sand-beige-18-one-touch-drinks-built-in-grinder',
    pattern: /The stylish compact design fits easily on your countertop while providing a premium coffee experience\. Simple controls and automatic preparation make the Rivelia an excellent choice for both everyday coffee and entertaining\./,
    replacement: 'Its compact design, touch controls, integrated grinder, and automatic milk system bring the main preparation functions together on the countertop.',
  },
  {
    slug: 'boss-industrial-10-ton-electric-log-splitter-2-5-hp-motor-20-5-capacity-dual-action-ed10t20',
    pattern: /The \*\*Boss Industrial ED10T20\*\* combines[\s\S]*?efficiently\./,
    replacement: 'The ED10T20 pairs electric operation with a 10-ton splitting force for residential firewood preparation.',
  },
  {
    slug: 'jura-d6-automatic-coffee-machine-espresso-maker-platinum-one-touch-cappuccino',
    pattern: /The \*\*JURA D6 Model 15216\*\* is an excellent choice[\s\S]*?operation\./,
    replacement: 'The D6 combines automatic coffee preparation, programmable drink options, P.E.P. extraction, and Fine Foam Technology in a home countertop machine.',
  },
  {
    slug: 'de-longhi-classic-espresso-machine-stainless-steel',
    pattern: /Whether you're looking for a \*\* espresso maker,[\s\S]*?home\./,
    replacement: 'It prepares espresso and milk-based drinks with a 15-bar pump, thermoblock heating, and an adjustable steam wand.',
  },
];

async function rewriteDescription(slug: string, pattern: RegExp, transform: (value: string) => string) {
  const current = await supabase.from('products').select('description').eq('slug', slug).single();
  if (current.error) throw current.error;
  const before = current.data.description || '';
  const after = transform(before);
  if (after === before) throw new Error(`Expected description pattern was not found for ${slug}.`);
  const saved = await supabase.from('products').update({ description: after }).eq('slug', slug)
    .select('slug,description').single();
  if (saved.error) throw saved.error;
  if (pattern.test(saved.data.description || '')) throw new Error(`Verification failed for ${slug}.`);
  return slug;
}

async function main() {
  const updated: string[] = [];
  for (const item of rewrites) {
    updated.push(await rewriteDescription(item.slug, item.pattern, (value) => value.replace(item.pattern, item.replacement)));
  }

  const keurig = await rewriteDescription(
    'keurig-k-elite',
    /### Perfect for Everyday Coffee[\s\S]*$/,
    (value) => value.replace(/### Perfect for Everyday Coffee[\s\S]*$/, '### Everyday Brewing\n\nThe K-Elite brews individual servings from compatible K-Cup pods. Choose hot or iced brewing, adjust cup size and brew strength, and refill the removable reservoir as needed.'),
  );
  updated.push(keurig);

  const ecoflow = await rewriteDescription(
    'ecoflow-delta-3-classic-portable-power-station-1024wh-lifepo4-battery-1800w-ac-output-fast-charging-portable-backup-power',
    /\* \*\*Model:EcoFlow DELTA 3 Classic|### Ideal For[\s\S]*$/,
    (value) => value
      .replace('* **Model:EcoFlow DELTA 3 Classic', '* **Model:** DELTA 3 Classic')
      .replace(/### Ideal For[\s\S]*$/, 'The DELTA 3 Classic combines a 1024Wh LiFePO4 battery with 1800W AC output, USB charging, solar input support, and a 10ms UPS function.'),
  );
  updated.push(ecoflow);

  const { data, error } = await supabase.from('products').select('slug,title,description');
  if (error) throw error;
  const remaining = data.flatMap((product) => {
    const matches = [...(product.description || '').matchAll(/excellent choice for|whether you're looking for|looking for a/ig)];
    return matches.map(() => product.slug);
  });
  if (remaining.length) throw new Error(`Keyword phrase scan still has matches: ${remaining.join(', ')}`);

  console.log(JSON.stringify({ updated, remainingPhraseMatches: remaining.length }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
