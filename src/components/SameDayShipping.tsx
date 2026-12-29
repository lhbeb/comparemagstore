import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Clock, Truck, Package, RotateCcw } from 'lucide-react';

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
  imageSrc = '/shipimage.png',
}) => {
  const content = (
    <div className={`mx-auto w-full ${fullWidth ? '' : 'max-w-7xl'}`}>
      <div className="mb-8 overflow-hidden rounded-2xl shadow-sm">
        <div className="flex flex-col md:flex-row">
          <div className="relative min-h-[320px] w-full md:min-h-[400px] md:w-[45%]">
            <Image
              src={imageSrc}
              alt="CompareMag outdoor furniture packed for shipment at a fulfillment warehouse"
              fill
              sizes="(max-width: 768px) 100vw, 45vw"
              className="object-cover object-center"
              priority
            />
          </div>

          <div className="flex flex-col justify-center bg-[#163780] p-8 text-[#F0F6FF] sm:p-10 md:w-[55%] md:p-12">
            <h2 className="mb-4 text-3xl font-bold leading-tight text-white sm:text-4xl">
              Shipping &amp; Delivery
            </h2>
            <p className="mb-6 text-base leading-relaxed sm:text-lg">
              Free standard shipping in the US. Processing takes 0 to 1 business day, followed by 5 to 9 business days in transit. Tracking details are emailed after dispatch.
            </p>
            <Link
              href="/shipping-policy"
              className="text-base text-[#F0F6FF]/85 underline underline-offset-2 transition-colors hover:text-white sm:text-lg"
            >
              Read the shipping policy
            </Link>
          </div>
        </div>
      </div>

      <div className="mb-8 grid grid-cols-1 gap-6 md:grid-cols-3">
        <div className="rounded-xl bg-white p-6 shadow-sm">
          <div className="flex items-start gap-4">
            <div className="shrink-0 rounded-full bg-[#163780] p-3">
              <Clock className="h-6 w-6 text-[#F0F6FF]" />
            </div>
            <div>
              <h3 className="mb-2 text-lg font-bold text-[#262626]">Clear delivery window</h3>
              <p className="text-sm text-gray-600">0 to 1 business day processing, then 5 to 9 business days in transit.</p>
            </div>
          </div>
        </div>

        <div className="rounded-xl bg-white p-6 shadow-sm">
          <div className="flex items-start gap-4">
            <div className="shrink-0 rounded-full bg-[#163780] p-3">
              <Package className="h-6 w-6 text-[#F0F6FF]" />
            </div>
            <div>
              <h3 className="mb-2 text-lg font-bold text-[#262626]">Free US shipping</h3>
              <p className="text-sm text-gray-600">Standard shipping is free on orders delivered within the United States.</p>
            </div>
          </div>
        </div>

        <div className="rounded-xl bg-white p-6 shadow-sm">
          <div className="flex items-start gap-4">
            <div className="shrink-0 rounded-full bg-[#163780] p-3">
              <Truck className="h-6 w-6 text-[#F0F6FF]" />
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
            className="whitespace-nowrap rounded-xl bg-[#163780] px-8 py-4 text-base font-bold text-[#F0F6FF] transition-colors hover:bg-[#0D1321]"
          >
            Shipping policy
          </Link>
        </div>
      )}
    </div>
  );

  if (contained) {
    return <div className="rounded-xl bg-gray-100 py-8">{content}</div>;
  }

  return (
    <section className="bg-gray-100 py-16">
      <div className="container mx-auto px-4">{content}</div>
    </section>
  );
};

export default SameDayShipping;
