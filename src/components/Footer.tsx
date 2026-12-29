"use client";

import React from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { Mail, Phone, MapPin } from 'lucide-react';

const socialIconClass =
  'inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#355B4A]/60 text-[#F5F2EC] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#355B4A] hover:bg-[#355B4A] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#1F3A2E]';

const Footer = () => {
  return (
    <footer className="bg-[#1F3A2E] text-[#F5F2EC]">
      <div className="container mx-auto px-4 sm:px-6 md:px-8 lg:px-12 py-12">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8">
          <div>
            <Link href="/" className="flex items-center space-x-2 mb-4">
              <Image
                src="/comparemaglogo.svg"
                alt="CompareMag Logo"
                width={216}
                height={53}
                unoptimized
                className="h-[43px] sm:h-12 w-auto object-contain"
              />
            </Link>
            <p className="mb-4 text-[#F5F2EC]">
              CompareMag is an outdoor furniture brand specializing in stylish, durable, and weather-resistant patio and garden furniture—including sectional sofas, dining sets, lounge chairs, fire pit tables, umbrellas, and outdoor accessories.
            </p>
            <div className="space-y-2">
              <div className="flex items-center">
                <Phone className="h-5 w-5 shrink-0 text-[#355B4A] mr-2" />
                <a href="tel:+17863025205" className="hover:text-[#C8D9CE] transition-colors duration-300">
                  <span className="font-semibold">United States:</span> +1(786) 302-5205
                </a>
              </div>
              <div className="flex items-center">
                <Mail className="h-5 w-5 text-[#355B4A] mr-2" />
                <a href="mailto:contact@comparemag.com" className="hover:text-[#C8D9CE] transition-colors duration-300">
                  contact@comparemag.com
                </a>
              </div>
              <div className="flex items-start">
                <MapPin className="h-5 w-5 shrink-0 text-[#355B4A] mr-2 mt-1" />
                <div>
                  <span className="block font-semibold text-white">Business Address</span>
                  <span>680 N Golden Key St, Gilbert Arizona 85233 United States</span>
                </div>
              </div>
              <div className="pt-2 flex flex-wrap gap-2.5">
                <a
                  href="https://bsky.app/profile/comparemag.bsky.social"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={socialIconClass}
                  aria-label="Follow CompareMag on Bluesky"
                >
                  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M12 10.8c-1.087-2.114-4.046-6.053-6.798-7.995C2.566.944 1.561 1.266.902 1.565.139 1.908 0 3.08 0 3.768c0 .69.378 5.65.624 6.479.815 2.736 3.713 3.66 6.383 3.364.136-.02.275-.039.415-.056-.138.022-.276.04-.415.056-3.912.58-7.387 2.005-2.83 7.078 5.013 5.19 6.87-1.113 7.823-4.308.953 3.195 2.05 9.271 7.733 4.308 4.267-4.308 1.172-6.498-2.74-7.078a8.741 8.741 0 0 1-.415-.056c.14.017.279.036.415.056 2.67.297 5.568-.628 6.383-3.364.246-.828.624-5.79.624-6.478 0-.69-.139-1.861-.902-2.206-.659-.298-1.664-.62-4.3 1.24C16.046 4.748 13.087 8.687 12 10.8z"/>
                  </svg>
                </a>
                <a
                  href="https://comparemag.substack.com/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={socialIconClass}
                  aria-label="Follow CompareMag on Substack"
                >
                  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M22.539 8.242H1.46V5.406h21.08v2.836zM1.46 10.812V24L12 18.11 22.54 24V10.812H1.46zM22.54 0H1.46v2.836h21.08V0z"/>
                  </svg>
                </a>
                <a
                  href="https://www.pinterest.com/CompareMag/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={socialIconClass}
                  aria-label="Follow CompareMag on Pinterest"
                >
                  <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M12 0C5.373 0 0 5.373 0 12c0 5.084 3.163 9.426 7.627 11.174-.105-.949-.2-2.405.042-3.441.218-.936 1.407-5.965 1.407-5.965s-.359-.719-.359-1.782c0-1.668.967-2.914 2.171-2.914 1.023 0 1.518.769 1.518 1.69 0 1.029-.655 2.568-.994 3.995-.283 1.194.599 2.169 1.777 2.169 2.133 0 3.772-2.249 3.772-5.495 0-2.873-2.064-4.882-5.012-4.882-3.414 0-5.418 2.561-5.418 5.207 0 1.031.397 2.138.893 2.738a.36.36 0 0 1 .083.345l-.333 1.36c-.053.22-.174.267-.402.161-1.499-.698-2.436-2.889-2.436-4.649 0-3.785 2.75-7.262 7.929-7.262 4.163 0 7.398 2.967 7.398 6.931 0 4.136-2.607 7.464-6.227 7.464-1.216 0-2.359-.631-2.75-1.378l-.748 2.853c-.271 1.043-1.002 2.35-1.492 3.146C9.57 23.812 10.763 24 12 24c6.627 0 12-5.373 12-12S18.627 0 12 0z"/>
                  </svg>
                </a>
                <a
                  href="https://mastodon.social/@CompareMag"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={socialIconClass}
                  aria-label="Follow CompareMag on Mastodon"
                >
                  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M23.268 5.313c-.35-2.578-2.617-4.61-5.304-5.004C17.51.242 15.792 0 11.813 0h-.03c-3.98 0-4.835.242-5.288.309C3.882.692 1.496 2.518.917 5.127.64 6.412.61 7.837.661 9.143c.074 1.874.088 3.745.26 5.611.118 1.24.325 2.47.62 3.68.55 2.237 2.777 4.098 4.96 4.857 2.336.792 4.849.923 7.256.38.265-.061.527-.132.786-.213.585-.184 1.27-.39 1.774-.753a.057.057 0 0 0 .023-.043v-1.809a.052.052 0 0 0-.02-.041.053.053 0 0 0-.046-.01 20.282 20.282 0 0 1-4.709.545c-2.73 0-3.463-1.284-3.674-1.818a5.593 5.593 0 0 1-.319-1.433.053.053 0 0 1 .066-.054c1.517.363 3.072.546 4.632.546.376 0 .75 0 1.125-.01 1.57-.044 3.224-.124 4.768-.422.038-.008.077-.015.11-.024 2.435-.464 4.753-1.92 4.989-5.604.008-.145.03-1.52.03-1.67.002-.512.167-3.63-.024-5.545zm-3.748 9.195h-2.561V8.29c0-1.309-.55-1.976-1.67-1.976-1.23 0-1.846.79-1.846 2.35v3.403h-2.546V8.663c0-1.56-.617-2.35-1.848-2.35-1.112 0-1.668.668-1.67 1.977v6.218H4.822V8.102c0-1.31.337-2.35 1.011-3.12.696-.77 1.608-1.164 2.74-1.164 1.311 0 2.302.5 2.962 1.498l.638 1.06.638-1.06c.66-.999 1.65-1.498 2.96-1.498 1.13 0 2.043.395 2.74 1.164.675.77 1.012 1.81 1.012 3.12z"/>
                  </svg>
                </a>
                <a
                  href="https://www.tumblr.com/comparemag"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={socialIconClass}
                  aria-label="Follow CompareMag on Tumblr"
                >
                  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M14.563 24c-5.093 0-7.031-3.756-7.031-6.411V9.747H5.116V6.648c3.63-1.313 4.512-4.596 4.71-6.469C9.84.051 9.941 0 9.999 0h3.517v6.114h4.801v3.633h-4.82v7.47c.016 1.001.375 2.371 2.207 2.371h.09c.631-.02 1.486-.205 1.936-.419l1.156 3.425c-.436.636-2.4 1.374-4.323 1.406z"/>
                  </svg>
                </a>
                <a
                  href="https://x.com/CompareMag"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={socialIconClass}
                  aria-label="Follow CompareMag on X"
                >
                  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>
                  </svg>
                </a>
              </div>
            </div>
          </div>

          <div>
            <h3 className="text-lg font-semibold text-[#F5F2EC] mb-4">Navigation</h3>
            <ul className="space-y-2">
              <li><Link href="/" className="hover:text-[#C8D9CE] transition-colors duration-300">Home</Link></li>
              <li><Link href="/#products" className="hover:text-[#C8D9CE] transition-colors duration-300">Products</Link></li>
              <li><Link href="/#featured" className="hover:text-[#C8D9CE] transition-colors duration-300">Featured</Link></li>
              <li><Link href="/track" className="hover:text-[#C8D9CE] transition-colors duration-300">Track Order</Link></li>
              <li><Link href="/livechat" className="hover:text-[#C8D9CE] transition-colors duration-300 font-semibold text-white">Live Chat</Link></li>
              <li><Link href="/contact" className="hover:text-[#C8D9CE] transition-colors duration-300">Contact Us</Link></li>
            </ul>
          </div>

          <div>
            <h3 className="text-lg font-semibold text-[#F5F2EC] mb-4">Policies & Info</h3>
            <ul className="space-y-2">
              <li><Link href="/privacy-policy" className="hover:text-[#C8D9CE] transition-colors duration-300">Privacy Policy</Link></li>
              <li><Link href="/terms" className="hover:text-[#C8D9CE] transition-colors duration-300">Terms of Service</Link></li>
              <li><Link href="/about" className="hover:text-[#C8D9CE] transition-colors duration-300">About Us</Link></li>
              <li><Link href="/frequently-asked-questions" className="hover:text-[#C8D9CE] transition-colors duration-300">FAQs</Link></li>
              <li><Link href="/return-policy" className="hover:text-[#C8D9CE] transition-colors duration-300">Refund & Return Policy</Link></li>
              <li><Link href="/shipping-policy" className="hover:text-[#C8D9CE] transition-colors duration-300">Shipping Policy</Link></li>
              <li><Link href="/billing-policy" className="hover:text-[#C8D9CE] transition-colors duration-300">Billing & Payment Policy</Link></li>
              <li><Link href="/warranty-replacement" className="hover:text-[#C8D9CE] transition-colors duration-300">Warranty & Replacement</Link></li>
              <li><Link href="/local-pickup" className="hover:text-[#C8D9CE] transition-colors duration-300">Local Pickup Guide</Link></li>
              <li><Link href="/contact" className="hover:text-[#C8D9CE] transition-colors duration-300">Contact Us</Link></li>
              <li><Link href="/cookies" className="hover:text-[#C8D9CE] transition-colors duration-300">Cookies Policy</Link></li>
            </ul>
          </div>
        </div>

        <div className="border-t border-[#F5F2EC]/20 mt-12 pt-8">
          <div className="flex flex-col items-center justify-between gap-5 text-center sm:flex-row sm:text-left">
            <p>© 2026 CompareMag. All rights reserved.</p>
            <div className="flex flex-wrap items-center justify-center sm:justify-end gap-1.5">
              {[
                { src: '/payment-logos/visa.svg',             alt: 'Visa' },
                { src: '/payment-logos/mastercard.svg',       alt: 'Mastercard' },
                { src: '/payment-logos/american-express.svg', alt: 'American Express' },
                { src: '/payment-logos/discover.svg',         alt: 'Discover' },
                { src: '/payment-logos/maestro.svg',          alt: 'Maestro' },
                { src: '/payment-logos/jcb.svg',              alt: 'JCB' },
                { src: '/payment-logos/unionpay.svg',         alt: 'UnionPay' },
                { src: '/payment-logos/diners.svg',           alt: 'Diners Club' },
                { src: '/payment-logos/apple-pay.svg',        alt: 'Apple Pay' },
                { src: '/payment-logos/google-pay.svg',       alt: 'Google Pay' },
              ].map((logo) => (
                <span
                  key={logo.src}
                  className="flex h-9 min-w-[3.5rem] items-center justify-center rounded-md bg-white px-2"
                >
                  <Image
                    src={logo.src}
                    alt={logo.alt}
                    width={52}
                    height={32}
                    className="max-h-6 w-auto object-contain"
                  />
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
