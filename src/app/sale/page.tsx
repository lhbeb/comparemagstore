import type { Metadata } from 'next';
import Link from 'next/link';
import ProductCard from '@/components/ProductCard';
import { getProducts } from '@/lib/data';
import { isCompareMagOutdoorProduct } from '@/config/categories';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Collection & Offers | CompareMag Patio & Outdoor Furniture',
  description:
    'Shop CompareMag outdoor and patio furniture including sectional sofas, dining sets, lounge chairs, fire pit tables, umbrellas, and outdoor accessories with free US shipping.',
};

export default async function SalePage() {
  const products = await getProducts();
  const saleProducts = products.filter(
    (product) =>
      product.published !== false &&
      product.inStock !== false &&
      isCompareMagOutdoorProduct(product) &&
      typeof product.originalPrice === 'number' &&
      product.originalPrice > product.price,
  );

  const hasActiveSale = saleProducts.length > 0;
  const displayedProducts = hasActiveSale
    ? saleProducts
    : products.filter((p) => p.published !== false && p.inStock !== false && isCompareMagOutdoorProduct(p));

  return (
    <main className="min-h-screen bg-[#F5F2EC]">
      <section className="bg-[#1F3A2E] px-4 py-14 text-white">
        <div className="container mx-auto max-w-7xl">
          <h1 className="text-3xl font-bold sm:text-4xl lg:text-5xl">
            {hasActiveSale ? 'Seasonal Offers' : 'CompareMag Collection'}
          </h1>
          <p className="mt-3 max-w-2xl text-base text-[#F5F2EC]/85 sm:text-lg">
            {hasActiveSale
              ? 'Save on select durable, weather-resistant patio and garden furniture with free standard US shipping.'
              : 'Explore our current outdoor and patio furniture collection with free standard US shipping.'}
          </p>
        </div>
      </section>

      <section className="container mx-auto max-w-7xl px-4 py-12">
        <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <p className="text-sm font-medium text-[#5C6158]">
            Showing {displayedProducts.length} {displayedProducts.length === 1 ? 'item' : 'items'}
          </p>
          <Link
            href="/search"
            className="text-sm font-semibold text-[#1F3A2E] underline underline-offset-4 hover:text-[#355B4A]"
          >
            Browse all products
          </Link>
        </div>

        <div className="grid grid-cols-2 gap-6 md:grid-cols-3 lg:grid-cols-4">
          {displayedProducts.map((product) => (
            <ProductCard key={product.id} product={product} showFullImage />
          ))}
        </div>
      </section>
    </main>
  );
}
