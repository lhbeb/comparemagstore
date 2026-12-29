import Image from 'next/image';
import Link from 'next/link';
import type { Product } from '@/types/product';
import { CATALOG_NAVIGATION, productMatchesCategory } from '@/config/categories';

const desktopColumnClasses = [
  '',
  'lg:grid-cols-1',
  'lg:grid-cols-2',
  'lg:grid-cols-3',
  'lg:grid-cols-4',
  'lg:grid-cols-5',
  'lg:grid-cols-6',
];

interface PopularCategoriesProps {
  products: Product[];
}

export default function PopularCategories({ products }: PopularCategoriesProps) {
  const usedProductIds = new Set<string>();
  const usedImages = new Set<string>();

  const categories = CATALOG_NAVIGATION
    .filter((item) => item.categoryKey !== 'all-products' && item.categoryKey !== 'umbrellas')
    .slice(0, 5)
    .map((navItem) => {
    const name = navItem.label;
    const categoryProducts = products.filter((product) => productMatchesCategory(product, navItem));
    const href = navItem.href;

    const selectedProduct = categoryProducts.find((product) =>
      !usedProductIds.has(product.id) &&
      (product.images || []).some((productImage) =>
        typeof productImage === 'string' && productImage.trim() && !usedImages.has(productImage.trim()),
      ),
    );
    const image = selectedProduct?.images?.find((productImage) =>
      typeof productImage === 'string' && productImage.trim() && !usedImages.has(productImage.trim()),
    );

    if (selectedProduct && image) {
      usedProductIds.add(selectedProduct.id);
      usedImages.add(image.trim());
    }

    return {
      name,
      href,
      count: categoryProducts.length,
      image,
    };
  }).filter((category) => category.count > 0 && category.image);

  if (categories.length === 0) return null;
  const desktopColumns = Math.min(categories.length, 5);

  return (
    <section className="bg-[#F5F2EC] py-14 md:py-20" aria-labelledby="popular-categories-title">
      <div className="container mx-auto px-4">
        <div className="mx-auto max-w-7xl">
          <div className="mb-8 text-center md:mb-10">
            <h2
              id="popular-categories-title"
              className="text-3xl font-bold tracking-tight text-[#1F3A2E] md:text-4xl"
            >
              Shop by Category
            </h2>
            <p className="mx-auto mt-3 max-w-2xl text-sm leading-6 text-[#355B4A]/75 md:text-base">
              Explore patio and garden furniture crafted for comfort and outdoor living.
            </p>
          </div>

          <div className={`grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 ${desktopColumnClasses[desktopColumns]}`}>
            {categories.map((category) => (
              <Link
                key={category.name}
                href={category.href}
                className="relative mx-auto w-full max-w-[290px] overflow-hidden rounded-2xl border border-[#1F3A2E]/10 bg-white shadow-[0_12px_30px_rgba(31,58,46,0.06)] transition-colors duration-200 hover:border-[#1F3A2E]/25"
                aria-label={`Shop ${category.name}`}
              >
                <div className="relative aspect-square overflow-hidden bg-white p-3 sm:p-5">
                  <Image
                    src={category.image!}
                    alt={`${category.name} collection`}
                    fill
                    sizes="(max-width: 1023px) 50vw, 20vw"
                    className="object-contain p-5 sm:p-7"
                  />
                </div>

                <div className="flex min-h-20 items-center bg-[#1F3A2E] px-4 py-4 text-[#F5F2EC] sm:px-5">
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold leading-tight sm:text-base">
                      {category.name}
                    </h3>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
