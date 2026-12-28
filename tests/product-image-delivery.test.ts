import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NextRequest } from 'next/server';
import {
  PRODUCT_MEDIA_VERSION, extractProductImageStoragePath,
  productImageProxyUrl, productImageVariantUrl, toCompareMagProductImageUrl,
} from '../src/lib/productImageUrls';
import { GET, HEAD } from '../src/app/api/product-images/[...path]/route';

test('legacy, migrated, and already-versioned media URLs resolve to the same storage path', () => {
  const path = 'review-images/customer/photo 1.jpg';
  for (const value of [
    '/api/product-images/review-images/customer/photo%201.jpg?width=200&v=old#ignored',
    'https://comparemag.com/api/product-images/review-images/customer/photo%201.jpg',
    'https://old.supabase.co/storage/v1/object/public/product-images/review-images/customer/photo%201.jpg?download=1',
    productImageProxyUrl(path),
  ]) {
    assert.equal(extractProductImageStoragePath(value), path);
    assert.equal(toCompareMagProductImageUrl(value), productImageProxyUrl(path));
  }
  assert.equal(extractProductImageStoragePath('/api/product-images/invalid/%ZZ.jpg'), null);
  assert.equal(toCompareMagProductImageUrl('https://example.org/photo.jpg'), 'https://example.org/photo.jpg');
});

test('full-size and resized URLs invalidate cached corrupt images without encoding the query into the filename', () => {
  const original = '/api/product-images/coffee-machine-jura-e8/img1.jpeg?v=old';
  const full = new URL(toCompareMagProductImageUrl(original));
  const variant = new URL(productImageVariantUrl(original, { width: 480, height: 480 }), full.origin);
  assert.equal(full.pathname, '/api/product-images/coffee-machine-jura-e8/img1.jpeg');
  assert.equal(variant.pathname, full.pathname);
  assert.equal(full.searchParams.get('v'), PRODUCT_MEDIA_VERSION);
  assert.equal(variant.searchParams.get('v'), PRODUCT_MEDIA_VERSION);
  assert.equal(variant.searchParams.get('width'), '480');
});

test('image proxy delivers the original binary bytes and bypasses stale upstream caches', async (t) => {
  const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://media.example.invalid';
  t.after(() => { if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL; else process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl; });
  const binary = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x80, 0xfe, 0xff, 0xd9]);
  const calls: Array<{ url: string; options?: RequestInit }> = [];
  t.mock.method(globalThis, 'fetch', async (url: string, options?: RequestInit) => {
    calls.push({ url: String(url), options });
    return new Response(binary, { headers: { 'content-type': 'image/jpeg', 'content-length': String(binary.length) } });
  });
  const response = await GET(new NextRequest('https://www.comparemag.com/api/product-images/jura/image.jpeg'), {
    params: Promise.resolve({ path: ['jura', 'image.jpeg'] }),
  });
  assert.equal(response.status, 200);
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), binary);
  assert.equal(response.headers.get('content-type'), 'image/jpeg');
  assert.doesNotMatch(response.headers.get('cache-control')!, /immutable|31536000/);
  assert.equal(new URL(calls[0].url).searchParams.get('v'), PRODUCT_MEDIA_VERSION);
  assert.equal(calls[0].options?.cache, 'no-store');
});

test('an unavailable Supabase transformation falls back to the versioned original', async (t) => {
  const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://media.example.invalid';
  t.after(() => { if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL; else process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl; });
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    calls.push(String(url));
    return calls.length === 1 ? new Response('Transform unavailable', { status: 400 })
      : new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), { headers: { 'content-type': 'image/png' } });
  });
  const response = await GET(new NextRequest('https://www.comparemag.com/api/product-images/jura/image.png?width=480&height=480'), {
    params: Promise.resolve({ path: ['jura', 'image.png'] }),
  });
  assert.equal(response.status, 200);
  assert.match(calls[0], /\/render\/image\/public\//);
  assert.match(calls[1], /\/object\/public\//);
  assert.ok(calls.every(url => new URL(url).searchParams.get('v') === PRODUCT_MEDIA_VERSION));
});

test('video ranges and HEAD requests preserve media headers', async (t) => {
  const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://media.example.invalid';
  t.after(() => { if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL; else process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl; });
  t.mock.method(globalThis, 'fetch', async (_url: string, options?: RequestInit) => {
    assert.equal(new Headers(options?.headers).get('range'), 'bytes=0-3');
    return new Response(new Uint8Array([0, 1, 2, 3]), {
      status: 206, headers: { 'content-type': 'video/mp4', 'content-length': '4', 'content-range': 'bytes 0-3/100', 'accept-ranges': 'bytes' },
    });
  });
  const response = await HEAD(new NextRequest('https://www.comparemag.com/api/product-images/jura/video.mp4', { headers: { range: 'bytes=0-3' } }), {
    params: Promise.resolve({ path: ['jura', 'video.mp4'] }),
  });
  assert.equal(response.status, 206);
  assert.equal(response.body, null);
  assert.equal(response.headers.get('content-range'), 'bytes 0-3/100');
  assert.equal(response.headers.get('content-length'), '4');
});
