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
    description: 'Browse all currently listed CompareMag outdoor furniture and accessories.',
    terms: /.*/,
  },
  {
    label: 'Sectional Sofas',
    href: '/search?category=sectional-sofas',
    categoryKey: 'sectional-sofas',
    description: 'Shop modular and weather-resistant sectional sofas built for patio lounging.',
    terms: /sectional|sofa|couch|loveseat|conversation set|seating set/,
  },
  {
    label: 'Dining Sets',
    href: '/search?category=dining-sets',
    categoryKey: 'dining-sets',
    description: 'Explore outdoor dining tables, bistro sets, and patio dining ensembles.',
    terms: /dining|bistro|bar set|table set|dining chair|dining table/,
  },
  {
    label: 'Lounge Chairs',
    href: '/search?category=lounge-chairs',
    categoryKey: 'lounge-chairs',
    description: 'Find durable chaise lounges, Adirondack chairs, and outdoor seating.',
    terms: /lounge|chaise|adirondack|armchair|club chair|rocker|glider|hammock|chair/,
  },
  {
    label: 'Fire Pit Tables',
    href: '/search?category=fire-pit-tables',
    categoryKey: 'fire-pit-tables',
    description: 'Discover fire pit tables and outdoor heating centerpieces for cool evenings.',
    terms: /fire[\s-]?pit|fire[\s-]?table|hearth|propane|heater|chiminea/,
  },
  {
    label: 'Umbrellas',
    href: '/search?category=umbrellas',
    categoryKey: 'umbrellas',
    description: 'Browse cantilever umbrellas, patio parasols, and shade canopies.',
    terms: /umbrella|parasol|cantilever|canopy|gazebo|pergola|shade/,
  },
  {
    label: 'Outdoor Accessories',
    href: '/search?category=outdoor-accessories',
    categoryKey: 'outdoor-accessories',
    description: 'Complete your space with cushions, covers, planters, rugs, and side tables.',
    terms: /accessor|cushion|pillow|cover|planter|rug|lantern|ottoman|side table|coffee table|lighting|storage|deck box/,
  },
] as const;

export const POPULAR_CATEGORY_NAMES = CATALOG_NAVIGATION.slice(1).map((item) => item.label);

const OUTDOOR_CATALOG_TERMS = /patio|outdoor|garden|backyard|deck|porch|terrace|sectional|sofa|loveseat|dining|bistro|lounge|chaise|adirondack|fire[\s-]?pit|fire[\s-]?table|umbrella|parasol|cantilever|canopy|gazebo|pergola|cushion|cover|planter|ottoman|wicker|rattan|teak|acacia|rug|furniture/;

/** Public CompareMag catalog guard: outdoor furniture, shade, fire pits, and accessories. */
export function isCompareMagOutdoorProduct(product: Pick<Product, 'title' | 'brand' | 'category' | 'slug'>): boolean {
  const searchable = [product.title, product.brand, product.category, product.slug]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return OUTDOOR_CATALOG_TERMS.test(searchable);
}

/** @deprecated Alias kept for callers migrating from legacy catalog helper name. */
export const isCompareMagCoffeeProduct = isCompareMagOutdoorProduct;

export function productMatchesCategory(product: Product, category: CategoryNavItem): boolean {
  if (product.published === false || product.inStock === false || !isCompareMagOutdoorProduct(product)) return false;

  if (category.categoryKey === 'all-products') return true;

  // Prefer explicit DB category / collection tag so overlapping words (e.g. "chairs" inside
  // "Harriet Sofa Set with Fixed Chairs" or "Dining Chair") never cross-contaminate navbar menus.
  const prodCategory = String(product.category || '').trim().toLowerCase();
  if (prodCategory === category.label.toLowerCase()) return true;
  if (
    Array.isArray(product.collections) &&
    product.collections.some((c) => String(c || '').trim().toLowerCase() === category.categoryKey)
  ) {
    return true;
  }

  // Only fall back to regex matching if a product has no recognized catalog category assigned.
  const knownLabels = new Set(CATALOG_NAVIGATION.map((item) => item.label.toLowerCase()));
  if (prodCategory && knownLabels.has(prodCategory)) return false;

  const searchable = [
    product.title,
    product.category,
    product.slug,
  ].join(' ').toLowerCase();
  return category.terms.test(searchable);
}

export function filterProductsByCategory(products: Product[], categoryOrQuery: string): Product[] {
  const query = categoryOrQuery.trim().toLowerCase().replace(/[-_]+/g, ' ');
  const availableProducts = products.filter((product) => product.published !== false && isCompareMagOutdoorProduct(product));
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
