import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import type { Product } from '@/types/product';
import ProductCard from '@/components/ProductCard';

interface HomeProductSectionProps {
  id: string;
  title: string;
  description: string;
  href: string;
  products: Product[];
}

export default function HomeProductSection({
  id,
  title,
  description,
  href,
  products,
}: HomeProductSectionProps) {
  const featuredProducts = [...products]
    .sort((a, b) =>
      Number(Boolean(b.isFeatured)) - Number(Boolean(a.isFeatured)) ||
      (b.reviewCount ?? 0) - (a.reviewCount ?? 0) ||
      (b.rating ?? 0) - (a.rating ?? 0),
    )
    .slice(0, 8);

  if (featuredProducts.length === 0) return null;

  return (
    <section id={id} className="bg-[#f3f4f6] py-8 sm:py-10 md:py-12" aria-labelledby={`${id}-title`}>
      <div className="container mx-auto px-4">
        <div className="mb-4 flex items-end justify-between gap-4 sm:mb-5">
          <div className="min-w-0">
            <h2 id={`${id}-title`} className="text-xl font-bold text-[#0D1321] sm:text-2xl md:text-3xl">
              {title}
            </h2>
            <p className="mt-1.5 max-w-2xl text-sm leading-6 text-[#3859A1]/75 sm:text-base">
              {description}
            </p>
          </div>
          <Link
            href={href}
            className="inline-flex shrink-0 items-center gap-1.5 pb-1 text-sm font-semibold text-[#163780] transition-colors hover:text-[#52639f]"
          >
            <span className="hidden sm:inline">View all</span>
            <ArrowRight aria-hidden="true" className="h-5 w-5" />
          </Link>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {featuredProducts.map((product) => (
            <ProductCard key={product.id} product={product} showFullImage />
          ))}
        </div>
      </div>
    </section>
  );
}
