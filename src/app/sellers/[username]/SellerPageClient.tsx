"use client";

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { MapPin, Calendar, ShieldCheck, Star, Package, HelpCircle, ChevronLeft, ChevronRight, Mail } from 'lucide-react';
import type { Seller } from '@/types/seller';
import type { Product } from '@/types/product';
import ProductCard from '@/components/ProductCard';
import SellerReviews from '@/components/SellerReviews';

interface Props {
  seller: Seller;
  initialProducts?: Product[];
}

const getPageNumbers = (current: number, total: number) => {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages: (number | string)[] = [1];
  if (current > 3) pages.push('...');
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  for (let i = start; i <= end; i++) pages.push(i);
  if (current < total - 2) pages.push('...');
  if (total > 1) pages.push(total);
  return pages;
};

export default function SellerPageClient({ seller, initialProducts }: Props) {
  const [products, setProducts] = useState<Product[]>(initialProducts ?? []);
  const [loading, setLoading] = useState(!initialProducts);
  const [currentPage, setCurrentPage] = useState(1);
  const PRODUCTS_PER_PAGE = 12;

  useEffect(() => {
    if (initialProducts) return;
    const fetchSellerProducts = async () => {
      try {
        // We'll create a new endpoint just for fetching a seller's products by ID, or we fetch all and filter client side.
        // It's more efficient to create a quick endpoint, or just do it inside a server action or API route.
        // Let's call our existing products API and filter for now (until we hit scale), 
        // to avoid rewriting too many API routes. Actually, let's just make a dedicated route /api/sellers/[id]/products
        
        const res = await fetch(`/api/sellers/id/${seller.id}/products`);
        if (res.ok) {
          const data = await res.json();
          setProducts(data);
        } else {
          // Fallback: fetch all and filter
          const fallbackRes = await fetch('/api/admin/products');
          if (fallbackRes.ok) {
            const allProducts = await fallbackRes.json();
            setProducts(allProducts.filter((p: any) => p.sellerId === seller.id || p.seller_id === seller.id));
          }
        }
      } catch (err) {
        console.error('Failed to load seller products:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchSellerProducts();
  }, [seller.id, initialProducts]);

  const totalPages = Math.ceil(products.length / PRODUCTS_PER_PAGE);
  const displayedProducts = products.slice(
    (currentPage - 1) * PRODUCTS_PER_PAGE,
    currentPage * PRODUCTS_PER_PAGE
  );

  return (
    <div className="min-h-screen bg-[#F0F6FF] flex flex-col font-sans">
      
      {/* Hero Section */}
      <div className="bg-gradient-to-br from-[#163780] to-[#163780] text-[#F0F6FF] pt-24 pb-12 rounded-b-[40px] shadow-lg relative overflow-hidden">
        <div className="absolute inset-0 bg-[url('/grid-pattern.svg')] opacity-10"></div>
        <div className="absolute top-0 right-0 w-[500px] h-[500px] bg-[#3859A1] rounded-full filter blur-[120px] opacity-10 -translate-y-1/2 translate-x-1/2"></div>
        
        <div className="container mx-auto px-4 relative z-10">
          <div className="max-w-4xl mx-auto flex flex-col md:flex-row items-center md:items-start gap-8">
            
            {/* Avatar */}
            <div className="w-32 h-32 md:w-40 md:h-40 rounded-full border-4 border-[#F0F6FF]/20 overflow-hidden flex-shrink-0 bg-[#F0F6FF]/5 relative z-20 shadow-2xl">
              {seller.avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={seller.avatarUrl} alt={seller.name} className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-[#163780] to-[#163780] flex items-center justify-center text-5xl font-bold text-[#F0F6FF]">
                  {seller.name.charAt(0).toUpperCase()}
                </div>
              )}
            </div>
            
            {/* Info */}
            <div className="flex-1 text-center md:text-left">
              <div className="flex flex-col md:flex-row items-center md:items-end gap-3 mb-2">
                <h1 className="text-3xl md:text-4xl font-bold tracking-tight">{seller.name}</h1>
              </div>
              
              <p className="text-[#F0F6FF]/75 font-medium mb-4 flex items-center justify-center md:justify-start gap-2">
                @{seller.username}
              </p>
              
              <div className="flex flex-wrap items-center justify-center md:justify-start gap-y-2 gap-x-6 text-sm text-[#F0F6FF]/80 mb-6">
                {(seller.location || 'United States') && (
                  <div className="flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 text-[#3859A1]" />
                    <span>{seller.location || 'United States'}</span>
                  </div>
                )}
                <div className="flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-[#3859A1]" />
                  <span>Joined {seller.memberSince || new Date(seller.createdAt || Date.now()).getFullYear()}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Package className="w-4 h-4 text-[#3859A1]" />
                  <span>{products.length} Items Listed</span>
                </div>
              </div>

              {seller.bio && (
                <div className="bg-[#F0F6FF]/10 p-4 rounded-2xl backdrop-blur-md border border-[#F0F6FF]/15 text-[#F0F6FF]/90 text-sm md:text-base leading-relaxed max-w-2xl">
                  {seller.bio}
                </div>
              )}

              {seller.contactEmail && (
                <a
                  href={`mailto:${seller.contactEmail}?subject=${encodeURIComponent(`Question for ${seller.name} on CompareMag`)}`}
                  className="mt-4 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-[#163780] shadow-sm transition-colors hover:bg-[#F0F6FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#163780]"
                >
                  <Mail className="h-4 w-4" aria-hidden="true" />
                  Contact this seller
                </a>
              )}

              {/* Seller aggregate rating (from product reviews) */}
              {(seller.totalReviews ?? 0) > 0 && (
                <div className="mt-4 flex items-center gap-3">
                  <div className="flex items-center gap-1">
                    {[...Array(5)].map((_, i) => (
                          <Star
                        key={i}
                        className={`h-4 w-4 ${
                          i < Math.floor(seller.averageRating ?? 0)
                            ? 'text-[#3859A1] fill-[#3859A1]'
                            : 'text-white/30'
                        }`}
                      />
                    ))}
                  </div>
                  <span className="text-[#F0F6FF]/85 text-sm font-medium">
                    {(seller.averageRating ?? 0).toFixed(1)}
                  </span>
                  <span className="text-[#F0F6FF]/60 text-sm">
                    ({seller.totalReviews} review{seller.totalReviews !== 1 ? 's' : ''})
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="flex-1">
        <div className="container mx-auto px-4 py-12">
          <div className="flex flex-col lg:flex-row gap-8 items-start">
            
            {/* Sidebar Details / Policies */}
            <div className="w-full lg:w-1/3 xl:w-1/4 space-y-6 lg:sticky lg:top-24">
              <div className="bg-white p-6 rounded-3xl shadow-sm border border-[#163780]/10">
                <h2 className="text-lg font-bold text-[#262626] mb-4 flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-[#163780]" />
                  Store Policies
                </h2>
                
                <div className="space-y-4">
                  <div>
                    <h3 className="text-sm font-semibold text-[#262626] mb-1">Shipping</h3>
                    <p className="text-sm text-gray-600 leading-relaxed">Free standard shipping within the United States. Orders ship within 1 business day; orders placed before 2:00 PM EST on a business day can ship the same day. Delivery typically takes 5–9 business days, and tracking is emailed after dispatch.</p>
                  </div>
                  <div className="h-px bg-gray-100 w-full" />
                  <div>
                    <h3 className="text-sm font-semibold text-[#262626] mb-1">Returns</h3>
                    <p className="text-sm text-gray-600 leading-relaxed">Returns are accepted within 30 days of delivery for defective and non-defective items. A prepaid return label is included in your package, and there is no restocking fee. Refunds are issued within 5 business days after inspection.</p>
                  </div>
                  <div className="h-px bg-gray-100 w-full" />
                  <div>
                    <h3 className="text-sm font-semibold text-[#262626] mb-1">Sourcing &amp; Warranty</h3>
                    <p className="text-sm text-gray-600 leading-relaxed">Products are sourced through vetted suppliers and wholesale channels, and every listing states the item&apos;s condition. Defective or damaged items are covered by our <Link href="/warranty-replacement" className="underline hover:text-[#163780]">Warranty &amp; Replacement Policy</Link>.</p>
                  </div>
                </div>
              </div>
              
              <div className="bg-gradient-to-br from-[#163780] to-[#163780] p-6 rounded-3xl border border-[#163780]/10 flex flex-col items-center text-center text-[#F0F6FF] shadow-sm">
                <div className="w-12 h-12 bg-[#3859A1]/15 text-[#3859A1] rounded-full flex items-center justify-center mb-3">
                  <HelpCircle className="w-6 h-6" />
                </div>
                <h3 className="font-semibold text-[#F0F6FF] mb-2">Have a question?</h3>
                <p className="text-sm text-[#F0F6FF]/80 mb-4">You can reach out to our dedicated support team regarding any items sold by {seller.name}.</p>
                <Link href="/contact" className="w-full px-4 py-2.5 bg-[#3859A1] text-white font-medium rounded-xl hover:bg-[#3859A1]/90 transition-colors shadow-sm text-sm">
                  Contact Support
                </Link>
              </div>
            </div>

            {/* Main Content / Listings + Reviews */}
            <div className="w-full lg:w-2/3 xl:w-3/4 flex flex-col min-h-[50vh] gap-12">
              {/* Listings */}
              <div>
                <div className="flex items-center justify-between mb-6">
                  <h2 className="text-2xl font-bold text-[#262626]">
                    Listings <span className="text-gray-400 text-lg font-medium ml-2">({products.length})</span>
                  </h2>
                </div>
                
                {loading ? (
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-4 sm:gap-6 animate-pulse">
                    {[...Array(6)].map((_, i) => (
                      <div key={i} className="bg-white h-72 rounded-2xl border border-gray-100"></div>
                    ))}
                  </div>
                ) : products.length > 0 ? (
                  <>
                    <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-6">
                      {displayedProducts.map((product) => (
                        <ProductCard key={product.id} product={product} />
                      ))}
                    </div>
                    
                    {/* Pagination Controls */}
                    {totalPages > 1 && (
                      <div className="mt-10 flex items-center justify-center gap-2">
                        <button
                          onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                          disabled={currentPage === 1}
                          className="flex items-center justify-center w-10 h-10 rounded-full border border-[#163780]/15 bg-white text-gray-600 hover:bg-[#F0F6FF] hover:text-[#163780] disabled:opacity-50 disabled:hover:bg-white disabled:hover:text-gray-600 transition-colors"
                          aria-label="Previous page"
                        >
                          <ChevronLeft className="w-5 h-5" />
                        </button>
                        
                        <div className="flex items-center gap-1.5 mx-2">
                          {getPageNumbers(currentPage, totalPages).map((page, i) => (
                            <button
                              key={i}
                              onClick={() => typeof page === 'number' && setCurrentPage(page)}
                              disabled={page === '...'}
                              className={`w-8 h-8 rounded-full text-sm font-medium transition-colors flex items-center justify-center ${
                                page === '...'
                                  ? 'text-gray-400 cursor-default bg-transparent'
                                  : currentPage === page
                                  ? 'bg-[#163780] text-[#F0F6FF]'
                                  : 'text-gray-600 hover:bg-[#F0F6FF] hover:text-[#163780]'
                              }`}
                            >
                              {page}
                            </button>
                          ))}
                        </div>

                        <button
                          onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                          disabled={currentPage === totalPages}
                          className="flex items-center justify-center w-10 h-10 rounded-full border border-[#163780]/15 bg-white text-gray-600 hover:bg-[#F0F6FF] hover:text-[#163780] disabled:opacity-50 disabled:hover:bg-white disabled:hover:text-gray-600 transition-colors"
                          aria-label="Next page"
                        >
                          <ChevronRight className="w-5 h-5" />
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="flex-1 bg-white rounded-3xl border border-[#163780]/10 flex flex-col items-center justify-center p-12 text-center">
                    <Package className="w-16 h-16 text-gray-200 mb-4" />
                    <h3 className="text-xl font-semibold text-[#262626] mb-2">No active listings</h3>
                    <p className="text-gray-500 max-w-sm">{seller.name} currently doesn&apos;t have any items for sale. Check back later!</p>
                  </div>
                )}
              </div>

              {/* Seller Reviews Section */}
              <div>
                <h2 className="text-2xl font-bold text-[#262626] mb-6">
                  Customer Reviews
                  {(seller.totalReviews ?? 0) > 0 && (
                    <span className="text-gray-400 text-lg font-medium ml-2">
                      ({seller.totalReviews})
                    </span>
                  )}
                </h2>
                <SellerReviews
                  reviews={seller.reviews ?? []}
                  averageRating={seller.averageRating ?? 0}
                  totalReviews={seller.totalReviews ?? 0}
                  sellerName={seller.name}
                />
              </div>
            </div>
            
          </div>
        </div>
      </div>
    </div>
  );
}
