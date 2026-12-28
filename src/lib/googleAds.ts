import { isLocalBrowser } from '@/lib/localTest';
import { formatCompareMagGmcId } from '@/lib/conditions';

// CompareMag Google Ads configuration.
export const GOOGLE_ADS_ID = 'AW-18547553155';

// Google Ads Purchase conversion action. Keep the order value and transaction
// ID dynamic so each verified order is attributed without duplicate counting.
const PURCHASE_CONVERSION_LABEL = 'ml9oCL_e5q8dEIPnlIxF';
const ADD_TO_BASKET_CONVERSION_LABEL = 'eRtpCJ_y768dEIPnlIxF';
const BEGIN_CHECKOUT_CONVERSION_LABEL = '6ikWCN2HtpEdEPLnjfBE';
export const PAGE_VIEW_CONVERSION_LABEL = 'ebIRCPqK768dEIPnlIxF';

type Gtag = (...args: unknown[]) => void;
type ProductIdentifier = { id?: string | number; slug?: string; name?: string };

function getGmcItemId(product?: ProductIdentifier): string | undefined {
  if (!product?.id && !product?.slug) return undefined;
  return formatCompareMagGmcId(product);
}

declare global {
  interface Window {
    dataLayer?: unknown[][];
    gtag?: Gtag;
  }
}

export function getGoogleAdsTag(): Gtag | null {
  if (typeof window === 'undefined') return null;
  if (isLocalBrowser()) return null; // never send conversions from a local test run
  if (!window.gtag) {
    window.dataLayer = window.dataLayer || [];
    window.gtag = (...args: unknown[]) => window.dataLayer?.push(args);
  }
  return window.gtag;
}

export function queueGoogleAdsAddToBasket(
  value: number,
  currency: string,
  itemData?: ProductIdentifier,
): boolean {
  const gtag = getGoogleAdsTag();
  if (!gtag) return false;
  const validValue = Number.isFinite(value) && value > 0 ? value : 1;
  const validCurrency = currency || 'USD';
  const itemId = getGmcItemId(itemData);
  gtag('event', 'conversion', { send_to: `${GOOGLE_ADS_ID}/${ADD_TO_BASKET_CONVERSION_LABEL}`, value: validValue, currency: validCurrency });
  gtag('event', 'add_to_cart', {
    value: validValue,
    currency: validCurrency,
    ...(itemId ? { items: [{ item_id: itemId, item_name: itemData?.name || 'Product', price: validValue, quantity: 1 }] } : {}),
  });
  return true;
}

export function queueGoogleAdsBeginCheckout(value: number, currency: string, product?: ProductIdentifier): boolean {
  const gtag = getGoogleAdsTag();
  if (!gtag) return false;
  const validValue = Number.isFinite(value) && value > 0 ? value : 1;
  const validCurrency = currency || 'USD';
  const itemId = getGmcItemId(product);
  gtag('event', 'conversion', { send_to: `${GOOGLE_ADS_ID}/${BEGIN_CHECKOUT_CONVERSION_LABEL}`, value: validValue, currency: validCurrency });
  gtag('event', 'begin_checkout', {
    value: validValue,
    currency: validCurrency,
    ...(itemId ? { items: [{ item_id: itemId, item_name: product?.name || 'Product', price: validValue, quantity: 1 }] } : {}),
  });
  return true;
}

export function queueGoogleAdsPurchase({
  value,
  currency,
  transactionId,
  email,
  contentId,
  contentName,
  product,
}: {
  value: number;
  currency: string;
  transactionId: string;
  email?: string | null;
  contentId?: string;
  contentName?: string;
  product?: ProductIdentifier;
}): boolean {
  const gtag = getGoogleAdsTag();
  if (!gtag || !transactionId || !Number.isFinite(value) || value <= 0) return false;
  const normalizedEmail = email?.trim().toLowerCase();
  if (normalizedEmail) gtag('set', 'user_data', { email: normalizedEmail });
  gtag('event', 'conversion', {
    send_to: `${GOOGLE_ADS_ID}/${PURCHASE_CONVERSION_LABEL}`,
    value,
    currency: currency || 'USD',
    transaction_id: transactionId,
  });
  const itemId = getGmcItemId(product) || contentId;
  gtag('event', 'purchase', {
    transaction_id: transactionId,
    value,
    currency: currency || 'USD',
    ...(itemId ? { items: [{ item_id: itemId, item_name: product?.name || contentName || 'Order Item', price: value, quantity: 1 }] } : {}),
  });
  console.log('CompareMag Google Ads purchase conversion queued:', { transactionId, value, currency });
  return true;
}
