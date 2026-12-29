import React, { Suspense } from 'react';
import ParallaxHero from '@/components/ParallaxHero';
import Hero from '@/components/Hero';
import SameDayShipping from '@/components/SameDayShipping';
import HomeProductSection from '@/components/HomeProductSection';
import HomeReviews from '@/components/HomeReviews';
import PopularCategories from '@/components/PopularCategories';
import { getProducts } from '@/lib/data';
import { homeReviews, homeReviewsStats } from '@/lib/homeReviews';
import ScrollToTop from '@/components/ScrollToTop';
import { CATALOG_NAVIGATION, productMatchesCategory, isCompareMagOutdoorProduct } from '@/config/categories';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  try {
    const products = await getProducts();
    const availableProducts = products.filter(
      (product) => product.images?.[0] && product.slug && product.published !== false && product.inStock !== false,
    );
    const outdoorProducts = availableProducts.filter(isCompareMagOutdoorProduct);
    const productsForCategory = (categoryKey: string) => {
      const category = CATALOG_NAVIGATION.find((item) => item.categoryKey === categoryKey);
      return category ? outdoorProducts.filter((product) => productMatchesCategory(product, category)) : [];
    };
    const sectionalSofas = productsForCategory('sectional-sofas');
    const diningSets = productsForCategory('dining-sets');
    const loungeChairs = productsForCategory('lounge-chairs');
    const firePitTables = productsForCategory('fire-pit-tables');
    const umbrellas = productsForCategory('umbrellas');
    const accessories = productsForCategory('outdoor-accessories');

    return (
      <>
        <Suspense fallback={null}>
          <ScrollToTop />
        </Suspense>
        <ParallaxHero />
        <Hero products={products} />
        <PopularCategories products={products} />

        <HomeProductSection
          id="sectional-sofas"
          title="Sectional Sofas"
          description="Modular, weather-resistant sectional sofas crafted for comfort and lasting style."
          href="/search?category=sectional-sofas"
          products={sectionalSofas}
        />

        <HomeProductSection
          id="dining-sets"
          title="Dining Sets"
          description="Durable patio dining sets designed to bring family and friends together outdoors."
          href="/search?category=dining-sets"
          products={diningSets}
        />

        <HomeProductSection
          id="lounge-chairs"
          title="Lounge Chairs"
          description="Relax outdoors in ergonomic chaise lounges, Adirondack chairs, and patio seating."
          href="/search?category=lounge-chairs"
          products={loungeChairs}
        />

        <SameDayShipping />

        <HomeProductSection
          id="fire-pit-tables"
          title="Fire Pit Tables"
          description="Stylish fire pit tables that extend outdoor gatherings well into the evening."
          href="/search?category=fire-pit-tables"
          products={firePitTables}
        />

        <HomeProductSection
          id="umbrellas"
          title="Umbrellas & Shade"
          description="Reliable patio umbrellas and shade canopies built to stand up to the elements."
          href="/search?category=umbrellas"
          products={umbrellas}
        />

        <HomeProductSection
          id="outdoor-accessories"
          title="Outdoor Accessories"
          description="Finish your patio with cushions, weather covers, planters, rugs, and side tables."
          href="/search?category=outdoor-accessories"
          products={accessories}
        />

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
