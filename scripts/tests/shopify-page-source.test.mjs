import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseShopifyProductSource } from '../lib/shopify-page-source.mjs';

const url = 'https://takimia.myshopify.com/products/test-product';
const variantId = '61275196850510';
function fixture({ formId = variantId, productId = '16170439475534', offers, graph = false, canonical = url } = {}) {
  const product = { '@type': 'Product', name: 'Test Product', url, offers: offers || {
    '@type': 'Offer', url: `${url}?variant=${variantId}`, price: '230.18', priceCurrency: 'USD', availability: 'https://schema.org/OutOfStock',
  } };
  return `<html><head><link rel="canonical" href="${canonical}"><script type="application/ld+json">${JSON.stringify(graph ? { '@graph': [product] } : product)}</script></head><body><product-form-component data-product-id="${productId}"><form action="/cart/add"><input type="hidden" name="id" value="${formId}"></form></product-form-component></body></html>`;
}

test('extracts matching source offer, form, product ID, price, and availability', () => {
  const product = parseShopifyProductSource(fixture(), url);
  assert.equal(product.id, 16170439475534);
  assert.equal(product.variants[0].id, Number(variantId));
  assert.equal(product.variants[0].price, '230.18');
  assert.equal(product.variants[0].available, false);
  assert.equal(product.sourceEvidence.offerVariantId, product.sourceEvidence.formVariantId);
});

test('reads Product nodes inside a JSON-LD graph', () => {
  assert.equal(parseShopifyProductSource(fixture({ graph: true }), url).variants[0].id, Number(variantId));
});

test('rejects a source form whose variant differs from its offer', () => {
  assert.throws(() => parseShopifyProductSource(fixture({ formId: '9999' }), url), /disagree/);
});

test('rejects another store or another product canonical', () => {
  assert.throws(() => parseShopifyProductSource(fixture({ canonical: 'https://another.myshopify.com/products/test-product' }), url), /another store/);
  assert.throws(() => parseShopifyProductSource(fixture({ canonical: 'https://takimia.myshopify.com/products/another-product' }), url), /requested page/);
});

test('never substitutes a product ID for a missing variant', () => {
  const offers = { '@type': 'Offer', url, price: '230.18', priceCurrency: 'USD', availability: 'https://schema.org/InStock' };
  assert.throws(() => parseShopifyProductSource(fixture({ offers }), url), /No variant ID/);
});

test('rejects ambiguous multiple offers rather than choosing the first', () => {
  assert.throws(() => parseShopifyProductSource(fixture({ offers: [{ url: `${url}?variant=111` }, { url: `${url}?variant=222` }] }), url), /explicit selection/);
});

test('does not read recommendation product IDs as the main product', () => {
  const recommendation = `<product-form-component data-product-id="999999"><form action="/cart/add"><input name="id" value="${variantId}"></form></product-form-component>`;
  assert.throws(() => parseShopifyProductSource(fixture().replace('</body>', `${recommendation}</body>`), url), /conflicting product IDs/);
});

test('rejects an external add-to-cart form', () => {
  assert.throws(() => parseShopifyProductSource(fixture().replace('action="/cart/add"', 'action="https://other.example/cart/add"'), url), /disagree/);
});

test('rejects a Product node without an explicit page URL', () => {
  const html = fixture().replace(`,"url":"${url}"`, '');
  assert.throws(() => parseShopifyProductSource(html, url), /exactly one main product/);
});

test('rejects a matching ID in a form that does not add to the cart', () => {
  assert.throws(() => parseShopifyProductSource(fixture().replace('action="/cart/add"', 'action="/search"'), url), /disagree/);
});
