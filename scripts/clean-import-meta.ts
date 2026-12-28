export function cleanImportMeta(meta: unknown): Record<string, unknown> {
  const cleaned = meta && typeof meta === 'object' && !Array.isArray(meta)
    ? { ...(meta as Record<string, unknown>) }
    : {};

  delete cleaned.source_url;
  delete cleaned.source_sku;
  delete cleaned.source_retrieved_via;
  if (typeof cleaned.price_review_note === 'string' && /penvora|best ?buy|source (sku|offer|terms)|retailer (source )?sku|catalog sku|\basin\b/i.test(cleaned.price_review_note)) {
    delete cleaned.price_review_note;
  }

  return cleaned;
}
