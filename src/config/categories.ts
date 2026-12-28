import type { Product } from '@/types/product';

export interface CategoryNavItem {
  label: string;
  href: string;
  categoryKey: string;
  description: string;
  terms: RegExp;
}

export const CATALOG_NAVIGATION: readonly CategoryNavItem[] = [
  {
    label: 'All Products',
    href: '/search',
    categoryKey: 'all-products',
    description: 'Browse all currently listed CompareMag products.',
    terms: /.*/,
  },
  {
    label: 'Espresso Machines',
    href: '/espresso-machines',
    categoryKey: 'espresso-machines',
    description: 'Shop espresso machines for shots, cappuccinos, and barista-style drinks.',
    terms: /espresso|cappuccino|barista/,
  },
  {
    label: 'Automatic Coffee Machines',
    href: '/search?category=automatic-coffee-machines',
    categoryKey: 'automatic-coffee-machines',
    description: 'Find one-touch and bean-to-cup machines for effortless daily coffee.',
    terms: /automatic|bean[\s-]?to[\s-]?cup|super[\s-]?automatic|one[\s-]?touch|autobarista|magnifica|jura/,
  },
  {
    label: 'Coffee Makers & Brewers',
    href: '/coffee-makers',
    categoryKey: 'coffee-makers-and-brewers',
    description: 'Explore pod, drip, cold-brew, and specialty coffee makers.',
    terms: /coffee maker|coffee machine|coffee brewer|k[\s-]?cup|brew|pod/,
  },
  {
    label: 'Specialty & Frozen Drinks',
    href: '/search?category=specialty-frozen-drinks',
    categoryKey: 'specialty-frozen-drinks',
    description: 'Discover cold-brew, milk-frothing, and frozen-drink machines.',
    terms: /cold brew|froth|milk|slushi|frozen drink|creami/,
  },
] as const;

export const POPULAR_CATEGORY_NAMES = CATALOG_NAVIGATION.slice(1).map((item) => item.label);

const COFFEE_CATALOG_TERMS = /coffee|espresso|cappuccino|barista|grinder|brew|bean[\s-]?to[\s-]?cup|froth|slushi|frozen drink|k[\s-]?cup|keurig|jura|gaggia|breville|del.?longhi|ninja|lavazza|philips|hamilton beach|bella/;

/** Public CompareMag catalog guard: only coffee and beverage equipment is in scope. */
export function isCompareMagCoffeeProduct(product: Pick<Product, 'title' | 'brand' | 'category' | 'slug'>): boolean {
  const searchable = [product.title, product.brand, product.category, product.slug]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return COFFEE_CATALOG_TERMS.test(searchable);
}

export function productMatchesCategory(product: Product, category: CategoryNavItem): boolean {
  if (product.published === false || product.inStock === false || !isCompareMagCoffeeProduct(product)) return false;

  if (category.categoryKey === 'coffee-and-espresso' || category.categoryKey === 'espresso-machines') {
    const title = product.title.toLowerCase();
    return /coffee|espresso|barista|grinder|brew|bean[\s-]?to[\s-]?cup/.test(title) &&
      !/creami|slushi|ice cream|frozen drink/.test(title);
  }

  const searchable = [
    product.title,
    product.category,
    product.slug,
    ...(product.collections ?? []),
  ].join(' ').toLowerCase();
  return category.terms.test(searchable);
}

export function filterProductsByCategory(products: Product[], categoryOrQuery: string): Product[] {
  const query = categoryOrQuery.trim().toLowerCase().replace(/[-_]+/g, ' ');
  const availableProducts = products.filter((product) => product.published !== false && isCompareMagCoffeeProduct(product));
  if (!query || query === 'all' || query === 'all products') return availableProducts;

  const category = CATALOG_NAVIGATION.find(
    (item) => item.categoryKey === query.replace(/\s+/g, '-') || item.label.toLowerCase() === query,
  );
  if (category) {
    return category.categoryKey === 'all-products'
      ? availableProducts
      : availableProducts.filter((product) => productMatchesCategory(product, category));
  }

  return availableProducts.filter((product) => {
    const searchable = [product.title, product.category, product.slug, ...(product.collections ?? [])]
      .join(' ')
      .toLowerCase();
    return searchable.includes(query);
  });
}
