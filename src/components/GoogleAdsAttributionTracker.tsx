'use client';

import { useEffect } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { captureGoogleAdsAttribution } from '@/lib/googleAdsAttribution';

export default function GoogleAdsAttributionTracker() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const query = searchParams.toString();

  useEffect(() => {
    captureGoogleAdsAttribution();
  }, [pathname, query]);

  return null;
}
