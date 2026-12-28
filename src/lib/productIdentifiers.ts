import type { Product } from '@/types/product';

export interface ProductIdentifiers {
  gtin: string | null;
  gtinLabel: 'GTIN / UPC' | 'GTIN / EAN' | 'GTIN';
  mpn: string | null;
}

/** Validates GTIN-8, GTIN-12 (UPC), GTIN-13 (EAN), or GTIN-14 using GS1 check digit. */
export function normalizeValidGtin(value: unknown): string | null {
  const digits = String(value ?? '').trim().replace(/[\s-]/g, '');
  if (!/^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(digits)) return null;

  const numbers = digits.split('').map(Number);
  const checkDigit = numbers.pop();
  if (checkDigit === undefined) return null;

  const sum = numbers
    .reverse()
    .reduce((total, digit, index) => total + digit * (index % 2 === 0 ? 3 : 1), 0);

  return (10 - (sum % 10)) % 10 === checkDigit ? digits : null;
}

export function extractProductIdentifiers(
  product: Pick<Product, 'meta'> | null | undefined,
): ProductIdentifiers {
  const meta = (product?.meta || {}) as Record<string, unknown>;
  const rawGtin = meta.gtin ?? meta.upc ?? meta.ean ?? meta.barcode;
  const gtin = normalizeValidGtin(rawGtin);
  const gtinLabel: ProductIdentifiers['gtinLabel'] =
    gtin?.length === 12 ? 'GTIN / UPC' : gtin?.length === 13 ? 'GTIN / EAN' : 'GTIN';

  const rawMpn = String(meta.mpn ?? '').trim();
  const mpn = rawMpn.length > 0 ? rawMpn : null;

  return { gtin, gtinLabel, mpn };
}
