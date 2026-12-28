"use client";

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import { ShoppingCart, Menu, X, Search, ChevronLeft, ChevronRight, Info, MessageSquare } from 'lucide-react';
import { getCartCount, getCartItem } from '@/utils/cart';
import type { Product } from '@/types/product';
import ClientOnly from './ClientOnly';
import SearchBar from './SearchBar';
import CartDrawer from './CartDrawer';

import { CATALOG_NAVIGATION } from '@/config/categories';

const catalogNavigation = CATALOG_NAVIGATION;

const desktopNavLinkClass =
  'relative py-1 text-sm font-medium text-white/95 transition-colors duration-200 hover:text-[#EF541B] focus-visible:text-[#EF541B] focus-visible:outline-none after:absolute after:inset-x-0 after:-bottom-0.5 after:h-0.5 after:origin-center after:scale-x-0 after:rounded-full after:bg-[#EF541B] after:transition-transform after:duration-200 hover:after:scale-x-100 focus-visible:after:scale-x-100';

const mobileMenuLinkClass =
  'text-center font-medium text-white transition-colors duration-200 hover:text-[#EF541B] focus-visible:text-[#EF541B] focus-visible:outline-none';

const Header = () => {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [cartCount, setCartCount] = useState(0);
  const [isSticky, setIsSticky] = useState(false);
  const [currentAnnouncement, setCurrentAnnouncement] = useState(0);
  const router = useRouter();
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const headerRef = useRef<HTMLElement>(null);
  const announcementIntervalRef = useRef<NodeJS.Timeout | null>(null);

  // Check if we're on the checkout page
  const isCheckoutPage = pathname === '/checkout';

  const announcements = [
    <span key="nav-1">🚚 <span className="font-bold">Free Shipping</span> Across the United States 🇺🇸</span>,
    <span key="nav-2">📦 <span className="font-bold">Free Returns</span> for <span className="font-bold">30 Days</span></span>,
    "livechat-contact" // Marker for Live Chat announcement
  ];

  // Announcement bar animation - PRESERVED EXACTLY
  useEffect(() => {
    const startAnnouncementRotation = () => {
      announcementIntervalRef.current = setInterval(() => {
        setCurrentAnnouncement(prev => (prev + 1) % announcements.length);
      }, 2000);
    };

    startAnnouncementRotation();

    return () => {
      if (announcementIntervalRef.current) {
        clearInterval(announcementIntervalRef.current);
      }
    };
  }, [announcements.length]);

  // PRESERVED EXACTLY
  const handleAnnouncementNavigation = (direction: 'prev' | 'next') => {
    if (announcementIntervalRef.current) {
      clearInterval(announcementIntervalRef.current);
    }

    setCurrentAnnouncement(prev => {
      if (direction === 'prev') {
        return prev === 0 ? announcements.length - 1 : prev - 1;
      } else {
        return (prev + 1) % announcements.length;
      }
    });

    // Restart auto-rotation after manual navigation
    setTimeout(() => {
      announcementIntervalRef.current = setInterval(() => {
        setCurrentAnnouncement(prev => (prev + 1) % announcements.length);
      }, 2000);
    }, 100);
  };

  // PRESERVED EXACTLY
  useEffect(() => {
    const updateCartCount = () => {
      if (typeof window !== 'undefined') {
        setCartCount(getCartCount());
      }
    };
    updateCartCount();
    window.addEventListener('cartUpdated', updateCartCount);
    return () => {
      window.removeEventListener('cartUpdated', updateCartCount);
    };
  }, []);

  useEffect(() => {
    const handleOpenCart = () => {
      if (getCartItem()?.product.checkoutFlow === 'stripe-hosted') {
        router.push('/checkout');
        return;
      }
      setIsCartOpen(true);
    };
    window.addEventListener('openCart', handleOpenCart);
    // Returning from checkout.stripe.com ("Back" link): reopen the cart drawer.
    const params = new URLSearchParams(window.location.search);
    if (params.get('cart') === 'open') {
      params.delete('cart');
      const query = params.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
      handleOpenCart();
    }
    return () => window.removeEventListener('openCart', handleOpenCart);
  }, [router]);

  // PRESERVED EXACTLY
  useEffect(() => {
    const handleScroll = () => {
      // Don't make header sticky on checkout page
      if (pathname === '/checkout') {
        setIsSticky(false);
        return;
      }

      if (typeof window !== 'undefined') {
        const scrollTop = window.pageYOffset || document.documentElement.scrollTop;
        const promotionalBarHeight = 40;

        if (scrollTop > promotionalBarHeight) {
          setIsSticky(true);
        } else {
          setIsSticky(false);
        }
      }
    };

    window.addEventListener('scroll', handleScroll);
    return () => {
      window.removeEventListener('scroll', handleScroll);
    };
  }, [pathname]);

  // PRESERVED EXACTLY
  const handleCartClick = () => {
    if (cartCount > 0) {
      const item = getCartItem();
      if (item?.product?.checkoutFlow === 'shopify') {
        setIsCartOpen(true);
      } else {
        router.push('/checkout');
      }
    }
  };

  // PRESERVED EXACTLY
  const handleMobileMenuClose = () => {
    setIsMenuOpen(false);
  };

  return (
    <>
      {/* Announcement bar - CompareMag deep navy background with white text */}
      {!isCheckoutPage && <div suppressHydrationWarning={true} className="bg-[#0D1321] text-[#ffffff] py-2 relative overflow-hidden h-[40px] flex items-center">
        <div suppressHydrationWarning={true} className="container mx-auto px-4 flex items-center justify-center relative w-full h-full">
          {/* Announcement Text - PRESERVED */}
          <div suppressHydrationWarning={true} className="text-center font-medium px-4 sm:px-16 transition-all duration-500 ease-in-out h-full flex items-center justify-center min-h-[24px]">
            {announcements[currentAnnouncement] === "livechat-contact" ? (
              <div key={currentAnnouncement} className="flex items-center justify-center animate-fade-in text-xs sm:text-sm md:text-base h-full w-full">
                <Link
                  href="/livechat"
                  className="flex items-center gap-1.5 sm:gap-2 hover:opacity-80 transition-opacity flex-wrap justify-center"
                  aria-label="Inquiries? Live Chat Mon–Fri, 9 AM–5 PM EST"
                >
                  <MessageSquare className="w-4 h-4 sm:w-4.5 sm:h-4.5 flex-shrink-0 text-[#EF541B]" />
                  <span className="whitespace-nowrap">Inquiries? <span className="font-bold">Live Chat Mon–Fri, 9 AM–5 PM EST</span></span>
                  <span className="underline whitespace-nowrap font-bold text-[#EF541B] ml-1">Chat With Us</span>
                </Link>
              </div>
            ) : (
              <span key={currentAnnouncement} className="inline-block animate-fade-in whitespace-nowrap text-sm sm:text-base h-full flex items-center">
                {announcements[currentAnnouncement]}
              </span>
            )}
          </div>

          {/* Desktop Arrows */}
          <button
            onClick={() => handleAnnouncementNavigation('prev')}
            className="hidden sm:block absolute left-1/2 transform -translate-x-56 p-1 hover:bg-white/10 rounded-full transition-colors duration-200 z-10 text-[#ffffff]"
            aria-label="Previous announcement"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <button
            onClick={() => handleAnnouncementNavigation('next')}
            className="hidden sm:block absolute left-1/2 transform translate-x-52 p-1 hover:bg-white/10 rounded-full transition-colors duration-200 z-10 text-[#ffffff]"
            aria-label="Next announcement"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>}

      {/* Main Header - Two-tier layout */}
      <header
        ref={headerRef}
        suppressHydrationWarning={true}
        className={`transition-all duration-300 ${isSticky
          ? 'fixed top-0 left-0 right-0 z-50'
          : 'relative'
          }`}
      >
        {/* Top Row: Logo, Search, Actions */}
        <div suppressHydrationWarning={true} className="bg-[#163780] text-white border-b border-[#3859A1]/40">
          <div suppressHydrationWarning={true} className="container mx-auto px-4 py-3">
            <div suppressHydrationWarning={true} className="flex items-center justify-between gap-4">
            {/* Logo */}
            <Link href="/" className="flex items-center flex-shrink-0" aria-label="CompareMag Home">
              <Image
                src="/comparemag-logo.avif"
                alt="CompareMag Logo"
                width={180}
                height={44}
                priority
                unoptimized
                className="h-9 sm:h-10 w-auto object-contain"
              />
            </Link>

            {/* Desktop Search Bar */}
            {!isCheckoutPage && <div suppressHydrationWarning={true} className="hidden lg:flex flex-1 max-w-xl mx-8">
              <div
                suppressHydrationWarning={true}
                onClick={() => setIsSearchOpen(true)}
                className="w-full flex items-center bg-[#3859A1] border border-white/15 rounded-full px-5 py-2.5 cursor-pointer transition-colors hover:bg-[#3859A1]/90 hover:border-white/30"
              >
                <input
                  type="text"
                  placeholder="Search for items..."
                  className="flex-1 bg-transparent outline-none text-sm text-white placeholder-white/75 cursor-pointer"
                  readOnly
                />
                <Search className="h-5 w-5 text-white/85" />
              </div>
            </div>}

            {/* Right side actions */}
            <div suppressHydrationWarning={true} className="flex items-center gap-3">
              {/* Mobile Search Icon - Only visible when scrolling (isSticky) */}
              {isSticky && !isCheckoutPage && (
                <button
                  onClick={() => setIsSearchOpen(true)}
                  className="lg:hidden text-white hover:text-[#EF541B] transition-colors duration-300"
                  aria-label="Search products"
                >
                  <Search className="h-5 w-5" />
                </button>
              )}

              {/* Help Center Icon - Desktop */}
              {!isCheckoutPage && <Link
                href="/contact"
                className="hidden sm:flex text-white hover:text-[#EF541B] transition-colors duration-300"
                aria-label="Help Center"
              >
                <Info className="h-5 w-5" />
              </Link>}

              {/* Cart - PRESERVED with color update */}
              <button
                onClick={handleCartClick}
                className="relative text-white hover:text-[#EF541B] transition-colors duration-300"
                aria-label={`Shopping cart ${cartCount > 0 ? `with ${cartCount} items` : '(empty)'}`}
              >
                <ShoppingCart className="h-5 w-5" />
                <ClientOnly>
                  <span className={`absolute -top-2 -right-2 bg-[#EF541B] text-white text-xs rounded-full h-5 min-w-[1.25rem] px-1 flex items-center justify-center font-semibold transition-opacity duration-300 ${cartCount > 0 ? 'opacity-100' : 'opacity-0'}`}>
                    {cartCount}
                  </span>
                </ClientOnly>
              </button>

              {/* Mobile menu button */}
              {!isCheckoutPage && <button
                onClick={() => setIsMenuOpen(!isMenuOpen)}
                className="lg:hidden text-white hover:text-[#EF541B] transition-colors duration-300"
                aria-label="Toggle mobile menu"
              >
                {isMenuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
              </button>}
            </div>
          </div>
        </div>
        </div>

        {/* Mobile Search Bar - Below header on mobile (hidden when scrolling or on checkout page) */}
        {!isSticky && !isCheckoutPage && (
          <div suppressHydrationWarning={true} className="lg:hidden bg-[#163780] border-b border-[#3859A1]/40">
            <div suppressHydrationWarning={true} className="container mx-auto px-4 py-3">
              <div
                suppressHydrationWarning={true}
                onClick={() => setIsSearchOpen(true)}
                className="w-full flex items-center bg-[#3859A1] border border-white/15 rounded-full px-4 py-2.5 cursor-pointer transition-colors hover:bg-[#3859A1]/90"
              >
                <input
                  type="text"
                  placeholder="Search for items..."
                  className="flex-1 bg-transparent outline-none text-sm text-white placeholder-white/75 cursor-pointer"
                  readOnly
                />
                <Search className="h-5 w-5 text-white/85" />
              </div>
            </div>
          </div>
        )}

        {/* Navigation Bar */}
        {!isCheckoutPage && <div suppressHydrationWarning={true} className="hidden lg:block bg-[#163780] border-b border-[#3859A1]/40">
          <div suppressHydrationWarning={true} className="container mx-auto px-4 py-2.5 flex justify-center">
            <nav className="inline-flex items-center gap-6 rounded-full border border-[#3859A1] bg-[#0D1321]/25 px-6 py-2 font-heading">
              {catalogNavigation.map((item) => (
                <Link
                  key={item.label}
                  href={item.href}
                  className={desktopNavLinkClass}
                >
                  {item.label}
                </Link>
              ))}
              <Link href="/track" className={desktopNavLinkClass}>
                Track Order
              </Link>
              <Link href="/frequently-asked-questions" className={desktopNavLinkClass}>
                FAQs
              </Link>
              <Link href="/contact" className={desktopNavLinkClass}>
                Contact us
              </Link>
            </nav>
          </div>
        </div>}

        {/* Mobile menu - Only Track Order, Contact Us, and Sell Now */}
        {!isCheckoutPage && isMenuOpen && (
          <div className="lg:hidden bg-[#0D1321] border-t border-[#3859A1]/40">
            <div className="container mx-auto px-4 py-4">
              <nav className="flex flex-col font-heading">
                <Link href="/track" className={`${mobileMenuLinkClass} pb-4 border-b border-[#3859A1]/30`} onClick={handleMobileMenuClose}>
                  Track Order
                </Link>
                <Link href="/frequently-asked-questions" className={`${mobileMenuLinkClass} py-4 border-b border-[#3859A1]/30`} onClick={handleMobileMenuClose}>
                  FAQs
                </Link>
                <Link href="/contact" className={`${mobileMenuLinkClass} py-4 border-b border-[#3859A1]/30`} onClick={handleMobileMenuClose}>
                  Contact Us
                </Link>
              </nav>
            </div>
          </div>
        )}

        {/* SearchBar overlay - PRESERVED */}
        {!isCheckoutPage && <SearchBar open={isSearchOpen} onClose={() => setIsSearchOpen(false)} />}
      </header>

      <CartDrawer isOpen={isCartOpen} onClose={() => setIsCartOpen(false)} />

      {/* Mobile Swipeable Menu - Outside header, stays at top of page (hidden on checkout page) */}
      {!isCheckoutPage && (
        <div suppressHydrationWarning={true} className="lg:hidden bg-[#163780] border-b border-[#3859A1]/40">
          <div suppressHydrationWarning={true} className="overflow-x-auto scrollbar-hide" style={{ WebkitOverflowScrolling: 'touch' }}>
            <nav className="flex min-w-max items-center gap-3 px-4 py-3">
              {catalogNavigation.map((item) => (
                <Link
                  key={item.label}
                  href={item.href}
                  className="flex-shrink-0 whitespace-nowrap rounded-full border border-[#3859A1] bg-[#0D1321]/20 px-4 py-2 text-sm font-medium text-white transition-colors duration-300 hover:border-[#EF541B] hover:bg-[#EF541B]"
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          </div>
        </div>
      )}
    </>
  );
};

export default Header;
