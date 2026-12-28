import type { Product } from '@/types/product';

/**
 * Legacy review-only products are intentionally not public in the coffee-only catalog.
 * The original fixtures are preserved in docs/legacy-noncoffee-review-products-backup-2026-11-29.md.
 */
export const reviewProducts: Record<string, Product> = {};

export function isReviewProduct(slug: string): boolean {
  return slug in reviewProducts;
}

export function getReviewProduct(slug: string): Product | null {
  return reviewProducts[slug] || null;
}
