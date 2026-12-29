import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep development and production artifacts separate so `next build` cannot
  // corrupt a running dev server's manifests.
  distDir: process.env.NODE_ENV === 'development' ? '.next-dev' : '.next',
  images: {
    unoptimized: true,
    deviceSizes: [640, 750, 828, 1080, 1200, 1920],
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**.supabase.co',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'i.ibb.co',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'xavlyin.com',
        port: '',
        pathname: '/**',
      },
    ],
  },
  // Retired category URLs: permanent (308) redirects to live catalog.
  async redirects() {
    return [
      { source: '/espresso-machines', destination: '/search', permanent: true },
      { source: '/coffee-makers', destination: '/search', permanent: true },
      { source: '/electronics', destination: '/search', permanent: true },
      { source: '/entertainment', destination: '/search', permanent: true },
      { source: '/fashion', destination: '/search', permanent: true },
      { source: '/hobbies-collectibles', destination: '/search', permanent: true },
      { source: '/precision-grinders', destination: '/search', permanent: true },
      { source: '/barista-accessories', destination: '/search', permanent: true },
    ];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'Referrer-Policy',
            value: 'no-referrer',
          },
          {
            key: 'Content-Security-Policy',
            value: [
              "default-src 'self'",
              "base-uri 'self'",
              "object-src 'none'",
              // CompareMag is intentionally embeddable by external storefronts and
              // partner pages. X-Frame-Options is omitted above because it cannot
              // express this policy and SAMEORIGIN would block those embeds.
              "frame-ancestors *",
              "form-action 'self' https://checkout.stripe.com https://*.stripe.com https://hook.us2.make.com",
              `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''} https://js.stripe.com https://*.stripe.com https://www.googletagmanager.com https://*.googletagmanager.com https://*.google.com https://*.googleadservices.com https://*.doubleclick.net https://*.googlesyndication.com https://t.contentsquare.net https://static.hotjar.com https://script.hotjar.com https://vars.hotjar.com https://connect.facebook.net https://analyticsapp-five.vercel.app https://chatapppay-xi.vercel.app https://maps.googleapis.com https://www.17track.net`,
              "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
              "font-src 'self' data: https://fonts.gstatic.com",
              "img-src 'self' data: blob: https:",
              "media-src 'self' blob: https://cdn.shopify.com https://*.supabase.co",
              "connect-src 'self' https://fonts.googleapis.com https://api.stripe.com https://*.stripe.com https://*.supabase.co https://www.google-analytics.com https://*.google-analytics.com https://www.googletagmanager.com https://*.googletagmanager.com https://*.google.com https://*.googleadservices.com https://*.doubleclick.net https://*.googlesyndication.com https://t.contentsquare.net https://analyticsapp-five.vercel.app https://chatapppay-xi.vercel.app https://www.facebook.com https://connect.facebook.net https://maps.googleapis.com https://*.hotjar.com https://*.hotjar.io wss://*.hotjar.com",
              "frame-src 'self' https://*.stripe.com https://*.link.com https://chatapppay-xi.vercel.app https://*.googletagmanager.com https://*.google.com https://*.googleadservices.com https://*.doubleclick.net https://*.hotjar.com",
              "child-src 'self' https://*.stripe.com https://*.hotjar.com",
            ].join('; '),
          },
        ],
      },
    ];
  },
  compress: true,
  poweredByHeader: false,
  experimental: {
    serverActions: {
      bodySizeLimit: '4mb',
    },
  },
};

export default nextConfig;
