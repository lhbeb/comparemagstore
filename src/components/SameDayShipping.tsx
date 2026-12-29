import React from 'react';
import Link from 'next/link';
import { Clock, Truck, Package, RotateCcw } from 'lucide-react';

const SHIPPING_VIDEO_URL = 'https://cdn.shopify.com/videos/c/o/v/8ffcd36d6b6648989001a385a22bade8.mp4';

interface SameDayShippingProps {
  fullWidth?: boolean;
  contained?: boolean;
  showReturnsSupport?: boolean;
  imageSrc?: string;
}

const SameDayShipping: React.FC<SameDayShippingProps> = ({
  fullWidth = false,
  contained = false,
  showReturnsSupport = true,
}) => {
  const heroBanner = (
    <div className={contained ? 'mb-8 overflow-hidden rounded-2xl shadow-sm' : 'w-full overflow-hidden'}>
      <div className="flex flex-col md:flex-row">
        <div className="relative min-h-[340px] w-full overflow-hidden bg-[#16221C] md:min-h-[520px] md:w-[62%]">
          <video
            src={SHIPPING_VIDEO_URL}
            autoPlay
            muted
            loop
            playsInline
            preload="metadata"
            aria-label="CompareMag outdoor furniture shipping and delivery"
            className="absolute inset-0 h-full w-full object-cover object-center"
          />
        </div>

        <div className="flex flex-col justify-center bg-[#1F3A2E] px-8 py-12 text-[#F5F2EC] sm:px-12 md:w-[38%] md:px-12 lg:px-16">
          <div className="max-w-xl">
            <h2 className="mb-4 text-3xl font-bold leading-tight text-white sm:text-4xl lg:text-5xl">
              Outdoor living, refreshed.
            </h2>
            <p className="mb-6 text-base leading-relaxed sm:text-lg">
              Patio furniture stayed the same for far too long. We build weather-resistant, modern pieces meant to feel as good outside as your favorite room indoors.
            </p>
            <Link
              href="/about"
              className="inline-flex items-center rounded-lg bg-[#F5F2EC] px-7 py-3.5 text-sm font-bold text-[#1F3A2E] transition-colors hover:bg-white sm:text-base"
            >
              Our Story
            </Link>
          </div>
        </div>
      </div>
    </div>
  );

  const lowerCards = (
    <div className={`mx-auto w-full ${fullWidth ? '' : 'max-w-7xl'}`}>
      <div className={`${showReturnsSupport ? 'mb-8 ' : ''}grid grid-cols-1 gap-6 md:grid-cols-3`}>
        <div className="rounded-xl bg-white p-6 shadow-sm">
          <div className="flex items-start gap-4">
            <div className="shrink-0 rounded-full bg-[#1F3A2E] p-3">
              <Clock className="h-6 w-6 text-[#F5F2EC]" />
            </div>
            <div>
              <h3 className="mb-2 text-lg font-bold text-[#262626]">Clear delivery window</h3>
              <p className="text-sm text-gray-600">0 to 1 business day processing, then 5 to 9 business days in transit.</p>
            </div>
          </div>
        </div>

        <div className="rounded-xl bg-white p-6 shadow-sm">
          <div className="flex items-start gap-4">
            <div className="shrink-0 rounded-full bg-[#1F3A2E] p-3">
              <Package className="h-6 w-6 text-[#F5F2EC]" />
            </div>
            <div>
              <h3 className="mb-2 text-lg font-bold text-[#262626]">Free US shipping</h3>
              <p className="text-sm text-gray-600">Standard shipping is free on orders delivered within the United States.</p>
            </div>
          </div>
        </div>

        <div className="rounded-xl bg-white p-6 shadow-sm">
          <div className="flex items-start gap-4">
            <div className="shrink-0 rounded-full bg-[#1F3A2E] p-3">
              <Truck className="h-6 w-6 text-[#F5F2EC]" />
            </div>
            <div>
              <h3 className="mb-2 text-lg font-bold text-[#262626]">Tracking by email</h3>
              <p className="text-sm text-gray-600">Tracking details are emailed after dispatch. The carrier may vary by item.</p>
            </div>
          </div>
        </div>
      </div>

      {showReturnsSupport && (
        <div className="flex flex-col items-start justify-between gap-5 rounded-xl bg-white p-6 shadow-sm sm:p-8 md:flex-row md:items-center">
          <div>
            <p className="mb-2 text-sm text-gray-500">Returns and order support</p>
            <p className="text-xl font-bold text-[#262626] sm:text-2xl">
              Eligible orders may be returned within 30 days of delivery.
            </p>
            <p className="mt-2 flex items-center gap-2 text-sm text-gray-600">
              <RotateCcw className="h-4 w-4 shrink-0" />
              <Link href="/return-policy" className="underline underline-offset-2">See the return policy</Link>
              <span aria-hidden="true">·</span>
              <Link href="/livechat" className="underline underline-offset-2">Contact support</Link>
            </p>
          </div>
          <Link
            href="/shipping-policy"
            className="whitespace-nowrap rounded-xl bg-[#1F3A2E] px-8 py-4 text-base font-bold text-[#F5F2EC] transition-colors hover:bg-[#16221C]"
          >
            Shipping policy
          </Link>
        </div>
      )}
    </div>
  );

  if (contained) {
    return (
      <div className="rounded-xl bg-[#F5F2EC] py-8">
        <div className={`mx-auto w-full ${fullWidth ? '' : 'max-w-7xl'}`}>
          {heroBanner}
          {lowerCards}
        </div>
      </div>
    );
  }

  return (
    <section className={`w-full bg-[#F5F2EC] ${showReturnsSupport ? 'pb-16' : 'pb-10'}`}>
      {heroBanner}
      <div className="container mx-auto px-4 pt-10">{lowerCards}</div>
    </section>
  );
};

export default SameDayShipping;
