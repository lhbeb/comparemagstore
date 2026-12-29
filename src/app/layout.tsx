import type { Metadata } from "next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import "@fontsource-variable/dm-sans";
import "./globals.css";
import ClientHeader from "@/components/ClientHeader";
import Footer from "@/components/Footer";
import NewsletterSection from "@/components/NewsletterSection";
import ErrorBoundaryWrapper from "@/components/ErrorBoundary";
import CookieConsent from "@/components/CookieConsent";
import Script from "next/script";
import { Suspense } from "react";
import VisitNotifier from "@/components/VisitNotifier";
import FacebookPixel from "@/components/FacebookPixel";
import { AdminRouteCheck, PublicRouteOnly, AdminRouteOnly, CheckoutRouteOnly } from "@/components/AdminRouteCheck";
import GlobalErrorReporter from "@/components/GlobalErrorReporter";
import LiveChatWidget from "@/components/LiveChatWidget";
import GoogleTagTracker from "@/components/GoogleTagTracker";
import GoogleAdsAttributionTracker from "@/components/GoogleAdsAttributionTracker";
import FixedSocialRail from "@/components/FixedSocialRail";
import { isLocalTestMode } from "@/lib/localTest";

export const metadata: Metadata = {
  title: "CompareMag | Patio & Outdoor Furniture",
  description: "CompareMag is an outdoor furniture brand offering stylish, durable, weather-resistant sectional sofas, dining sets, lounge chairs, fire pit tables, umbrellas, and outdoor accessories.",
  keywords: "CompareMag, outdoor furniture, patio furniture, garden furniture, sectional sofas, dining sets, lounge chairs, fire pit tables, umbrellas, outdoor accessories",
  authors: [{ name: "CompareMag" }],
  creator: "CompareMag",
  publisher: "CompareMag",
  formatDetection: {
    email: false,
    address: false,
    telephone: false,
  },
  metadataBase: new URL("https://comparemag.com"),
  openGraph: {
    title: "CompareMag | Patio & Outdoor Furniture",
    description: "CompareMag is an outdoor furniture brand specializing in premium patio and garden furniture built for comfort, durability, and sustainability.",
    url: "https://comparemag.com",
    siteName: "CompareMag",
    images: [
      {
        url: "/comparemag-og.png",
        width: 1200,
        height: 630,
        alt: "CompareMag | Patio & Outdoor Furniture",
      },
    ],
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "CompareMag | Patio & Outdoor Furniture",
    description: "CompareMag is an outdoor furniture brand specializing in premium patio and garden furniture built for comfort, durability, and sustainability.",
    images: ["/comparemag-og.png"],
  },
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/favicon.png', type: 'image/png' },
      { url: '/icon.png', type: 'image/png' },
    ],
    apple: '/apple-touch-icon.png',
    shortcut: '/favicon.ico',
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
};

const localTestRun = isLocalTestMode();

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <head>
        <link rel="icon" href="/favicon.ico" sizes="any" />
        <link rel="icon" href="/favicon.png" type="image/png" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <link rel="preload" href="/comparemaglogo.svg" as="image" type="image/svg+xml" />
        {/* Stripe embedded checkout: open connections early so Stripe.js loads fast. */}
        <link rel="preconnect" href="https://js.stripe.com" />
        <link rel="preconnect" href="https://api.stripe.com" />
        {/* Facebook Domain Verification */}
        <meta name="facebook-domain-verification" content="k3ytyf6hqaa462mz10uzwnmugj0d0o" />
        <meta name="msvalidate.01" content="75494FC1101908256EEEA046C47C3264" />
        {/* Google Merchant Center Domain Claim Verification */}
        <meta name="google-site-verification" content="o8gC6haURQ1t7L9G8xfh_-5imCYNPmnhjnt2IrgEPco" />
        <meta name="google-site-verification" content="whWwvqC20XmxK8qOhFgMP6wWGrqw2QYp-W-OSxNmlW8" />
        {/* Ad and analytics tags are not loaded during local Stripe test runs (LOCAL_TEST_MODE). */}
        {!localTestRun && (<>
        {/* CompareMag Google Ads tag */}
        <script
          dangerouslySetInnerHTML={{
            __html: `window.dataLayer=window.dataLayer||[];window.gtag=window.gtag||function(){window.dataLayer.push(arguments)};window.gtag('js',new Date());window.gtag('config','AW-18547553155');`,
          }}
        />
        <Script async src="https://www.googletagmanager.com/gtag/js?id=AW-18547553155" strategy="afterInteractive" />
        {/* Contentsquare Session Recording */}
        <Script 
          async 
          src="https://t.contentsquare.net/uxa/6b28195ddd3fc.js"
          strategy="afterInteractive"
        />
        {/* Hotjar session analytics */}
        <Script id="hotjar-tracking" strategy="afterInteractive">
          {`(function(h,o,t,j,a,r){
  h.hj=h.hj||function(){(h.hj.q=h.hj.q||[]).push(arguments)};
  h._hjSettings={hjid:6857985,hjsv:6};
  a=o.getElementsByTagName('head')[0];
  r=o.createElement('script');r.async=1;
  r.src=t+h._hjSettings.hjid+j+h._hjSettings.hjsv;
  a.appendChild(r);
})(window,document,'https://static.hotjar.com/c/hotjar-','.js?sv=');`}
        </Script>
        {/* Meta Pixel base snippet + init.
            Loaded synchronously in <head> (NOT afterInteractive) so `window.fbq` exists
            before React hydrates. This removes the race that silently dropped PageView,
            AddToCart, ViewContent and InitiateCheckout events. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','869199797850063');fbq('track','PageView');`,
          }}
        />
        <noscript>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            height="1"
            width="1"
            style={{ display: "none" }}
            src="https://www.facebook.com/tr?id=869199797850063&ev=PageView&noscript=1"
            alt=""
          />
        </noscript>
        </>)}
      </head>
      <body suppressHydrationWarning className="font-sans antialiased text-[#262626]">
        <GlobalErrorReporter />
        <Suspense fallback={null}>
          <FacebookPixel />
        </Suspense>
        <PublicRouteOnly>
          <VisitNotifier />
        </PublicRouteOnly>
        {/* Organization Schema */}
        <AdminRouteCheck>
          <Script
            id="organization-schema"
            type="application/ld+json"
            dangerouslySetInnerHTML={{
              __html: JSON.stringify({
                "@context": "https://schema.org",
                "@type": "Organization",
                "name": "CompareMag",
                "url": "https://comparemag.com",
                "logo": "https://comparemag.com/comparemaglogo.svg",
                "description": "CompareMag is an outdoor furniture brand specializing in premium patio and garden furniture, including sectional sofas, dining sets, lounge chairs, fire pit tables, umbrellas, and outdoor accessories.",
                "sameAs": [
                  "https://bsky.app/profile/comparemag.bsky.social",
                  "https://comparemag.substack.com/",
                  "https://www.pinterest.com/CompareMag/",
                  "https://mastodon.social/@CompareMag",
                  "https://www.tumblr.com/comparemag",
                  "https://x.com/CompareMag"
                ],
                "contactPoint": {
                  "@type": "ContactPoint",
                  "contactType": "customer service",
                  "email": "contact@comparemag.com",
                  "telephone": "+17863025205",
                  "areaServed": ["US"]
                },
                "address": {
                  "@type": "PostalAddress",
                  "streetAddress": "680 N Golden Key St",
                  "addressLocality": "Gilbert",
                  "addressRegion": "AZ",
                  "postalCode": "85233",
                  "addressCountry": "US"
                }
              })
            }}
          />
        </AdminRouteCheck>

        {/* WebSite Schema */}
        <AdminRouteCheck>
          <Script
            id="website-schema"
            type="application/ld+json"
            dangerouslySetInnerHTML={{
              __html: JSON.stringify({
                "@context": "https://schema.org",
                "@type": "WebSite",
                "name": "CompareMag",
                "url": "https://comparemag.com",
                "description": "CompareMag is an outdoor furniture brand specializing in premium patio and garden furniture, including sectional sofas, dining sets, lounge chairs, fire pit tables, umbrellas, and outdoor accessories.",
                "potentialAction": {
                  "@type": "SearchAction",
                  "target": {
                    "@type": "EntryPoint",
                    "urlTemplate": "https://comparemag.com/api/products/search?q={search_term_string}"
                  },
                  "query-input": "required name=search_term_string"
                }
              })
            }}
          />
        </AdminRouteCheck>

        <ErrorBoundaryWrapper>
          {/* Public website with header, footer, etc. */}
          <PublicRouteOnly>
            <div className="min-h-screen flex flex-col">
              <Suspense fallback={null}>
                <ClientHeader />
              </Suspense>
              <main className="flex-grow">
                {children}
              </main>
              <Suspense fallback={null}>
              </Suspense>
              <NewsletterSection />
              <div className="h-4 bg-white md:h-6" aria-hidden="true" />
              <Footer />
            </div>
            <CookieConsent />
          </PublicRouteOnly>

          {/* Checkout page - navbar only, no distractions */}
          <CheckoutRouteOnly>
            <div className="min-h-screen flex flex-col">
              <Suspense fallback={null}>
                <ClientHeader />
              </Suspense>
              <main className="flex-grow">
                {children}
              </main>
            </div>
          </CheckoutRouteOnly>

          {/* Admin dashboard - clean, no public UI */}
          <AdminRouteOnly>
            {children}
          </AdminRouteOnly>
        </ErrorBoundaryWrapper>

        {/* The external analytics tracker currently returns HTTP 500 from
            analyticsapp-five.vercel.app/api/track. Keep it opt-in until that
            service is healthy; this prevents noisy client errors in production. */}
        {process.env.NEXT_PUBLIC_ANALYTICS_TRACKER_ENABLED === "true" && (
          <AdminRouteCheck>
            <Script
              src="https://analyticsapp-five.vercel.app/tracker.js"
              strategy="afterInteractive"
              async
            />
          </AdminRouteCheck>
        )}
        <FixedSocialRail />
        <LiveChatWidget />
        <Suspense fallback={null}>
          <GoogleAdsAttributionTracker />
        </Suspense>
        <GoogleTagTracker />
        <SpeedInsights />
      </body>
    </html>
  );
}
