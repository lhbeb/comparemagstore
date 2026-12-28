import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';

dotenv.config({ path: '.env.local' });
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error('Missing Takimia Supabase credentials.');

const supabase = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
const provenancePattern = /penvora|best ?buy|source (sku|offer|terms)|retailer (source )?sku|catalog sku|\bASIN\b|the seller|seller\x27s offer|(selected|the) offer|making this item available|retailer specifications/i;
const sourceFields = new Set(['source_url', 'source_sku', 'source_retrieved_via', 'source']);

async function main() {
  const { data: products, error } = await supabase.from('products').select('id,slug,title,description,images,meta');
  if (error) throw error;

  const changed: string[] = [];
  for (const product of products ?? []) {
    const meta = product.meta && typeof product.meta === 'object' && !Array.isArray(product.meta)
      ? { ...product.meta }
      : {};
    let dirty = false;

    for (const [field, value] of Object.entries(meta)) {
      const text = typeof value === 'string' ? value : JSON.stringify(value ?? '');
      const isProvenanceField = sourceFields.has(field) || /^(?:price_review_note)$/i.test(field);
      if (isProvenanceField && provenancePattern.test(text)) {
        delete meta[field];
        dirty = true;
      }
      if (field === 'source_sku') {
        delete meta[field];
        dirty = true;
      }
    }

    const searchable = JSON.stringify({
      title: product.title,
      description: product.description,
      images: product.images,
      meta,
    });
    if (provenancePattern.test(searchable)) {
      throw new Error(`Provenance text remains outside removable source metadata for ${product.slug}.`);
    }

    if (dirty) {
      const saved = await supabase.from('products').update({ meta }).eq('id', product.id).select('id').single();
      if (saved.error) throw new Error(`Metadata cleanup failed for ${product.slug}: ${saved.error.message}`);
      changed.push(product.slug);
    }
  }

  console.log(JSON.stringify({ scanned: products?.length ?? 0, cleaned: changed.length, slugs: changed }, null, 2));
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
