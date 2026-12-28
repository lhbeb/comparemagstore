import assert from 'node:assert/strict';
import { load } from 'cheerio';

function jsonNodes(value) {
  if (Array.isArray(value)) return value.flatMap(jsonNodes);
  if (!value || typeof value !== 'object') return [];
  return [value, ...jsonNodes(value['@graph'])];
}

function isProductType(value) {
  return [value].flat().some(type => type === 'Product' || type === 'https://schema.org/Product' || type === 'http://schema.org/Product');
}

export function parseShopifyProductSource(html, sourceUrl) {
  const expected = new URL(sourceUrl);
  const $ = load(html);
  const canonical = new URL($('link[rel="canonical"]').attr('href') || '', expected.origin);
  assert.equal(canonical.origin, expected.origin, 'Product canonical points to another store.');
  assert.equal(canonical.pathname, expected.pathname, 'Product canonical does not match the requested page.');

  const nodes = [];
  $('script[type="application/ld+json"]').each((_, script) => {
    nodes.push(...jsonNodes(JSON.parse($(script).text())));
  });
  const products = nodes.filter(node => {
    if (!isProductType(node['@type'])) return false;
    const rawUrl = node.url || node['@id'];
    if (!rawUrl) return false;
    const url = new URL(rawUrl, canonical);
    return url.origin === canonical.origin && url.pathname === canonical.pathname;
  });
  assert.equal(products.length, 1, 'Expected exactly one main product in page structured data.');
  const product = products[0];
  const offers = [product.offers].flat().filter(Boolean);
  assert.equal(offers.length, 1, 'Multiple or missing variants require an explicit selection.');
  const offer = offers[0];
  const offerUrl = new URL(offer.url || offer['@id'] || '', canonical);
  assert.equal(offerUrl.origin, expected.origin, 'Offer points to another store.');
  assert.equal(offerUrl.pathname, expected.pathname, 'Offer belongs to another product.');
  const variantId = offerUrl.searchParams.get('variant');
  assert.match(variantId || '', /^\d+$/, 'No variant ID in the product offer URL.');
  assert.ok(Number.isSafeInteger(Number(variantId)), 'Variant ID cannot be represented safely.');

  const inputs = $('form input[name="id"]').filter((_, input) => {
    const action = $(input).closest('form').attr('action');
    if (!action) return false;
    const formUrl = new URL(action, canonical);
    return formUrl.origin === expected.origin && formUrl.pathname.replace(/\/$/, '') === '/cart/add';
  });
  const selectedInputs = inputs.filter((_, input) => $(input).attr('value') === variantId);
  assert.ok(selectedInputs.length, 'The add-to-cart form and structured-data variant IDs disagree.');
  const productIds = new Set();
  selectedInputs.each((_, input) => {
    const id = $(input).closest('[data-product-id]').attr('data-product-id');
    if (id) productIds.add(id);
  });
  assert.equal(productIds.size, 1, 'Missing or conflicting product IDs around the selected variant.');
  const productId = [...productIds][0];
  assert.match(productId, /^\d+$/);
  assert.ok(Number.isSafeInteger(Number(productId)));
  assert.ok(Number.isFinite(Number(offer.price)) && Number(offer.price) > 0, 'Missing or invalid source price.');
  assert.match(String(offer.priceCurrency || ''), /^[A-Za-z]{3}$/, 'Missing source currency.');
  assert.ok(typeof product.name === 'string' && product.name.trim(), 'Missing source product title.');
  assert.ok(typeof offer.availability === 'string', 'Missing source availability.');

  return {
    id: Number(productId),
    title: product.name,
    handle: decodeURIComponent(canonical.pathname.split('/products/')[1] || ''),
    sourceUrl: canonical.href,
    sourceEvidence: { offerVariantId: variantId, formVariantId: selectedInputs.first().attr('value'), productId, currency: offer.priceCurrency.toUpperCase() },
    variants: [{ id: Number(variantId), title: 'Default Title', sku: product.sku || null, price: Number(offer.price).toFixed(2), available: /\/InStock\/?$/i.test(offer.availability) }],
  };
}
