import React, { Suspense } from 'react';
import Hero from '@/components/Hero';
import SameDayShipping from '@/components/SameDayShipping';
import HomeProductSection from '@/components/HomeProductSection';
import HomeReviews from '@/components/HomeReviews';
import PopularCategories from '@/components/PopularCategories';
import { getProducts } from '@/lib/data';
import { homeReviews, homeReviewsStats } from '@/lib/homeReviews';
import ScrollToTop from '@/components/ScrollToTop';
import { CATALOG_NAVIGATION, productMatchesCategory, isCompareMagCoffeeProduct } from '@/config/categories';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  try {
    const products = await getProducts();
    const availableProducts = products.filter(
      (product) => product.images?.[0] && product.slug && product.published !== false && product.inStock !== false,
    );
    const coffeeProducts = availableProducts.filter(isCompareMagCoffeeProduct);
    const productsForCategory = (categoryKey: string) => {
      const category = CATALOG_NAVIGATION.find((item) => item.categoryKey === categoryKey);
      return category ? coffeeProducts.filter((product) => productMatchesCategory(product, category)) : [];
    };
    const espressoMachines = productsForCategory('espresso-machines');
    const automaticMachines = productsForCategory('automatic-coffee-machines');
    const coffeeMakers = productsForCategory('coffee-makers-and-brewers');
    const specialtyDrinks = productsForCategory('specialty-frozen-drinks');

    return (
      <>
        <Suspense fallback={null}>
          <ScrollToTop />
        </Suspense>
        <Hero products={products} />
        <PopularCategories products={products} />

        <HomeProductSection
          id="espresso-machines"
          title="Espresso Machines"
          description="Dial in café-style espresso, cappuccino, and barista drinks at home."
          href="/espresso-machines"
          products={espressoMachines}
        />

        <HomeProductSection
          id="coffee-makers"
          title="Automatic Coffee Machines"
          description="Find bean-to-cup and one-touch machines for effortless daily brewing."
          href="/search?category=automatic-coffee-machines"
          products={automaticMachines}
        />

        <HomeProductSection
          id="coffee-makers"
          title="Coffee Makers & Brewers"
          description="Explore dependable brewers, pod machines, and everyday coffee makers."
          href="/coffee-makers"
          products={coffeeMakers}
        />

        <HomeProductSection
          id="specialty-frozen-drinks"
          title="Specialty & Frozen Drinks"
          description="Create cold brew, frothed drinks, and frozen coffeehouse favorites."
          href="/search?category=specialty-frozen-drinks"
          products={specialtyDrinks}
        />

        <SameDayShipping />
        <HomeReviews
          reviews={homeReviews}
          averageRating={homeReviewsStats.averageRating}
          totalReviews={homeReviewsStats.totalReviews}
        />
      </>
    );
  } catch (error) {
    console.error('Error loading homepage:', error);
    return (
      <>
        <Hero />
        <div className="container mx-auto px-4 py-16 text-center">
          <h2 className="mb-4 text-2xl font-bold text-[#262626]">Unable to load products</h2>
          <p className="text-gray-600">Please refresh the page or try again later.</p>
        </div>
      </>
    );
  }
}
