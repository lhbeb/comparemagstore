import type { Metadata } from 'next';
import Link from 'next/link';
import { Clock, Mail, MapPin, PackageCheck, Phone, ShieldCheck, Truck } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Shipping Policy | CompareMag',
  description:
    'CompareMag offers free standard shipping on US orders. Processing takes 0–1 business day, with estimated transit of 5–9 business days.',
};

const timeline = [
  ['Order processing', '0–1 business day'],
  ['US transit estimate', '5–9 business days after processing'],
  ['Overall delivery estimate', 'Approximately 5–10 business days from order'],
];

const policySections = [
  {
    title: 'Free Shipping (United States)',
    items: [
      'Free standard shipping on all orders across the United States',
      'No minimum purchase requirement',
      'The delivery carrier may vary by item',
    ],
  },
  {
    title: 'Order Tracking',
    items: [
      'Automatic shipping confirmation email upon dispatch',
      'Tracking details are emailed after dispatch when available',
      'Tracking availability and update frequency depend on the carrier',
    ],
  },
  {
    title: 'Delivery Coverage',
    items: [
      'We ship across all 50 US States nationwide',
      'Delivery estimates are not guaranteed and may vary by destination',
      'Weekends are not counted as business days',
    ],
  },
];

export default function ShippingPolicyPage() {
  const schemaMarkup = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': 'https://comparemag.com/shipping-policy',
        'url': 'https://comparemag.com/shipping-policy',
        'name': 'Shipping Policy | CompareMag',
        'description':
          'Free standard shipping on US orders. Processing takes 0–1 business day, with estimated transit of 5–9 business days.',
      },
      {
        '@type': 'OfferShippingDetails',
        '@id': 'https://comparemag.com/shipping-policy#shipping-us',
        'shippingDestination': {
          '@type': 'DefinedRegion',
          'addressCountry': 'US',
        },
        'shippingRate': {
          '@type': 'MonetaryAmount',
          'value': 0,
          'currency': 'USD',
        },
        'deliveryTime': {
          '@type': 'ShippingDeliveryTime',
          'handlingTime': {
            '@type': 'QuantitativeValue',
            'minValue': 0,
            'maxValue': 1,
            'unitCode': 'DAY',
          },
          'transitTime': {
            '@type': 'QuantitativeValue',
            'minValue': 5,
            'maxValue': 9,
            'unitCode': 'DAY',
          },
        },
      },
    ],
  };

  return (
    <main className="min-h-screen bg-[#F5F7FB] py-12 sm:py-16">
      {/* Schema.org OfferShippingDetails Structured Data */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(schemaMarkup) }}
      />

      <div className="container mx-auto max-w-5xl px-4">
        <section className="mb-10 rounded-2xl bg-[#163780] px-6 py-8 text-[#F0F6FF] sm:px-8 sm:py-10 shadow-lg">
          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-[#F0F6FF]/10 bg-[#163780]/25 px-3.5 py-1.5 text-sm font-semibold text-[#EF541B]">
            <Truck className="h-4 w-4" />
            Free Standard Shipping in the United States
          </div>
          <h1 className="max-w-3xl text-3xl font-bold leading-tight sm:text-5xl">
            Shipping Policy
          </h1>
          <p className="mt-5 max-w-3xl text-base leading-7 text-[#F0F6FF]/80 sm:text-lg">
            US orders include free standard shipping. Orders are processed within 0–1 business day, then typically spend 5–9 business days in transit.
          </p>
        </section>

        <section className="mb-8 grid gap-4 md:grid-cols-3">
          <div className="rounded-xl border border-[#163780]/10 bg-white p-5 shadow-sm">
            <Clock className="mb-4 h-6 w-6 text-[#163780]" />
            <h2 className="text-lg font-bold text-[#262626]">Order processing</h2>
            <p className="mt-2 text-sm leading-6 text-gray-600">
              Please allow 0–1 business day for order processing. Orders placed before 2:00 PM EST on a business day can ship the same day; orders placed after the cutoff, or on a weekend or holiday, ship the next business day.
            </p>
          </div>
          <div className="rounded-xl border border-[#163780]/10 bg-white p-5 shadow-sm">
            <PackageCheck className="mb-4 h-6 w-6 text-[#163780]" />
            <h2 className="text-lg font-bold text-[#262626]">Free Standard Shipping</h2>
            <p className="mt-2 text-sm leading-6 text-gray-600">
              Free shipping on all orders across the United States with no minimum spend required.
            </p>
          </div>
          <div className="rounded-xl border border-[#163780]/10 bg-white p-5 shadow-sm">
            <ShieldCheck className="mb-4 h-6 w-6 text-[#163780]" />
            <h2 className="text-lg font-bold text-[#262626]">Tracking details</h2>
            <p className="mt-2 text-sm leading-6 text-gray-600">
              Tracking details are emailed after dispatch when available. Carrier and update frequency may vary by item.
            </p>
          </div>
        </section>

        <section className="mb-8 rounded-2xl border border-[#163780]/10 bg-white p-6 shadow-sm sm:p-8">
          <div className="flex flex-col gap-3 border-b border-gray-100 pb-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-2xl font-bold text-[#262626]">Delivery Timelines</h2>
              <p className="mt-2 text-sm text-gray-600">Processing and transit estimates are shown separately; actual delivery can vary by destination and carrier.</p>
            </div>
            <Link href="/return-policy" className="inline-flex w-fit rounded-full bg-[#EF541B] px-3.5 py-1.5 text-sm font-semibold text-white">
              30-day returns policy
            </Link>
          </div>

          <div className="mt-6 divide-y divide-gray-100">
            {timeline.map(([label, value]) => (
              <div key={label} className="flex flex-col gap-1 py-4 sm:flex-row sm:items-center sm:justify-between">
                <span className="font-semibold text-[#262626]">{label}</span>
                <span className="text-sm font-medium text-gray-700 sm:text-right">{value}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="grid gap-5 md:grid-cols-2">
          {policySections.map((section) => (
            <div key={section.title} className="rounded-xl border border-gray-100 bg-white p-6 shadow-sm">
              <h2 className="text-xl font-bold text-[#262626]">{section.title}</h2>
              <ul className="mt-4 space-y-3 text-sm leading-6 text-gray-600">
                {section.items.map((item) => (
                  <li key={item} className="flex gap-3">
                    <span className="mt-2 h-1.5 w-1.5 flex-shrink-0 rounded-full bg-[#163780]" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>

        <section className="mt-8 rounded-2xl border border-[#163780]/10 bg-white p-6 shadow-sm sm:p-8">
          <h2 className="text-2xl font-bold text-[#262626]">Need Help With Shipping?</h2>
          <p className="mt-3 max-w-3xl text-sm leading-6 text-gray-600">
            If you have questions about your delivery or need assistance tracking a package, reach out to our support team:
          </p>

          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex items-center gap-3 rounded-xl bg-[#F5F7FB] p-4">
              <MapPin className="h-5 w-5 text-[#163780]" />
              <span className="text-sm font-medium text-[#262626]">United States Nationwide</span>
            </div>
            <div className="flex items-center gap-3 rounded-xl bg-[#F5F7FB] p-4">
              <Mail className="h-5 w-5 text-[#163780]" />
              <span className="text-sm font-medium text-[#262626]">contact@comparemag.com</span>
            </div>
            <div className="flex items-center gap-3 rounded-xl bg-[#F5F7FB] p-4">
              <Phone className="h-5 w-5 text-[#163780]" />
              <a href="tel:+17863025205" className="text-sm font-medium text-[#262626] hover:underline">
                +1 (786) 302-5205
              </a>
            </div>
            <div className="flex items-center gap-3 rounded-xl bg-[#F5F7FB] p-4">
              <Clock className="h-5 w-5 text-[#163780]" />
              <span className="text-sm font-medium text-[#262626]">Mon-Fri, 9 AM-5 PM EST</span>
            </div>
          </div>

          <Link
            href="/contact"
            className="mt-6 inline-flex items-center justify-center rounded-xl bg-[#163780] px-5 py-3 text-sm font-semibold text-[#F0F6FF] transition hover:bg-[#0D1321]"
          >
            Contact Support
          </Link>
        </section>
      </div>
    </main>
  );
}
