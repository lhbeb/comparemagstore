import Image from 'next/image';
import Link from 'next/link';
import type { Product } from '@/types/product';

interface HeroProps {
  products?: Product[];
}

interface HeroTile {
  label: string;
  title: string;
  cta: string;
  href: string;
  image: string;
  alt: string;
}

interface HeroCategory {
  label: string;
  title: string;
  cta: string;
  href: string;
  matches: (product: Product) => boolean;
}

function productHref(product: Product) {
  return `/products/${product.slug}`;
}

function createTile(
  product: Product | undefined,
  label: string,
  title: string,
  cta = 'View Product',
  href?: string,
): HeroTile | null {
  if (!product?.images?.[0] || !product.slug) return null;

  return {
    label,
    title,
    cta,
    href: href || productHref(product),
    image: product.images[0],
    alt: product.title,
  };
}

function rankProducts(products: Product[]) {
  return [...products].sort((a, b) =>
    Number(Boolean(b.isFeatured)) - Number(Boolean(a.isFeatured)) ||
    (b.reviewCount ?? 0) - (a.reviewCount ?? 0) ||
    (b.rating ?? 0) - (a.rating ?? 0),
  );
}

function conciseProductTitle(product: Product) {
  let title = product.title.trim();
  const brand = product.brand?.trim();
  if (brand && title.toLowerCase().startsWith(brand.toLowerCase())) {
    title = title.slice(brand.length).trim().replace(/^[|:–—-]\s*/, '');
  }

  const concise = title.split(/\s+(?:with|w\/)\s+|\s+[–—|]\s+|\s+-\s+|,\s*/i)[0].trim();
  return concise.length > 48 ? `${concise.slice(0, 45).trimEnd()}...` : concise;
}

export default function Hero({ products = [] }: HeroProps) {
  const availableProducts = products.filter(
    (product) => product.images?.[0] && product.slug && product.published !== false && product.inStock !== false,
  );
  const searchText = (product: Product) => product.title.toLowerCase();
  const isOutdoorProduct = (product: Product) =>
    /patio|outdoor|garden|deck|porch|sectional|sofa|loveseat|dining|bistro|lounge|chaise|adirondack|fire[\s-]?pit|fire[\s-]?table|umbrella|parasol|canopy|gazebo|pergola|cushion|cover|planter|ottoman|wicker|rattan|teak|acacia|furniture/.test(searchText(product));

  const categories: HeroCategory[] = [
    {
      label: 'Sectional Sofas',
      title: 'Stylish, weather-resistant outdoor living',
      cta: 'Shop Sectionals',
      href: '/search?category=sectional-sofas',
      matches: (product) => isOutdoorProduct(product) && /sectional|sofa|couch|loveseat|conversation set/.test(searchText(product)),
    },
    {
      label: 'Dining Sets',
      title: 'Gather outdoors around lasting craftsmanship',
      cta: 'Shop Dining Sets',
      href: '/search?category=dining-sets',
      matches: (product) => isOutdoorProduct(product) && /dining|bistro|bar set|table set/.test(searchText(product)),
    },
    {
      label: 'Lounge Chairs',
      title: 'Built for comfort in every backyard',
      cta: 'Shop Lounge Chairs',
      href: '/search?category=lounge-chairs',
      matches: (product) => isOutdoorProduct(product) && /lounge|chaise|adirondack|rocker|glider|chair/.test(searchText(product)),
    },
    {
      label: 'Fire Pit Tables',
      title: 'Warm up cool evenings on the patio',
      cta: 'Shop Fire Pits',
      href: '/search?category=fire-pit-tables',
      matches: (product) => isOutdoorProduct(product) && /fire[\s-]?pit|fire[\s-]?table|hearth|heater/.test(searchText(product)),
    },
  ];

  const usedProductIds = new Set<string>();
  const categoryTiles = categories.flatMap((category) => {
    const product = rankProducts(availableProducts.filter(category.matches))
      .find((candidate) => !usedProductIds.has(candidate.id));
    if (!product) return [];
    usedProductIds.add(product.id);
    return [{ category, product }];
  });

  const remainingProduct = rankProducts(availableProducts).find((product) => !usedProductIds.has(product.id));
  if (categoryTiles.length === 0 && remainingProduct) {
    categoryTiles.push({
      category: {
        label: 'Patio & Garden',
        title: 'Thoughtful outdoor furniture for everyday living',
        cta: 'Shop All Products',
        href: '/search',
        matches: () => true,
      },
      product: remainingProduct,
    });
  }

  if (categoryTiles.length === 0) return null;

  const [lead, ...sideCategories] = categoryTiles;
  const mainTile = createTile(lead.product, lead.category.label, lead.category.title, lead.category.cta, lead.category.href);
  const sideTiles = sideCategories.slice(0, 3).map(({ category, product }) =>
    createTile(product, category.label, conciseProductTitle(product), category.cta, category.href),
  ).filter((tile): tile is HeroTile => Boolean(tile));
  if (!mainTile) return null;

  const [secondaryTile, ...smallTiles] = sideTiles;
  const hasSideTiles = Boolean(secondaryTile || smallTiles.length > 0);

  return (
    <section className="bg-[#F5F2EC] py-3 md:py-4" aria-labelledby="home-hero-title">
      <div className="container mx-auto px-4">
        <div className={`grid w-full gap-3 ${hasSideTiles ? 'lg:grid-cols-[1.08fr_1fr]' : ''}`}>
          <Link
            href={mainTile.href}
            className={`group relative min-h-[230px] overflow-hidden rounded-xl bg-[#16221C] shadow-sm sm:min-h-[280px] ${
              hasSideTiles ? 'lg:min-h-[392px]' : 'lg:min-h-[330px]'
            }`}
          >
            <Image
              src={mainTile.image}
              alt={mainTile.alt}
              fill
              priority
              sizes="(max-width: 1023px) 100vw, 50vw"
              className="object-contain object-right-bottom p-5 transition-transform duration-500 group-hover:scale-[1.03] sm:p-8"
              unoptimized={mainTile.image.startsWith('http')}
            />
            <div
              className="absolute inset-0 bg-gradient-to-r from-[#16221C] via-[#16221C]/86 to-[#16221C]/16"
              aria-hidden="true"
            />
            <div className="absolute bottom-3 left-3 right-3 max-w-none rounded-xl bg-[#16221C]/70 p-4 text-white sm:bottom-5 sm:left-5 sm:right-5 md:bottom-8 md:left-8 md:right-auto md:max-w-[460px] md:bg-[#16221C]/52 md:p-6">
              <p className="text-sm font-semibold text-[#F5F2EC]/85">{mainTile.label}</p>
              <h1
                id="home-hero-title"
                className="mt-2 line-clamp-2 text-2xl font-bold leading-tight text-white sm:text-3xl md:text-[2.45rem]"
              >
                {mainTile.title}
              </h1>
              <span className="mt-3 inline-flex items-center justify-center rounded-lg bg-[#1F3A2E] px-4 py-2 text-xs font-bold text-[#F5F2EC] transition-colors group-hover:bg-[#16221C] sm:px-5 sm:py-2.5 sm:text-sm">
                {mainTile.cta}
              </span>
            </div>
          </Link>

          {(secondaryTile || smallTiles.length > 0) && (
            <div className="hidden gap-3 lg:grid">
              {secondaryTile && (
                <Link
                  href={secondaryTile.href}
                  className="group grid min-h-[210px] overflow-hidden rounded-xl bg-white shadow-sm md:grid-cols-[1fr_1fr]"
                >
                  <div className="flex min-w-0 flex-col justify-center p-4 xl:p-5">
                    <p className="text-sm font-semibold text-[#1F3A2E]">{secondaryTile.label}</p>
                    <h2 className="mt-2 line-clamp-2 text-lg font-bold leading-tight text-[#262626] xl:text-xl">
                      {secondaryTile.title}
                    </h2>
                    <span className="mt-3 inline-flex w-fit items-center rounded-lg bg-[#1F3A2E] px-4 py-2 text-sm font-bold text-[#F5F2EC] transition-colors group-hover:bg-[#16221C]">
                      {secondaryTile.cta}
                    </span>
                  </div>
                  <div className="relative min-h-[190px] bg-white">
                    <Image
                      src={secondaryTile.image}
                      alt={secondaryTile.alt}
                      fill
                      sizes="(max-width: 1023px) 100vw, 35vw"
                      className="object-contain p-2 transition-transform duration-500 group-hover:scale-[1.04]"
                      unoptimized={secondaryTile.image.startsWith('http')}
                    />
                  </div>
                </Link>
              )}

              {smallTiles.length > 0 && (
                <div className="grid gap-3 md:grid-cols-2">
                  {smallTiles.map((tile) => (
                    <Link
                      key={tile.href}
                      href={tile.href}
                      className="group grid min-h-[169px] grid-cols-2 overflow-hidden rounded-xl bg-white shadow-sm"
                    >
                      <div className="flex min-w-0 flex-col justify-center p-4">
                        <p className="line-clamp-1 text-xs font-semibold text-[#1F3A2E]">{tile.label}</p>
                        <h2 className="mt-2 line-clamp-2 text-base font-bold leading-tight text-[#262626]">
                          {tile.title}
                        </h2>
                      </div>
                      <div className="relative bg-white">
                        <Image
                          src={tile.image}
                          alt={tile.alt}
                          fill
                          sizes="(max-width: 767px) 45vw, 20vw"
                          className="object-contain p-2 transition-transform duration-500 group-hover:scale-[1.05]"
                          unoptimized={tile.image.startsWith('http')}
                        />
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
