/**
 * Google Merchant Center XML Product Feed
 * GET /api/google/feed
 * 
 * Returns an XML feed that GMC can fetch directly
 */

import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { formatCompareMagGmcId } from '@/lib/conditions';
import { isGmcFeedEligibleProduct } from '@/lib/gmc';
import { enrichGmcDescription, hasGmcDescriptionProvenanceLeak, toGmcPlainText } from '@/lib/gmc-description';
import { deriveGmcAttributes } from '@/lib/gmc-attributes';
import { isCompareMagOutdoorProduct } from '@/config/categories';
import { toCompareMagProductImageUrl } from '@/lib/productImageUrls';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

if (!supabaseUrl || !supabaseServiceKey) {
  throw new Error('Missing Supabase credentials');
}

const supabase = createClient(supabaseUrl, supabaseServiceKey);

interface Product {
  id: string;
  sku?: string;
  slug: string;
  title: string;
  description: string;
  price: number;
  original_price?: number;
  images: string[];
  condition: string;
  category: string;
  brand: string;
  in_stock: boolean;
  published?: boolean;
  meta?: Record<string, unknown> | null;
}

function escapeXml(unsafe: string): string {
  if (!unsafe) return '';
  return String(unsafe)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function mapConditionToGMC(condition: string): string {
  const cond = condition.toLowerCase();
  if (cond.includes('refurbish') || cond.includes('open-box') || cond === 'open box') {
    return 'refurbished';
  } else if (cond.includes('used') || cond.includes('pre-owned') || cond.includes('preowned')) {
    return 'used';
  }
  return 'new';
}

function identifierTags(product: Product): string {
  const meta = product.meta || {};
  const forceNoIdentifier = meta.gmc_identifier_exists === false || String(meta.gmc_identifier_exists || '').toLowerCase() === 'no';
  if (forceNoIdentifier) {
    return '    <g:identifier_exists>no</g:identifier_exists>';
  }
  const gtin = String(meta.gtin || meta.upc || meta.ean || meta.barcode || '').trim();
  const mpn = String(meta.mpn || '').trim();
  const tags = [
    gtin ? `    <g:gtin>${escapeXml(gtin)}</g:gtin>` : '',
    mpn ? `    <g:mpn>${escapeXml(mpn)}</g:mpn>` : '',
  ].filter(Boolean);

  return tags.length
    ? `${tags.join('\n')}\n    <g:identifier_exists>yes</g:identifier_exists>`
    : '    <g:identifier_exists>no</g:identifier_exists>';
}

function generateProductXml(product: Product, baseUrl: string): string {
  const images = (product.images || []).map((img) => {
    const proxied = toCompareMagProductImageUrl(img);
    try { return new URL(proxied, baseUrl).toString(); } catch { return proxied; }
  });
  const imageLink = images[0] || `${baseUrl}/placeholder.jpg`;
  const additionalImages = images
    .slice(1, 11)
    .map((img) => `    <g:additional_image_link>${escapeXml(img)}</g:additional_image_link>`)
    .join('\n');

  const availability = product.in_stock ? 'in_stock' : 'out_of_stock';
  const condition = mapConditionToGMC(product.condition);
  const brand = escapeXml((product.brand || 'CompareMag').trim());
  const gmcAttributes = deriveGmcAttributes(product);
  
  // Clean and truncate title and description
  const title = escapeXml(product.title.substring(0, 150));
  const description = escapeXml(toGmcPlainText(enrichGmcDescription(product)).substring(0, 5000));
  const shippingTags = `    <g:shipping>
      <g:country>US</g:country>
      <g:service>Free Standard Shipping</g:service>
      <g:price>0.00 USD</g:price>
      <g:min_handling_time>0</g:min_handling_time>
      <g:max_handling_time>1</g:max_handling_time>
      <g:min_transit_time>5</g:min_transit_time>
      <g:max_transit_time>9</g:max_transit_time>
    </g:shipping>`;
  
  return `  <item>
    <g:id>${escapeXml(formatCompareMagGmcId(product))}</g:id>
    <g:title>${title}</g:title>
    <g:description>${description}</g:description>
    <g:link>${baseUrl}/products/${escapeXml(product.slug)}</g:link>
    <g:image_link>${escapeXml(imageLink)}</g:image_link>
${additionalImages}
    <g:price>${product.price.toFixed(2)} USD</g:price>
    <g:availability>${availability}</g:availability>
    <g:condition>${condition}</g:condition>
    <g:brand>${brand}</g:brand>
    <g:product_type>${escapeXml(String(product.meta?.gmc_product_type || product.category).trim())}</g:product_type>
${gmcAttributes.googleProductCategory ? `    <g:google_product_category>${escapeXml(gmcAttributes.googleProductCategory)}</g:google_product_category>\n` : ''}
${product.meta?.gmc_color ? `    <g:color>${escapeXml(String(product.meta.gmc_color))}</g:color>\n` : ''}${product.meta?.gmc_size ? `    <g:size>${escapeXml(String(product.meta.gmc_size))}</g:size>\n` : ''}${product.meta?.gmc_material ? `    <g:material>${escapeXml(String(product.meta.gmc_material))}</g:material>\n` : ''}${gmcAttributes.gender ? `    <g:gender>${escapeXml(gmcAttributes.gender)}</g:gender>\n` : ''}${gmcAttributes.ageGroup ? `    <g:age_group>${escapeXml(gmcAttributes.ageGroup)}</g:age_group>\n` : ''}${identifierTags(product)}
${shippingTags}
  </item>`;
}

export async function GET() {
  try {
    const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://comparemag.com';
    
    console.log('📦 Fetching products for GMC feed...');

    // Fetch all published, in-stock products
    const { data: products, error } = await supabase
      .from('products')
      .select('*')
      .eq('published', true)
      .eq('in_stock', true)
      .order('title');

    if (error) {
      console.error('❌ Error fetching products:', error);
      throw error;
    }

    const eligibleProducts = (products || []).filter((product: Product) => {
      if (product.meta?.published === false) return false;
      const currency = String((product.meta?.currency as string | undefined) || 'USD').toUpperCase();
      if (currency !== 'USD') return false;
      if (!isCompareMagOutdoorProduct(product)) return false;
      if (!isGmcFeedEligibleProduct({ ...product, currency })) return false;
      const unsafeDescription = hasGmcDescriptionProvenanceLeak(enrichGmcDescription(product));
      const unsafeImagePath = Array.isArray(product.images) && product.images.some((image) =>
        typeof image === 'string' && /(?:^|[/:.])(?:penvora|best[-_ ]?buy)(?:[./_-]|$)/i.test(image));
      if (unsafeDescription || unsafeImagePath) return false;
      return true;
    });

    if (eligibleProducts.length === 0) {
      console.log('⚠️ No GMC-eligible outdoor furniture products found');
      const emptyFeed = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <title>CompareMag Product Catalog</title>
    <link>${baseUrl}</link>
            <description>Current product listings available from CompareMag in the United States.</description>
    <lastBuildDate>${new Date().toISOString()}</lastBuildDate>
  </channel>
</rss>`;
      
      return new NextResponse(emptyFeed, {
        status: 200,
        headers: {
          'Content-Type': 'application/xml; charset=utf-8',
          'Cache-Control': 'public, max-age=3600',
        },
      });
    }

    console.log(`✅ Found ${eligibleProducts.length} GMC-eligible outdoor furniture products for feed`);

    // Generate XML items
    const items = eligibleProducts
      .map((product: Product) => generateProductXml(product, baseUrl))
      .join('\n');

    const xmlFeed = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <title>CompareMag Product Catalog</title>
    <link>${baseUrl}</link>
    <description>Current product listings available from CompareMag in the United States.</description>
    <lastBuildDate>${new Date().toISOString()}</lastBuildDate>
${items}
  </channel>
</rss>`;

    console.log('✅ XML feed generated successfully');

    return new NextResponse(xmlFeed, {
      status: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
      },
    });
  } catch (error: any) {
    console.error('❌ Error generating GMC feed:', error);
    
    const errorFeed = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <title>CompareMag Product Catalog - Error</title>
    <link>https://comparemag.com</link>
    <description>Error generating feed: ${escapeXml(error.message)}</description>
  </channel>
</rss>`;

    return new NextResponse(errorFeed, {
      status: 500,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
      },
    });
  }
}
