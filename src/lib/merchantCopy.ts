const UNSUPPORTED_AFFILIATION_PATTERNS: RegExp[] = [
  /\b(?:official|authorized|authorised|certified|exclusive)\s+(?:comparemag|reseller|retailer|dealer|distributor|partner|supplier)\b/gi,
  /\b(?:official|authorized|authorised|certified|exclusive)\s+(?:[a-z0-9&.-]+\s+){0,2}(?:reseller|retailer|dealer|distributor|partner|supplier)\b/gi,
  /\b(?:official|authorized|authorised|certified)\s+(?:brand|store|seller|shop)\b/gi,
  /\b(?:exclusive|preferred)\s+(?:brand|sales?)\s+partner\b/gi,
  /\b(?:factory[- ]direct|directly from the manufacturer|direct from the manufacturer)\b/gi,
];

/**
 * Removes unsupported affiliation claims while preserving factual manufacturer
 * and model references. Manufacturer names must remain when they accurately
 * identify the product being sold.
 */
export function sanitizeMerchantCopy(value: string | null | undefined): string {
  if (!value) return '';

  let sanitized = stripUnsupportedAffiliations(value);

  return sanitized
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/([([{])\s+/g, '$1')
    .replace(/\s+([)\]}])/g, '$1')
    .trim();
}

export function sanitizeFormattedMerchantCopy(value: string | null | undefined): string {
  if (!value) return '';

  return stripUnsupportedAffiliations(value)
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line
      .replace(/[\t ]{2,}/g, ' ')
      .replace(/[\t ]+([,.;:!?])/g, '$1')
      .replace(/([([{])[\t ]+/g, '$1')
      .replace(/[\t ]+([)\]}])/g, '$1'))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function stripUnsupportedAffiliations(value: string): string {
  let sanitized = value;
  for (const pattern of UNSUPPORTED_AFFILIATION_PATTERNS) {
    sanitized = sanitized.replace(pattern, '');
  }
  return sanitized;
}

export function merchantBrand(brand: string | null | undefined): string {
  return sanitizeMerchantCopy(brand) || 'CompareMag';
}
