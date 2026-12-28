import dotenv from 'dotenv';

dotenv.config({ path: '.env.local', quiet: true });

const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const headers = { apikey: key, Authorization: `Bearer ${key}` };

async function getJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { ...headers, ...(options.headers || {}) },
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${response.status} ${text.slice(0, 300)}`);
  return { data: text ? JSON.parse(text) : null, headers: response.headers };
}

const openApi = await getJson(`${base}/rest/v1/`);
const tables = [];
for (const path of Object.keys(openApi.data.paths || {}).filter((item) => item !== '/')) {
  const table = path.slice(1);
  try {
    const result = await getJson(`${base}/rest/v1/${encodeURIComponent(table)}?select=*&limit=1`, { headers: { Prefer: 'count=exact' } });
    const range = result.headers.get('content-range');
    tables.push({
      table,
      rowCount: range ? Number(range.split('/')[1]) : null,
      columns: result.data?.[0]
        ? Object.keys(result.data[0])
        : Object.keys(openApi.data.definitions?.[table]?.properties || {}),
    });
  } catch (error) {
    tables.push({ table, error: error.message });
  }
}

const bucketResult = await getJson(`${base}/storage/v1/bucket`);
const storage = [];
for (const bucket of bucketResult.data || []) {
  const prefixes = [''];
  let files = 0;
  let folders = 0;
  let bytes = 0;
  const sample = [];
  while (prefixes.length) {
    const prefix = prefixes.shift();
    let offset = 0;
    while (true) {
      const result = await getJson(`${base}/storage/v1/object/list/${encodeURIComponent(bucket.name)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefix, limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } }),
      });
      if (!Array.isArray(result.data) || result.data.length === 0) break;
      for (const object of result.data) {
        if (object.id) {
          files += 1;
          bytes += Number(object.metadata?.size || 0);
          if (sample.length < 5) sample.push(`${prefix}${object.name}`);
        } else {
          folders += 1;
          prefixes.push(`${prefix}${object.name}/`);
        }
      }
      if (result.data.length < 1000) break;
      offset += result.data.length;
    }
  }
  storage.push({ name: bucket.name, public: bucket.public, files, folders, bytes, sample });
}

const { data: products } = await getJson(`${base}/rest/v1/products?select=id,slug,title,images,reviews,meta&limit=10000`);
const imageHosts = {};
let productImageRefs = 0;
let productsWithImages = 0;
let reviewCount = 0;
let reviewsWithImages = 0;
let reviewImageRefs = 0;
let specificationImageRefs = 0;
const addUrl = (value) => {
  if (typeof value !== 'string' || !value) return;
  try {
    const host = new URL(value).hostname;
    imageHosts[host] = (imageHosts[host] || 0) + 1;
  } catch {
    imageHosts.invalid = (imageHosts.invalid || 0) + 1;
  }
};
for (const product of products || []) {
  const images = Array.isArray(product.images) ? product.images.filter(Boolean) : [];
  if (images.length) productsWithImages += 1;
  productImageRefs += images.length;
  images.forEach(addUrl);
  const reviews = Array.isArray(product.reviews) ? product.reviews : [];
  reviewCount += reviews.length;
  for (const review of reviews) {
    const reviewImages = Array.isArray(review.images) ? review.images.filter(Boolean) : [];
    if (reviewImages.length) reviewsWithImages += 1;
    reviewImageRefs += reviewImages.length;
    reviewImages.forEach(addUrl);
    addUrl(review.avatar);
  }
  const meta = product.meta && typeof product.meta === 'object' ? product.meta : {};
  const specificationImages = Array.isArray(meta.specificationImages) ? meta.specificationImages.filter(Boolean) : [];
  specificationImageRefs += specificationImages.length;
  specificationImages.forEach(addUrl);
}

const orders = [];
for (let offset = 0; ; offset += 1000) {
  const result = await getJson(`${base}/rest/v1/orders?select=*&limit=1000&offset=${offset}`);
  if (!Array.isArray(result.data) || result.data.length === 0) break;
  orders.push(...result.data);
  if (result.data.length < 1000) break;
}
const orderImageFields = {};
for (const order of orders || []) {
  for (const [key, value] of Object.entries(order)) {
    if (typeof value === 'string' && /(image|photo|proof|receipt|attachment)/i.test(key) && value) orderImageFields[key] = (orderImageFields[key] || 0) + 1;
    if (Array.isArray(value) && /(image|photo|proof|receipt|attachment)/i.test(key)) orderImageFields[key] = (orderImageFields[key] || 0) + value.filter(Boolean).length;
  }
}

const { data: sellers } = await getJson(`${base}/rest/v1/sellers?select=id,username,avatar_url,reviews&limit=10000`);
let sellerReviewCount = 0;
let sellerReviewImageRefs = 0;
for (const seller of sellers || []) {
  addUrl(seller.avatar_url);
  const reviews = Array.isArray(seller.reviews) ? seller.reviews : [];
  sellerReviewCount += reviews.length;
  for (const review of reviews) {
    const images = Array.isArray(review.images) ? review.images.filter(Boolean) : [];
    sellerReviewImageRefs += images.length;
    images.forEach(addUrl);
    addUrl(review.avatar);
  }
}

console.log(JSON.stringify({
  project: base,
  apiTables: tables,
  storage,
  products: {
    rows: (products || []).length,
    productsWithImages,
    productImageRefs,
    reviews: reviewCount,
    reviewsWithImages,
    reviewImageRefs,
    sellerReviews: sellerReviewCount,
    sellerReviewImageRefs,
    specificationImageRefs,
    imageHosts,
  },
  orders: { rows: (orders || []).length, imageLikeFields: orderImageFields },
}, null, 2));
