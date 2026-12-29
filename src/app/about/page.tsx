import React from 'react';
import type { Metadata } from 'next';
import AboutNotifier from '@/components/AboutNotifier';
import {
  Users,
  Shield,
  Heart,
  Zap,
  CheckCircle2,
  Award,
  Target,
  Sparkles,
  Package,
  Eye,
  Headphones,
  MapPin,
  Phone,
  Mail,
  Clock,
  Leaf,
} from 'lucide-react';

export const metadata: Metadata = {
  title: 'About CompareMag | Patio & Outdoor Furniture',
  description:
    'CompareMag is an outdoor furniture brand specializing in premium patio and garden furniture, including sectional sofas, dining sets, lounge chairs, fire pit tables, umbrellas, and outdoor accessories.',
};

export default function AboutPage() {
  const schemaMarkup = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'AboutPage',
        '@id': 'https://comparemag.com/about#webpage',
        'url': 'https://comparemag.com/about',
        'name': 'About CompareMag',
        'description':
          'CompareMag is an outdoor furniture brand specializing in premium patio and garden furniture, including sectional sofas, dining sets, lounge chairs, fire pit tables, umbrellas, and outdoor accessories.',
        'mainEntity': {
          '@id': 'https://comparemag.com/#organization',
        },
      },
      {
        '@type': 'Organization',
        '@id': 'https://comparemag.com/#organization',
        'name': 'CompareMag',
        'url': 'https://comparemag.com',
        'description':
          'CompareMag is an outdoor furniture brand specializing in stylish, durable, and weather-resistant patio and garden furniture that combines comfort, sustainability, and competitive pricing.',
        'email': 'contact@comparemag.com',
        'telephone': ['+18438158008'],
        'address': {
          '@type': 'PostalAddress',
          'streetAddress': '503 Island West Park',
          'addressLocality': 'Bluffton',
          'addressRegion': 'SC',
          'postalCode': '29910',
          'addressCountry': 'US',
        },
        'contactPoint': [
          {
            '@type': 'ContactPoint',
            'telephone': '+18438158008',
            'contactType': 'customer service',
            'areaServed': ['US'],
            'availableLanguage': ['en'],
          },
        ],
      },
    ],
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F5F2EC]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(schemaMarkup) }}
      />
      <AboutNotifier />

      {/* Hero Section */}
      <div className="bg-gradient-to-r from-[#1F3A2E] to-[#16221C] text-[#F5F2EC] py-16">
        <div className="container mx-auto px-4 max-w-4xl text-center">
          <h1 className="text-5xl font-bold mb-6">About CompareMag</h1>
          <p className="text-xl text-[#F5F2EC]/85 leading-relaxed max-w-3xl mx-auto">
            CompareMag is an outdoor furniture brand specializing in premium patio and garden furniture—combining comfort, sustainability, and competitive pricing to enhance outdoor living spaces.
          </p>
        </div>
      </div>

      <div className="container mx-auto px-4 max-w-4xl py-12">

        {/* Who We Are */}
        <section className="mb-12 border-y border-[#1F3A2E]/15 py-9">
          <div className="grid gap-8 md:grid-cols-[220px_minmax(0,1fr)] md:items-start">
            <div>
              <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-[#1F3A2E] text-white">
                <Leaf className="h-6 w-6" />
              </div>
              <h2 className="mt-4 text-2xl font-bold text-[#262626]">Who We Are</h2>
            </div>
            <div className="space-y-4 text-base leading-7 text-gray-700">
              <p>
                We specialize in stylish, durable, and weather-resistant patio and garden furniture: sectional sofas, dining sets, lounge chairs, fire pit tables, umbrellas, and outdoor accessories. Every collection is curated to stand up to everyday outdoor life while delivering comfort and lasting design.
              </p>
              <p>
                CompareMag focuses on balancing quality materials, thoughtful sustainability, and competitive pricing. For questions about a piece, an order, or our policies, contact our team using the details and published support hours below.
              </p>
            </div>
          </div>
        </section>

        {/* Our Products */}
        <div className="bg-white rounded-2xl shadow-lg border border-[#1F3A2E]/10 p-8 mb-12">
          <div className="flex items-center gap-4 mb-6">
            <div className="p-3 bg-[#1F3A2E]/10 rounded-xl">
              <Package className="h-8 w-8 text-[#1F3A2E]" />
            </div>
            <h2 className="text-3xl font-bold text-[#262626]">What We Offer</h2>
          </div>
          <p className="text-gray-700 mb-8 text-lg">
            Explore outdoor furniture and accessories designed for patios, decks, gardens, and backyards of every size. Availability and exact specifications are shown on each listing.
          </p>
          <div className="grid md:grid-cols-2 gap-4">
            {[
              { title: 'Sectional Sofas', desc: 'Modular and deep-seating outdoor sectionals crafted for comfort and weather resistance.' },
              { title: 'Dining Sets', desc: 'Durable patio dining tables and chairs built for everyday meals and outdoor entertaining.' },
              { title: 'Lounge Chairs', desc: 'Relax in ergonomic chaise lounges, Adirondack chairs, and stylish patio seating.' },
              { title: 'Fire Pit Tables', desc: 'Warm, durable outdoor centerpieces that extend backyard gatherings into cool evenings.' },
              { title: 'Umbrellas & Shade', desc: 'Cantilever umbrellas and patio parasols designed to provide reliable sun protection.' },
              { title: 'Outdoor Accessories', desc: 'Complete your setup with weather-resistant cushions, covers, planters, rugs, and side tables.' },
            ].map(({ title, desc }) => (
              <div key={title} className="bg-[#F5F2EC] rounded-xl p-6 border border-[#1F3A2E]/10">
                <div className="flex items-center gap-3 mb-2">
                  <CheckCircle2 className="h-5 w-5 text-[#1F3A2E] flex-shrink-0" />
                  <h3 className="font-bold text-[#262626]">{title}</h3>
                </div>
                <p className="text-gray-600 text-sm ml-8">{desc}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Our Mission */}
        <div className="bg-gradient-to-r from-[#1F3A2E] to-[#16221C] rounded-2xl shadow-lg p-10 mb-12 text-[#F5F2EC] text-center">
          <div className="inline-flex items-center justify-center w-16 h-16 bg-[#355B4A]/40 rounded-full mb-6">
            <Target className="h-8 w-8 text-[#C8D9CE]" />
          </div>
          <h2 className="text-3xl font-bold mb-4">Our Mission</h2>
          <p className="text-xl text-[#F5F2EC]/85 mb-4">
            To enhance outdoor living spaces with stylish, durable, and weather-resistant furniture at competitive prices.
          </p>
          <p className="text-lg text-[#F5F2EC]/85">
            We make dimensions, material details, included components, and store policies straightforward to review before you order.
          </p>
        </div>

        {/* What Makes Us Different */}
        <div className="bg-white rounded-2xl shadow-lg border border-[#1F3A2E]/10 p-8 mb-12">
          <div className="flex items-center gap-4 mb-8">
            <div className="p-3 bg-[#1F3A2E] rounded-xl">
              <Sparkles className="h-8 w-8 text-white" />
            </div>
            <h2 className="text-3xl font-bold text-[#262626]">What Makes Us Different</h2>
          </div>

          <div className="grid md:grid-cols-2 gap-6">
            <div className="bg-[#F5F2EC] rounded-xl p-6 border border-[#1F3A2E]/10">
              <div className="flex items-center gap-3 mb-3">
                <Leaf className="h-6 w-6 text-[#1F3A2E]" />
                <h3 className="text-xl font-bold text-[#262626]">Built for Outdoor Life</h3>
              </div>
              <p className="text-gray-700">We focus on durable, weather-resistant patio and garden furniture crafted for comfort and sustainability.</p>
            </div>

            <div className="bg-[#F5F2EC] rounded-xl p-6 border border-[#1F3A2E]/10">
              <div className="flex items-center gap-3 mb-3">
                <Eye className="h-6 w-6 text-[#1F3A2E]" />
                <h3 className="text-xl font-bold text-[#262626]">Transparent Listings</h3>
              </div>
              <p className="text-gray-700">Review each listing for dimensions, materials, finish notes, seating capacity, and included accessories.</p>
            </div>

            <div className="bg-[#F5F2EC] rounded-xl p-6 border border-[#1F3A2E]/10">
              <div className="flex items-center gap-3 mb-3">
                <Award className="h-6 w-6 text-[#1F3A2E]" />
                <h3 className="text-xl font-bold text-[#262626]">Clear Store Policies</h3>
              </div>
              <p className="text-gray-700">Find current shipping, return, and order information in our published policies before placing an order.</p>
            </div>

            <div className="bg-[#F5F2EC] rounded-xl p-6 border border-[#1F3A2E]/10">
              <div className="flex items-center gap-3 mb-3">
                <Headphones className="h-6 w-6 text-[#1F3A2E]" />
                <h3 className="text-xl font-bold text-[#262626]">Customer Support</h3>
              </div>
              <p className="text-gray-700">Contact our team by email or phone during published business hours for help with products and orders.</p>
            </div>

            <div className="bg-[#F5F2EC] rounded-xl p-6 border border-[#1F3A2E]/10 md:col-span-2">
              <div className="flex items-center gap-3 mb-3">
                <MapPin className="h-6 w-6 text-[#1F3A2E]" />
                <h3 className="text-xl font-bold text-[#262626]">US-Based Business</h3>
              </div>
              <p className="text-gray-700">Our business contact address is in Bluffton, South Carolina. Check the relevant product and policy pages for current delivery or pickup details.</p>
            </div>
          </div>
        </div>

        {/* Our Values */}
        <div className="bg-white rounded-2xl shadow-lg border border-[#1F3A2E]/10 p-8 mb-12">
          <div className="flex items-center gap-4 mb-8">
            <div className="p-3 bg-[#1F3A2E] rounded-xl">
              <Heart className="h-8 w-8 text-white" />
            </div>
            <h2 className="text-3xl font-bold text-[#262626]">Our Values</h2>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { icon: Shield, label: 'Durability' },
              { icon: Leaf, label: 'Sustainability' },
              { icon: Users, label: 'Customer Comfort' },
              { icon: Zap, label: 'Fair Pricing' },
            ].map(({ icon: Icon, label }) => (
              <div key={label} className="bg-[#F5F2EC] rounded-xl p-6 text-center border border-[#1F3A2E]/10">
                <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-[#1F3A2E]">
                  <Icon className="h-8 w-8 text-white" />
                </div>
                <h3 className="font-bold text-[#262626] text-lg">{label}</h3>
              </div>
            ))}
          </div>
        </div>

        {/* Catalog note */}
        <div className="bg-gradient-to-r from-[#1F3A2E] to-[#16221C] rounded-2xl shadow-lg p-10 mb-12 text-[#F5F2EC]">
          <h3 className="text-3xl font-bold mb-4 text-center">Designed for Lasting Outdoor Living</h3>
          <p className="mx-auto max-w-3xl text-center text-lg leading-8 text-[#F5F2EC]/85">
            Browse sectional sofas, dining sets, lounge chairs, fire pit tables, umbrellas, and outdoor accessories. Materials, dimensions, included items, and availability can vary, so please review the individual listing before ordering.
          </p>
        </div>

        {/* Contact Information */}
        <div className="bg-white rounded-2xl shadow-lg border border-[#1F3A2E]/10 p-8">
          <div className="flex items-center gap-4 mb-6">
            <div className="p-3 bg-[#1F3A2E]/10 rounded-xl">
              <Phone className="h-8 w-8 text-[#1F3A2E]" />
            </div>
            <h3 className="text-2xl font-bold text-[#262626]">Contact Information</h3>
          </div>
          <div className="grid md:grid-cols-2 gap-6">
            <div className="bg-[#F5F2EC] rounded-xl p-6 border border-[#1F3A2E]/10">
              <div className="flex items-center gap-3 mb-3">
                <MapPin className="h-5 w-5 text-[#1F3A2E]" />
                <div className="font-medium text-[#262626]">Business Address</div>
              </div>
              <div className="text-gray-600 ml-8">503 Island West Park, Bluffton, SC 29910, United States</div>
            </div>
            <div className="bg-[#F5F2EC] rounded-xl p-6 border border-[#1F3A2E]/10">
              <div className="flex items-center gap-3 mb-3">
                <Phone className="h-5 w-5 text-[#1F3A2E]" />
                <div className="font-medium text-[#262626]">Phone</div>
              </div>
              <div className="ml-8 text-gray-600">
                <a href="tel:+18438158008" className="hover:text-[#1F3A2E] transition-colors">
                  +1 (843) 815-8008
                </a>
              </div>
            </div>
            <div className="bg-[#F5F2EC] rounded-xl p-6 border border-[#1F3A2E]/10">
              <div className="flex items-center gap-3 mb-3">
                <Mail className="h-5 w-5 text-[#1F3A2E]" />
                <div className="font-medium text-[#262626]">Email</div>
              </div>
              <div className="text-gray-600 ml-8">contact@comparemag.com</div>
            </div>
            <div className="bg-[#F5F2EC] rounded-xl p-6 border border-[#1F3A2E]/10">
              <div className="flex items-center gap-3 mb-3">
                <Clock className="h-5 w-5 text-[#1F3A2E]" />
                <div className="font-medium text-[#262626]">Business Hours</div>
              </div>
              <div className="text-gray-600 ml-8 space-y-1">
                <div>Monday – Friday: 9:00 AM – 5:00 PM EST</div>
                <div>Saturday – Sunday: Closed</div>
              </div>
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}
