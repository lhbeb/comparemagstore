import { NextResponse } from 'next/server';
import { getAllProducts } from '@/lib/data';
import { formatCompareMagGmcId, mapConditionToGmc } from '@/lib/conditions';
import { isGmcFeedEligibleProduct } from '@/lib/gmc';
import { enrichGmcDescription, hasGmcDescriptionProvenanceLeak, toGmcPlainText } from '@/lib/gmc-description';
import { deriveGmcAttributes } from '@/lib/gmc-attributes';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const BASE_URL = 'https://comparemag.com';

function escapeXml(unsafe: string): string {
  return unsafe
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export async function GET() {
  try {
    let products: any[] = [];
    try {
      products = await getAllProducts();
    } catch (e) {
      console.error('Error fetching products for Google feed:', e);
    }

    const candidates = products
      .filter(isGmcFeedEligibleProduct)
      .filter((p) => (p.currency || 'USD').toUpperCase() === 'USD');
    const safeProducts = candidates.filter((product) => {
      const unsafeDescription = hasGmcDescriptionProvenanceLeak(enrichGmcDescription(product));
      const unsafeImagePath = Array.isArray(product.images) && product.images.some((image: unknown) =>
        typeof image === 'string' && /(?:^|[/:.])(?:penvora|best[-_ ]?buy)(?:[./_-]|$)/i.test(image));
      if (unsafeDescription || unsafeImagePath) {
        console.error('Excluded product from GMC feed due to source-provenance content:', product.slug);
        return false;
      }
      return true;
    });
    if (safeProducts.length !== candidates.length) {
      console.error(`Excluded ${candidates.length - safeProducts.length} GMC product(s) pending content/image cleanup.`);
    }

    const itemsXml = safeProducts
      .map((p) => {
        const sku = formatCompareMagGmcId(p);
        const title = escapeXml(p.title || 'Product');
        const description = escapeXml(toGmcPlainText(enrichGmcDescription(p)));
        const link = `${BASE_URL}/products/${p.slug}`;
        
        const itemPrice = Number(p.price || 0);
        const itemCurrency = (p.currency || 'USD').toUpperCase();

        const priceStr = `${itemPrice.toFixed(2)} ${itemCurrency}`;
        const availability = p.inStock === false ? 'out_of_stock' : 'in_stock';
        const condition = mapConditionToGmc(p.condition);
        const brand = escapeXml((p.brand || 'CompareMag').trim());
        const category = escapeXml(String(p.meta?.gmc_product_type || p.category || 'Home & Garden').trim());

        let imageLink = '';
        if (p.images && p.images.length > 0) {
          try {
            imageLink = new URL(p.images[0], BASE_URL).toString();
          } catch {
            imageLink = p.images[0];
          }
        }
        imageLink = escapeXml(imageLink);

        const additionalImageTags = Array.isArray(p.images) && p.images.length > 1
          ? p.images.slice(1, 11).map((imgUrl: string) => {
              let fullUrl = imgUrl;
              try { fullUrl = new URL(imgUrl, BASE_URL).toString(); } catch {}
              return `\n      <g:additional_image_link>${escapeXml(fullUrl)}</g:additional_image_link>`;
            }).join('')
          : '';

        const gtin = escapeXml(p.gtin || p.meta?.gtin || p.meta?.upc || p.meta?.ean || p.meta?.barcode || '');
        const mpn = escapeXml(p.mpn || p.meta?.mpn || '');
        const forceNoIdentifier = p.meta?.gmc_identifier_exists === false || String(p.meta?.gmc_identifier_exists || '').toLowerCase() === 'no';
        const hasIdentifier = !forceNoIdentifier && Boolean(gtin || mpn);

        const identifierTags = hasIdentifier
          ? `${gtin ? `\n      <g:gtin>${gtin}</g:gtin>` : ''}${mpn ? `\n      <g:mpn>${mpn}</g:mpn>` : ''}\n      <g:identifier_exists>yes</g:identifier_exists>`
          : `\n      <g:identifier_exists>no</g:identifier_exists>`;

        const shippingTags = `
      <g:shipping>
        <g:country>US</g:country>
        <g:service>Free Standard Shipping</g:service>
        <g:price>0.00 ${itemCurrency}</g:price>
        <g:min_handling_time>0</g:min_handling_time>
        <g:max_handling_time>1</g:max_handling_time>
        <g:min_transit_time>5</g:min_transit_time>
        <g:max_transit_time>9</g:max_transit_time>
      </g:shipping>`;
        
        const gmcAttributes = deriveGmcAttributes(p);
        const gmcCategory = gmcAttributes.googleProductCategory
          ? `\n      <g:google_product_category>${escapeXml(gmcAttributes.googleProductCategory)}</g:google_product_category>`
          : '';
        const gmcAgeGroup = gmcAttributes.ageGroup ? `\n      <g:age_group>${escapeXml(gmcAttributes.ageGroup)}</g:age_group>` : '';
        const gmcColor = p.meta?.gmc_color ? `\n      <g:color>${escapeXml(String(p.meta.gmc_color))}</g:color>` : '';
        const gmcGender = gmcAttributes.gender ? `\n      <g:gender>${escapeXml(gmcAttributes.gender)}</g:gender>` : '';
        const gmcSize = p.meta?.gmc_size ? `\n      <g:size>${escapeXml(String(p.meta.gmc_size))}</g:size>` : '';
        const gmcMaterial = p.meta?.gmc_material ? `\n      <g:material>${escapeXml(String(p.meta.gmc_material))}</g:material>` : '';
        const itemGroupId = p.meta?.item_group_id || p.meta?.itemGroupId;
        const gmcItemGroupId = itemGroupId ? `\n      <g:item_group_id>${escapeXml(String(itemGroupId))}</g:item_group_id>` : '';
        const shippingWeight = p.meta?.shipping_weight || p.meta?.shippingWeight;
        const gmcShippingWeight = shippingWeight ? `\n      <g:shipping_weight>${escapeXml(String(shippingWeight))}</g:shipping_weight>` : '';

        return `
    <item>
      <g:id>${sku}</g:id>
      <title>${title}</title>
      <description>${description}</description>
      <link>${link}</link>
      <g:image_link>${imageLink}</g:image_link>${additionalImageTags}
      <g:price>${priceStr}</g:price>
      <g:availability>${availability}</g:availability>
      <g:condition>${condition}</g:condition>
      <g:brand>${brand}</g:brand>
      <g:product_type>${category}</g:product_type>${gmcCategory}${gmcAgeGroup}${gmcColor}${gmcGender}${gmcSize}${gmcMaterial}${gmcItemGroupId}${gmcShippingWeight}${identifierTags}${shippingTags}
    </item>`;
      })
      .join('');

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <title>CompareMag Product Catalog</title>
    <link>${BASE_URL}</link>
    <description>Current product listings available from CompareMag in the United States.</description>
    ${itemsXml}
  </channel>
</rss>`;

    return new NextResponse(xml, {
      status: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'no-store, max-age=0',
      },
    });
  } catch (error) {
    console.error('Error generating GMC feed:', error);
    return new NextResponse('Error generating feed', { status: 500 });
  }
}
