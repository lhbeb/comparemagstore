/**
 * Add Google Product Categories to Takimia Products
 * 
 * Maps Takimia product categories to Google Merchant Center taxonomy IDs
 * https://www.google.com/basepages/producttype/taxonomy-with-ids.en-US.txt
 */

import { config } from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import path from 'path';
import { deriveGoogleProductCategory } from '../src/lib/gmc-attributes';

// Load environment variables
config({ path: path.resolve(process.cwd(), '.env.local') });

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

if (!supabaseUrl || !supabaseServiceKey) {
  console.error('❌ Missing Supabase credentials');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseServiceKey);

interface ProductUpdate {
  id: string;
  slug: string;
  category: string;
  title: string;
  currentMeta: any;
  suggestedGmcCategory: string;
}

function determineGoogleCategory(product: any): string {
  return deriveGoogleProductCategory(product);
}

async function main() {
  console.log('🔍 Fetching Takimia products...\n');

  const { data: products, error } = await supabase
    .from('products')
    .select('*')
    .order('title');

  if (error) {
    console.error('❌ Error fetching products:', error);
    process.exit(1);
  }

  if (!products || products.length === 0) {
    console.log('No products found');
    return;
  }

  const updates: ProductUpdate[] = [];

  for (const product of products) {
    const currentMeta = product.meta || {};
    const suggestedCategory = determineGoogleCategory(product);

    // Check if already has gmc_category
    if (currentMeta.gmc_category === suggestedCategory) {
      continue; // Already set correctly
    }

    updates.push({
      id: product.id,
      slug: product.slug,
      category: product.category || 'Uncategorized',
      title: product.title,
      currentMeta,
      suggestedGmcCategory: suggestedCategory,
    });
  }

  if (updates.length === 0) {
    console.log('✅ All products already have Google categories set');
    return;
  }

  console.log(`📦 Found ${updates.length} products to update:\n`);

  updates.forEach((update, index) => {
    console.log(`${index + 1}. ${update.title}`);
    console.log(`   Category: ${update.category}`);
    console.log(`   Google Category ID: ${update.suggestedGmcCategory}`);
    console.log(`   Current gmc_category: ${update.currentMeta.gmc_category || 'Not set'}\n`);
  });

  console.log('📝 Updating products with Google categories...\n');

  let successCount = 0;
  let errorCount = 0;

  for (const update of updates) {
    const newMeta = {
      ...update.currentMeta,
      gmc_category: update.suggestedGmcCategory,
    };

    const { error } = await supabase
      .from('products')
      .update({ meta: newMeta })
      .eq('id', update.id);

    if (error) {
      console.error(`❌ Error updating ${update.slug}:`, error.message);
      errorCount++;
    } else {
      console.log(`✅ Updated ${update.slug}`);
      successCount++;
    }
  }

  console.log('\n📊 Summary:');
  console.log(`   ✅ Success: ${successCount}`);
  console.log(`   ❌ Errors: ${errorCount}`);
  console.log(`   📦 Total: ${updates.length}`);

  console.log('\n💡 Categories are derived from each product category/title with an appliance fallback.');
}

main().catch(console.error);
