import React from 'react';
import Link from 'next/link';
import { Gift, Truck, RefreshCw, ShieldCheck } from 'lucide-react';
import { getMarket, getDeliveryRange } from '@/lib/markets';

interface ShippingInfoProps {
  className?: string;
  targetMarket?: string | null;
}

const ShippingInfo: React.FC<ShippingInfoProps> = ({ className = '', targetMarket }) => {
  const market = getMarket(targetMarket);
  const deliveryRange = getDeliveryRange(market);
  const transitWindow = market.deliveryDaysMin === market.deliveryDaysMax
    ? `${market.deliveryDaysMin} business days`
    : `${market.deliveryDaysMin} to ${market.deliveryDaysMax} business days`;

  return (
    <div className={`overflow-hidden rounded-xl border border-[#DCE5F5] bg-white ${className}`}>
      <div className="grid grid-cols-1 divide-y divide-[#E8EEF8] sm:grid-cols-2 sm:divide-x sm:divide-y-0 xl:grid-cols-4">
        <div className="bg-[#F3FAFD] px-4 py-4 sm:px-5">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-[#DDF5FC] text-[#163780]">
              <Gift className="h-5 w-5" strokeWidth={1.9} />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase text-[#7A869F]">Shipping cost</p>
              <p className="mt-1 text-sm font-bold text-[#262626]">{market.freeShippingText}</p>
            </div>
          </div>
        </div>

        <div className="px-4 py-4 sm:px-5">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-[#EEF4FF] text-[#163780]">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase text-[#7A869F]">Satisfaction guarantee</p>
              <p className="mt-1 text-sm font-bold leading-snug text-[#262626]">100% satisfaction or full refund</p>
            </div>
          </div>
        </div>

        <div className="px-4 py-4 sm:px-5">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-[#EEF4FF] text-[#163780]">
              <Truck className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase text-[#7A869F]">Transit</p>
              <p className="mt-1 text-sm font-bold text-[#262626]">{transitWindow}</p>
            </div>
          </div>
        </div>

        <div className="px-4 py-4 sm:px-5">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-[#EEF4FF] text-[#163780]">
              <RefreshCw className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase text-[#7A869F]">Estimated arrival</p>
              <p className="mt-1 text-sm font-bold text-[#262626]">{deliveryRange}</p>
              <Link href="/return-policy" className="mt-1 inline-block text-xs font-medium text-[#163780] underline underline-offset-2">
                30-day returns
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ShippingInfo;
