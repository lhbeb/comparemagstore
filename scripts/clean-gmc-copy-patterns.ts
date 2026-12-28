import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';

dotenv.config({ path: '.env.local' });

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error('Missing Takimia Supabase credentials.');

const supabase = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
const searchPattern = /searching for|also searched as|shoppers\s+(?:searching|comparing)|customers searching|great choice for\s+(?:customers|shoppers)|or other .{0,30} models|ideal for shoppers/i;
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function cleanDescription(description: string, brand: string): string {
  let cleaned = description.replace(/[^.!?\n]*?(?:searching for|also searched as|shoppers\s+(?:searching|comparing)|customers searching|great choice for\s+(?:customers|shoppers)|or other .{0,30} models|ideal for shoppers)[^.!?\n]*[.!?]?/gi, '');
  if (!brand) return cleaned.replace(/\n{3,}/g, '\n\n').trim();
  const escapedBrand = escapeRegExp(brand);
  cleaned = cleaned
    .replace(new RegExp(`^[ \\t]*\\|[ \\t]*(?:\\*\\*)?Brand(?:\\*\\*)?[ \\t]*\\|[^\\n]*\\r?$`, 'gim'), '')
    .replace(new RegExp(`^[ \\t]*(?:[-*]\\s*)?(?:\\*\\*)?Brand(?:\\*\\*)?:[ \\t]*${escapedBrand}[ \\t]*\\r?$`, 'gim'), '');

  let mentions = 0;
  const brandMention = new RegExp(`\\b${escapedBrand}(?:['’]s)?\\b`, 'gi');
  cleaned = cleaned.replace(brandMention, (match) => {
    mentions += 1;
    return mentions <= 5 ? match : '';
  });

  return cleaned
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+([,.;:!?])/g, '$1')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function main() {
  const products: any[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await supabase.from('products')
      .select('id,slug,title,description,brand,meta')
      .range(offset, offset + 499);
    if (error) throw new Error(`Could not scan products: ${error.message}`);
    products.push(...(data || []));
    if (!data || data.length < 500) break;
  }

  let updated = 0;
  for (const product of products) {
    let description = String(product.description || '');
    const brand = String(product.brand || '').trim();
    const brandPattern = brand ? new RegExp(`\\b${escapeRegExp(brand)}\\b`, 'gi') : null;
    const brandCount = brandPattern ? (description.match(brandPattern) || []).length : 0;
    const phraseMatch = searchPattern.test(description);
    const hasGrammarArtifact = /determined by;/.test(description);
    const isWrongPhilipsModel = product.slug === 'philips-5500-lattego-iced-coffee-silent-brew-coffee-machine-ep5544-9'
      && /\bEP5547\b/i.test(description);

    if (isWrongPhilipsModel) {
      description = `The Philips 5500 Series fully automatic espresso machine EP5544/90 prepares 20 hot and iced coffee beverages. Its LatteGo milk system creates smooth milk froth with a two-part, tube-free design for straightforward cleaning. Use the display to select a recipe, adjust coffee strength, coffee length, and milk volume, then save preferences in one of four user profiles. The machine has a grey chromed finish.\n\nFeatures:\n20 hot and iced coffee recipes\nLatteGo milk system\nTwo-part, tube-free milk system\nAdjustable coffee strength, length, and milk volume\nFour user profiles\nGrey chromed finish`;
    } else if (brandCount > 5 || phraseMatch || hasGrammarArtifact) {
      description = cleanDescription(description, brand);
    } else {
      continue;
    }

    description = description.replace(/determined by;/g, 'determined by the manufacturer;');

    const meta = product.meta && typeof product.meta === 'object' && !Array.isArray(product.meta)
      ? { ...product.meta }
      : {};
    if (isWrongPhilipsModel) meta.mpn = 'EP5544/90';

    const update: Record<string, unknown> = { description, meta };
    if (isWrongPhilipsModel) update.title = 'Philips 5500 Series Fully Automatic Espresso Machine with LatteGo, EP5544/90';

    const { error } = await supabase.from('products').update(update).eq('id', product.id);
    if (error) throw new Error(`Could not update ${product.slug}: ${error.message}`);
    updated += 1;
    console.log(JSON.stringify({ slug: product.slug, removedSearchCopy: phraseMatch, brandMentionsBefore: brandCount, correctedPhilipsModel: isWrongPhilipsModel }));
  }

  console.log(`Scanned ${products.length} products; updated ${updated}.`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
