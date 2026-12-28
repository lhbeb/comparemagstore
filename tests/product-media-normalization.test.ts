import assert from 'node:assert/strict';
import { test } from 'node:test';
import { transformProduct, filterPublicReviews } from '../src/lib/supabase/products';
import { transformSeller } from '../src/lib/supabase/sellers';
import { PRODUCT_MEDIA_VERSION } from '../src/lib/productImageUrls';

const sourceImage = (path: string) => `https://old-project.supabase.co/storage/v1/object/public/product-images/${path}`;
const oldProxy = (path: string) => `https://comparemag.com/api/product-images/${path}`;
const repairedImage = (path: string) => `https://www.comparemag.com/api/product-images/${path}?v=${PRODUCT_MEDIA_VERSION}`;

test('product and nested media use repaired object URLs without changing commerce data', () => {
  const row = {
    id: 'coffee', slug: 'coffee', title: 'Coffee machine', price: 239.5,
    images: [sourceImage('coffee/gallery.webp')],
    checkout_link: 'https://checkout.example.com/session',
    reviews: [{ id: 'real-review', author: 'Customer', content: 'Review text', rating: 5,
      images: [oldProxy('review-images/review/photo.jpg')], avatar: sourceImage('sellers/avatar.png') }],
    meta: {
      specificationImages: [oldProxy('coffee/specifications/diagram.png')],
      specificationVideoUrl: sourceImage('coffee/specifications/demo.mp4'),
      ogImage: oldProxy('coffee/social.jpg'), twitterImage: sourceImage('coffee/social.jpg'),
      checkout_links: ['https://checkout.example.com/session'], published: true,
    },
  };
  const snapshot = structuredClone(row);
  const product = transformProduct(row);
  assert.deepEqual(product.images, [repairedImage('coffee/gallery.webp')]);
  assert.deepEqual(product.reviews?.[0].images, [repairedImage('review-images/review/photo.jpg')]);
  assert.equal(product.reviews?.[0].avatar, repairedImage('sellers/avatar.png'));
  assert.deepEqual(product.meta?.specificationImages, [repairedImage('coffee/specifications/diagram.png')]);
  assert.equal(product.meta?.specificationVideoUrl, repairedImage('coffee/specifications/demo.mp4'));
  assert.equal(product.meta?.ogImage, repairedImage('coffee/social.jpg'));
  assert.equal(product.meta?.twitterImage, repairedImage('coffee/social.jpg'));
  assert.equal(product.price, 239.5);
  assert.equal(product.checkoutLink, row.checkout_link);
  assert.deepEqual(product.meta?.checkout_links, row.meta.checkout_links);
  assert.deepEqual(row, snapshot, 'normalization must not mutate the database row');
});

test('seller avatars and native reviews also avoid pre-repair browser cache', () => {
  const seller = transformSeller({ id: 'seller', avatar_url: oldProxy('sellers/person.jpg'),
    reviews: [{ id: 'review', images: [sourceImage('review-images/one.jpg')], avatar: oldProxy('sellers/customer.jpg') }] });
  assert.equal(seller.avatarUrl, repairedImage('sellers/person.jpg'));
  assert.deepEqual(seller.nativeReviews?.[0].images, [repairedImage('review-images/one.jpg')]);
  assert.equal(seller.nativeReviews?.[0].avatar, repairedImage('sellers/customer.jpg'));
});

test('external media and review filtering are preserved', () => {
  const external = 'https://images.example.com/avatar.jpg';
  const reviews = filterPublicReviews([
    { id: '65ad323d-1f6d-48c7-935c-797f57429ef4' },
    { id: 'seed', source: 'comparemag-seed-review' },
    { id: 'retained', images: [external], avatar: external },
  ]);
  assert.equal(reviews.length, 1);
  assert.deepEqual(reviews[0].images, [external]);
  assert.equal(reviews[0].avatar, external);
  assert.equal(transformProduct({ meta: { specificationVideoUrl: 'https://www.youtube.com/watch?v=demo' } }).meta?.specificationVideoUrl,
    'https://www.youtube.com/watch?v=demo');
});
