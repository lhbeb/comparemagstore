/**
 * GMC Description Enrichment
 * 
 * Enriches product descriptions for Google Merchant Center feeds
 * by combining base description with additional attributes from meta fields.
 */

type ProductLike = {
  description?: string | null;
  title?: string | null;
  brand?: string | null;
  condition?: string | null;
  meta?: Record<string, any> | null;
};

const GMC_PROVENANCE_LEAK_PATTERNS = [
  /penvora|best ?buy|source (sku|offer|terms)|retailer (source )?sku|catalog sku|\bASIN\b|the seller|seller's offer|(selected|the) offer|making this item available|retailer specifications/i,
  /\bpenvora\b/i,
  /\bbest\s*buy\s+(?:catalog\s+)?sku\b/i,
  /\bretailer(?:'|’)?s?\s+(?:source\s+)?sku\b/i,
  /\basin\s*(?:[:|])/i,
  /\bsource\s+(?:offer|terms?)\b/i,
  /\bbefore making this item available for sale\b/i,
  /\bconfirm\s+(?:the\s+)?(?:seller|retailer)(?:'|’)?s?\s+offer\b/i,
  /\bretailer(?:'|’)?s?\s+specifications state\b/i,
  /\bpenvora(?:'|’)s\s+product details\b/i,
];

export function hasGmcDescriptionProvenanceLeak(description: string): boolean {
  return GMC_PROVENANCE_LEAK_PATTERNS.some(pattern => pattern.test(description));
}

/** Converts stored Markdown/HTML descriptions to readable plain text for GMC. */
export function toGmcPlainText(value: string): string {
  return value
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|section|article|h[1-6]|li|tr|table|ul|ol|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')
    .replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, '')
    .replace(/^[ \t]*>[ \t]?/gm, '')
    .replace(/^[ \t]*(?:[-+*]|\d+[.)])[ \t]+/gm, '')
    .replace(/^[ \t]*(?:\|[ \t]*)?(?::?-{3,}:?[ \t|]*)+\|?[ \t]*$/gm, '')
    .replace(/^[ \t]*\|?[ \t]*(.*?)\|?[ \t]*$/gm, (line, cells: string) => {
      if (!line.includes('|')) return line;
      return cells.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim()).filter(Boolean).join(' — ');
    })
    .replace(/\*\*|__|~~|(?<!\w)[*_](?!\s)|(?<!\s)[*_](?!\w)|`{1,3}/g, '')
    .replace(/\\([\\`*_{}\[\]()#+\-.!>|])/g, '$1')
    .replace(/&#(x[\da-f]+|\d+);/gi, (_entity, code: string) => {
      const point = code[0].toLowerCase() === 'x' ? parseInt(code.slice(1), 16) : parseInt(code, 10);
      return Number.isFinite(point) ? String.fromCodePoint(point) : ' ';
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/[\t ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function formatAttributeValue(value: unknown): string {
  if (Array.isArray(value)) {
    return value
      .map((entry) => String(entry ?? '').trim())
      .filter(Boolean)
      .join(', ');
  }
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function appendIfMissing(parts: string[], label: string, value: unknown, existingText: string): void {
  const formatted = formatAttributeValue(value);
  if (!formatted) return;
  if (/^default title$/i.test(formatted)) return;
  const labelRegex = new RegExp(`(?:^|[\\s.;,])${label}\\s*:`, 'i');
  if (labelRegex.test(existingText)) return;
  parts.push(`${label}: ${formatted}.`);
}

/**
 * Enriches a product description for GMC by adding relevant attributes
 * that help with product matching and search visibility.
 */
export function enrichGmcDescription(product: ProductLike): string {
  const baseDescription = product.description || product.title || 'Product';
  const parts: string[] = [baseDescription];

  // Add brand if available
  if (product.brand && !baseDescription.toLowerCase().includes(product.brand.toLowerCase())) {
    parts.push(`Brand: ${product.brand}.`);
  }

  // Add condition if specified and not already present
  appendIfMissing(parts, 'Condition', product.condition, baseDescription);

  // Add relevant meta attributes
  if (product.meta) {
    const { meta } = product;
    appendIfMissing(parts, 'Color', meta.gmc_color || meta.color, baseDescription);
    appendIfMissing(parts, 'Size', meta.gmc_size || meta.size, baseDescription);
    appendIfMissing(parts, 'Material', meta.material, baseDescription);
    appendIfMissing(parts, 'Weight', meta.weight, baseDescription);
    appendIfMissing(parts, 'Dimensions', meta.dimensions, baseDescription);
  }

  return parts.join(' ').trim();
}
