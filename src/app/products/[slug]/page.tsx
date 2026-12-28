import { getProductBySlug } from '@/lib/data';
import { getReviewProduct, isReviewProduct } from '@/lib/reviewProducts';
import { getSellerReviewsForProduct } from '@/lib/supabase/sellers';
import { formatValidSku, mapConditionToSchema } from '@/lib/conditions';
import { extractProductIdentifiers } from '@/lib/productIdentifiers';
import { merchantBrand, sanitizeFormattedMerchantCopy, sanitizeMerchantCopy } from '@/lib/merchantCopy';
import { notFound } from 'next/navigation';
import ProductPageClient from './ProductPageClient';
import ClearanceSaleBanner from '@/components/ClearanceSaleBanner';
import { getClearanceBannerEnabled } from '@/lib/site-settings';
import type { Metadata, ResolvingMetadata } from 'next';
import type { Review } from '@/types/product';

// Hardcoded base URL (no environment variable needed)
const BASE_URL = 'https://comparemag.com';

export const dynamic = 'force-dynamic';

export async function generateMetadata(
  { params }: { params: Promise<{ slug: string }> },
  _parent: ResolvingMetadata
): Promise<Metadata> {
  try {
    const { slug } = await params;
    if (!slug) return { title: 'Product Not Found | CompareMag' };

    let product = isReviewProduct(slug) ? getReviewProduct(slug) : null;
    if (!product) product = await getProductBySlug(slug);
    if (!product) return { title: 'Product Not Found | CompareMag' };

    const safeTitle = sanitizeMerchantCopy(product.title) || 'Product';
    const safeBrand = merchantBrand(product.brand);
    const safeDescription = sanitizeMerchantCopy(product.description);
    const title = `${safeTitle} - ${safeBrand} | ${product.category || ''} | CompareMag`;
    const description = safeDescription.substring(0, 155) + '...';
    const canonicalUrl = `${BASE_URL}/products/${product.slug}`;
    const currencyCode = product.currency || 'USD';
    const price = (product.price || 0).toFixed(2);
    const inStock = product.inStock !== false;

    const imageUrls = (product.images || []).map(img => ({
      url: new URL(img, BASE_URL).toString(),
      alt: safeTitle || 'Product image',
    }));

    return {
      title,
      description,
      keywords: sanitizeMerchantCopy(product.meta?.keywords) || `${safeTitle}, ${safeBrand}, ${product.category}`,
      alternates: {
        canonical: canonicalUrl,
      },
      openGraph: {
        title,
        description,
        url: canonicalUrl,
        siteName: 'CompareMag',
        type: 'website',
        images: imageUrls,
      },
      twitter: {
        card: 'summary_large_image',
        title,
        description,
        images: imageUrls.map(i => i.url),
      },
      // Extra OG product tags consumed by Facebook, Pinterest, Google Shopping
      other: {
        'og:type': 'product',
        'product:price:amount': price,
        'product:price:currency': currencyCode,
        'product:availability': inStock ? 'in stock' : 'out of stock',
        'product:brand': safeBrand,
        'product:retailer_item_id': product.slug || '',
      },
    };
  } catch (error) {
    console.error('Error generating metadata:', error);
    return {
      title: 'Product | CompareMag',
      description: 'Browse our products on CompareMag',
    };
  }
}

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await params;

    if (!slug || typeof slug !== 'string') {
      notFound();
    }

    let product = isReviewProduct(slug) ? getReviewProduct(slug) : null;
    if (!product) product = await getProductBySlug(slug);
    if (!product) notFound();

    const clearanceBannerEnabled = await getClearanceBannerEnabled();

    // Include only seller-stored reviews explicitly associated with this product.
    let sellerReviews: Review[] = [];
    if (product.sellerId) {
      try {
        sellerReviews = await getSellerReviewsForProduct(product.sellerId, product.slug, product.title);
      } catch {
        // Silently ignore – don't break product page if seller fetch fails
      }
    }

    const schemaDescription = sanitizeMerchantCopy(product!.description);
    const p = {
      ...product!,
      title: sanitizeMerchantCopy(product!.title) || 'Product',
      description: sanitizeFormattedMerchantCopy(product!.description),
      brand: merchantBrand(product!.brand),
      meta: product!.meta
        ? {
            ...product!.meta,
            title: sanitizeMerchantCopy(product!.meta.title),
            description: sanitizeMerchantCopy(product!.meta.description),
            keywords: sanitizeMerchantCopy(product!.meta.keywords),
          }
        : product!.meta,
    };
    const inStock = p.inStock !== false;
    const productReviews = Array.isArray(p.reviews) ? p.reviews : [];
    const hasReviews = productReviews.length > 0 && (p.reviewCount || 0) > 0 && (p.rating || 0) > 0;

    // priceValidUntil: 1 year from today — expected by Google Merchant Center
    const priceValidUntil = new Date();
    priceValidUntil.setFullYear(priceValidUntil.getFullYear() + 1);

    const displaySku = formatValidSku(p, slug);
    const identifiers = extractProductIdentifiers(p);
    // Generate Product Schema for Rich Snippets
    const productSchema: Record<string, any> = {
      "@context": "https://schema.org",
      "@type": "Product",
      "name": p.title || 'Product',
      "description": schemaDescription || '',
      "image": (p.images || []).map((img: string) => {
        try { return new URL(img, BASE_URL).toString(); } catch { return img; }
      }),
      "brand": {
        "@type": "Brand",
        "name": p.brand || ''
      },
      "category": p.category || '',
      "sku": displaySku,
      ...(identifiers.gtin ? { "gtin": identifiers.gtin } : {}),
      ...(identifiers.mpn ? { "mpn": identifiers.mpn } : {}),
      "offers": {
        "@type": "Offer",
        "price": p.price || 0,
        "priceCurrency": p.currency || "USD",
        "validFrom": new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
        "priceValidUntil": priceValidUntil.toISOString().slice(0, 10),
        "availability": inStock
          ? "https://schema.org/InStock"
          : "https://schema.org/OutOfStock",
        "itemCondition": mapConditionToSchema(p.condition),
        "url": `${BASE_URL}/products/${p.slug}`,
        "seller": {
          "@type": "Organization",
          "name": "CompareMag"
        },
        "hasMerchantReturnPolicy": {
          "@type": "MerchantReturnPolicy",
          "applicableCountry": ["US"],
          "returnPolicyCategory": "https://schema.org/MerchantReturnFiniteReturnWindow",
          "merchantReturnDays": 30,
          "returnMethod": "https://schema.org/ReturnByMail",
          "returnFees": "https://schema.org/FreeReturn",
          "returnShippingFeesAmount": {
            "@type": "MonetaryAmount",
            "value": 0,
            "currency": "USD"
          },
          "returnLabelSource": "https://schema.org/ReturnLabelInBox",
          "restockingFee": 0,
          "refundType": "https://schema.org/FullRefund"
        },
        "shippingDetails": [
          {
            "@type": "OfferShippingDetails",
            "shippingRate": {
              "@type": "MonetaryAmount",
              "value": 0,
              "currency": "USD"
            },
            "shippingDestination": {
              "@type": "DefinedRegion",
              "addressCountry": "US"
            },
            "deliveryTime": {
              "@type": "ShippingDeliveryTime",
              "handlingTime": {
                "@type": "QuantitativeValue",
                "minValue": 0,
                "maxValue": 1,
                "unitCode": "DAY"
              },
              "transitTime": {
                "@type": "QuantitativeValue",
                "minValue": 5,
                "maxValue": 9,
                "unitCode": "DAY"
              }
            }
          }
        ]
      },
    };

    // Only add aggregateRating when there ARE real reviews —
    // Google rejects / ignores ratings with reviewCount=0
    if (hasReviews) {
      productSchema["aggregateRating"] = {
        "@type": "AggregateRating",
        "ratingValue": p.rating,
        "reviewCount": p.reviewCount,
        "bestRating": 5,
        "worstRating": 1
      };
      productSchema["review"] = productReviews.slice(0, 5).map((review: any) => ({
        "@type": "Review",
        "author": { "@type": "Person", "name": review.author || 'Anonymous' },
        "reviewRating": {
          "@type": "Rating",
          "ratingValue": review.rating || 0,
          "bestRating": 5,
          "worstRating": 1
        },
        "reviewBody": review.content || '',
        ...(review.date ? { "datePublished": review.date } : {}),
      }));
    }

    // Generate Breadcrumb Schema
    const breadcrumbSchema = {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      "itemListElement": [
        { "@type": "ListItem", "position": 1, "name": "Home", "item": BASE_URL },
        { "@type": "ListItem", "position": 2, "name": "Products", "item": `${BASE_URL}/#products` },
        {
          "@type": "ListItem", "position": 3,
          "name": p.category || 'Category',
          "item": `${BASE_URL}/#products?category=${encodeURIComponent(p.category || '')}`
        },
        { "@type": "ListItem", "position": 4, "name": p.title || 'Product', "item": `${BASE_URL}/products/${p.slug}` }
      ]
    };

    return (
      <>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(productSchema) }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbSchema) }}
        />
        {clearanceBannerEnabled && <ClearanceSaleBanner />}
        <ProductPageClient
          product={p}
          sellerReviews={sellerReviews}
          clearanceBannerEnabled={clearanceBannerEnabled}
          displaySku={displaySku}
        />
      </>
    );
  } catch (error) {
    console.error('Error in ProductPage:', error);
    notFound();
  }
}
