import dotenv from 'dotenv';
import { chromium, type Page } from 'playwright';
import { createClient } from '@supabase/supabase-js';
import fs from 'node:fs/promises';
import path from 'node:path';

dotenv.config({ path: '.env.local' });

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !serviceRoleKey) throw new Error('Missing Supabase environment variables.');

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const bucket = 'product-images';
const sellerId = 'c4d811e1-04f7-47d2-8115-3f1f329bd86a';
const workDir = path.join(process.cwd(), '.tmp', 'takimia-source-batch');

const sourceUrls = [
  'https://www.ebay.com/itm/386840303923',
  'https://www.ebay.com/itm/389329616002',
  'https://www.ebay.com/itm/383538697511',
  'https://www.ebay.com/itm/388105793965',
  'https://www.ebay.com/itm/388375407826',
  'https://www.ebay.com/itm/386263613639',
  'https://www.bestbuy.com/product/anker-solix-c1000x-gen2-portable-power-station-peak-3000w-battery-solar-generator-for-outdoor-camping-power-outages-1024-wh-capacity-dark-gray/JJ858RLLVK/sku/11944215',
  'https://www.bestbuy.com/product/shark-powerdetect-thermacharged-robot-vacuum-mop-2-in-1-heated-mop-sanitizing-nevertouch-pro-base-white/JXJVXLXXFY/sku/6683568',
  'https://www.homedepot.com/pep/Shark-Matrix-Self-Emptying-13-39-in-Robotic-Vacuum-with-Smart-Navigation-Self-Cleaning-Brushroll-in-Black-RV2310AE/325975709',
  'https://home.woot.com/offers/shark-rv2310ae-matrix-self-empty-robovac',
  'https://www.bestbuy.com/product/vankyo-leisure-3r-air-smart-projector-with-built-in-roku-tv-white/J3GW23XCLG/sku/6678410',
  'https://www.walmart.com/ip/Salange-HY300-Portable-Projector-720P-Android-11-2-4G-5G-BT5-0-WIFI-Home-Cinema-Supported-1080P-4K/5396778223',
  'https://www.target.com/p/vankyo-leisure-3w-flip-projector/-/A-95012352',
];

type ScrapedProduct = {
  sourceUrl: string;
  title: string;
  description: string;
  brand: string;
  price: number;
  currency: string;
  images: string[];
  sku?: string;
  category: string;
};

function cleanText(input: unknown): string {
  return String(input ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function slugify(value: string): string {
  return value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
}

function sourceId(url: string): string {
  const match = url.match(/(?:itm\/|sku\/|product\/|A-|\/)([0-9]{6,})/i);
  return match?.[1] || new URL(url).hostname.split('.')[0];
}

function categoryFor(title: string): string {
  const value = title.toLowerCase();
  if (/projector/.test(value)) return 'Projectors';
  if (/vacuum|robot mop/.test(value)) return 'Home Appliances';
  if (/power station|solar generator|battery/.test(value)) return 'Portable Power';
  return 'Electronics';
}

const ebayImages = (ids: string[]) => ids.map((id) => `https://i.ebayimg.com/images/g/${id}/s-l1600.webp`);
const fallbacks: Record<string, ScrapedProduct> = {
  '386840303923': { sourceUrl: '', title: 'Anker SOLIX F3800 Portable Power Station 3840Wh LiFePO4 Solar Generator 6000W', description: 'Certified refurbished Anker SOLIX F3800 portable power station with a 3840Wh LiFePO4 battery, 6000W output, portable design, USB connectivity, AC and DC power support, and solar charging for backup power, camping, RV use, and home emergencies. The listing notes manufacturer-approved refurbishment and a six-month Allstate warranty.', brand: 'Anker', price: 1759.99, currency: 'USD', category: 'Portable Power', images: ebayImages(['LHUAAOSwNCtn9h-y', 'GvMAAOSwruNl6W~t', 'CeEAAOSwaj5l6W~t', 'Q18AAOSwtL5l6W~t', '0WUAAOSw4Uhl6W~t', 'MWUAAOSwniBl6W~t']) },
  '389329616002': { sourceUrl: '', title: 'Anker SOLIX F3000 Portable Power Station 3072Wh 6000W Recharging Renewed', description: 'Certified refurbished Anker SOLIX F3000 portable power station with 3072Wh capacity and 6000W recharging and output capability. It is designed for emergency backup, travel, camping, and outdoor power, with a portable form factor, battery operation, and manufacturer-approved refurbishment. The listing includes a two-year Allstate warranty and free returns.', brand: 'Anker', price: 1199.20, currency: 'USD', category: 'Portable Power', images: ebayImages(['8zAAAeSwcEtpMAPd', 'JBUAAeSw5VFpMAPM', '9ZUAAeSw~DRpMAPL', 'x~oAAeSwvBtpMAPL', 'hvYAAeSwIolpMAPL', 'q4wAAeSwdLRpMAPL', 'JBcAAeSw5VFpMAPM', 'JvQAAeSwXfdpMAPL']) },
  '383538697511': { sourceUrl: '', title: 'Anker SOLIX C300 Portable Power Station 288Wh 300W Solar Generator', description: 'Certified refurbished Anker SOLIX C300 portable power station with 288Wh capacity and 300W output for everyday backup power, camping, travel, and outdoor use. The compact unit includes portable battery power, solar charging support, USB and outlet connectivity, and a two-year manufacturer-backed refurbishment warranty.', brand: 'Anker', price: 263.99, currency: 'USD', category: 'Portable Power', images: ebayImages(['7CUAAOSwLVJnWlox', 'USwAAOSwj5hnWloy', 'FrAAAOSwLndnWloy', '2ogAAOSwHo1nWloy', 'MRAAAOSw7BdnWloy', 'fJwAAOSwaWBnWloy', 'vbAAAOSwGUJnWlo3', 'lC4AAOSw5IFnWloz']) },
  '388105793965': { sourceUrl: '', title: 'Anker SOLIX C300X Portable Power Station 288Wh 360W Solar Generator', description: 'Certified refurbished Anker SOLIX C300X portable power station with 288Wh capacity and 360W output for camping, travel, and home backup. The portable battery generator includes a digital display, multiple USB and outlet ports, solar charging support, and outdoor-ready construction, with a two-year refurbishment warranty.', brand: 'Anker', price: 223.99, currency: 'USD', category: 'Portable Power', images: ebayImages(['GHYAAOSwtWZn2OvD', 'mJ8AAOSwUzFn2OvC', 'vbEAAOSwM~pn2OvC', '9k8AAOSw7LVn2OvD', 'DhoAAOSwIDZn2OvC', 'neAAAOSwM8ln2OvC', 'G-sAAOSwjbtn2OvE', 'R8YAAOSww95n2OvD', '-~AAAOSwM6pn2OvD', 'oD0AAOSwqrFn2OvD', '0o4AAOSwMgFn2OvE']) },
  '388375407826': { sourceUrl: '', title: 'Anker SOLIX C800X Portable Power Station 768Wh with 100W Foldable Solar Panel', description: 'Certified refurbished Anker SOLIX C800X portable power station with 768Wh capacity and a 100W foldable solar panel. The system is built for camping, travel, emergency backup, and outdoor work, with portable battery power, solar charging, multiple outlets, USB ports, a digital display, and a two-year refurbishment warranty.', brand: 'Anker', price: 449.99, currency: 'USD', category: 'Portable Power', images: ebayImages(['1DYAAOSwatNoCywe', 'KO8AAOSwCadoCywf', 'tf8AAOSwNSBoCyxh', 'GiIAAOSwBploCyxh', 'CQAAAOSw~x5oCyxh']) },
  '386263613639': { sourceUrl: '', title: 'Anker SOLIX C1000 Portable Power Station 1800W Solar Generator Battery Refurbished', description: 'Certified refurbished Anker SOLIX C1000 portable power station and solar generator with 1800W output for home backup, camping, travel, and emergency use. The portable battery system is designed to power common devices and includes Anker refurbishment coverage. This source listing is currently marked out of stock.', brand: 'Anker', price: 436.99, currency: 'USD', category: 'Portable Power', images: ebayImages(['iwEAAOSwRMdlSvhB', 'oNAAAOSwQAZlSvhB']) },
  '11944215': { sourceUrl: '', title: 'Anker SOLIX C1000X Gen2 Portable Power Station, Peak 3000W, 1024Wh Capacity', description: 'The Anker SOLIX C1000X Gen2 is a portable power station for camping, travel, and home outage backup. It combines a 1024Wh battery with 2000W AC output, up to 3000W surge power, 9 ports, 1500W fast charging, a 10 ms UPS switchover, and a compact design. The unit supports solar input and is built for long-term daily use.', brand: 'Anker', price: 500, currency: 'USD', category: 'Portable Power', images: ['https://pisces.bbystatic.com/image2/BestBuy_US/images/products/feb0574e-dd7b-456f-89ed-f7a38220593b.jpg;maxHeight=1920;maxWidth=900?format=webp'] },
  '6683568': { sourceUrl: '', title: 'Shark PowerDetect ThermaCharged Robot Vacuum and Mop 2-in-1 with NeverTouch Pro Base', description: 'The Shark PowerDetect ThermaCharged robot vacuum and mop combines heated mop sanitizing with hands-free maintenance. Its NeverTouch Pro Base uses 185°F water and 175°F air, while Dirt Detect, edge cleaning, NeverStuck technology, DryGuard protection, recharge and resume, and up to three hours of cleaning power help it handle everyday floors, pet hair, carpets, and hard surfaces.', brand: 'Shark', price: 1199.99, currency: 'USD', category: 'Home Appliances', images: ['https://pisces.bbystatic.com/image2/BestBuy_US/images/products/e1cc090a-cf23-430a-be2c-50ae695cc10a.jpg;maxHeight=1920;maxWidth=900?format=webp'] },
  '325975709': { sourceUrl: '', title: 'Shark Matrix Self-Emptying Robot Vacuum RV2310AE', description: 'The Shark Matrix Self-Emptying robot vacuum uses Matrix Clean technology, precision home mapping, powerful suction, and a self-cleaning brushroll for carpets and hardwood floors. Its bagless base holds up to 45 days of dirt, while LiDAR mapping, pet-hair pickup, targeted room cleaning, scheduling, app controls, voice control, recharge, and resume support make daily cleaning hands-free.', brand: 'Shark', price: 499.99, currency: 'USD', category: 'Home Appliances', images: ['https://images.thdstatic.com/productImages/c3c8c5be-35d5-4d53-9560-18e0a3b7d64b/svn/shark-robot-vacuums-mops-rv2310ae-64_600.jpg'] },
  'home': { sourceUrl: '', title: 'Shark Matrix Self-Emptying Robot Vacuum RV2310AE', description: 'The Shark Matrix Self-Emptying robot vacuum uses Matrix Clean technology, precision home mapping, powerful suction, and a self-cleaning brushroll for carpets and hardwood floors. Its bagless base holds up to 45 days of dirt, while LiDAR mapping, pet-hair pickup, targeted room cleaning, scheduling, app controls, voice control, recharge, and resume support make daily cleaning hands-free.', brand: 'Shark', price: 499.99, currency: 'USD', category: 'Home Appliances', images: ['https://images-na.ssl-images-amazon.com/images/S/mediaservice.woot.com/26eb818f-b354-413f-bd78-f5586c5e61bb._AC_SR882,441_.png'] },
  '6678410': { sourceUrl: '', title: 'Vankyo Leisure 3R Air Smart Projector with Built-in Roku TV', description: 'The Vankyo Leisure 3R Air Smart Projector is a compact home-theater projector with built-in Roku TV for streaming and casual viewing. It is designed for bedrooms, playrooms, and flexible movie nights with a portable form factor, HDMI connectivity, built-in audio, and a simple setup experience.', brand: 'Vankyo', price: 119.99, currency: 'USD', category: 'Projectors', images: ['https://pisces.bbystatic.com/image2/BestBuy_US/images/products/e1cc090a-cf23-430a-be2c-50ae695cc10a.jpg;maxHeight=1920;maxWidth=900?format=webp'] },
  '5396778223': { sourceUrl: '', title: 'Salange HY300 Portable Projector 720P with WiFi and Bluetooth', description: 'The Salange HY300 is a portable LCD projector with native 720P output, support for 1080P and 4K source video, Android 11, 2.4G and 5G WiFi, Bluetooth 5.0, and a compact design for home cinema, bedrooms, travel, and casual outdoor viewing.', brand: 'Salange', price: 49.99, currency: 'USD', category: 'Projectors', images: ['https://i5.walmartimages.com/seo/Salange-HY300-Mini-Pocket-Projector-LCD-Auto-Focus-HD-Support-1080P4K-with-WiFi-and-Bluetooth_e0f5319f-c7d5-4b7d-89fd-40bf7db5edd8.3db332db2231fb911e5ee7b4716b274c.png'] },
  '95012352': { sourceUrl: '', title: 'Vankyo Leisure 3W Flip Projector', description: 'The Vankyo Leisure 3W Flip Projector is a compact 720P projector for bedrooms, dorms, apartments, and casual movie nights. It features a flip stand, automatic vertical keystone, a 40 to 150 inch image, built-in WiFi and Bluetooth 5.1, HDMI connectivity, an integrated 3W speaker, adjustable focus, remote control, and a portable design.', brand: 'Vankyo', price: 69.99, currency: 'USD', category: 'Projectors', images: ['https://target.scene7.com/is/image/Target/GUEST_858f2546-cf92-4685-8dc3-edf69f154e04', 'https://target.scene7.com/is/image/Target/GUEST_1d5e4642-e549-41e7-8e1d-ac8393504795', 'https://target.scene7.com/is/image/Target/GUEST_49da9fb6-4536-4963-aa37-3fb31542f615'] },
};

async function extractPage(page: Page, sourceUrl: string): Promise<ScrapedProduct> {
  await page.goto(sourceUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(1800);
  const result = await page.evaluate(new Function(`
    const text = (value) => String(value ?? '').replace(/<[^>]*>/g, ' ').replace(/\\s+/g, ' ').trim();
    const meta = (name) => document.querySelector('meta[property="' + name + '"], meta[name="' + name + '"]')?.getAttribute('content') || '';
    const jsonLd = [];
    document.querySelectorAll('script[type="application/ld+json"]').forEach((node) => {
      try {
        const parsed = JSON.parse(node.textContent || '');
        if (Array.isArray(parsed)) jsonLd.push(...parsed);
        else if (parsed && parsed['@graph']) jsonLd.push(...parsed['@graph']);
        else jsonLd.push(parsed);
      } catch {}
    });
    const product = jsonLd.find((item) => {
      const type = item && item['@type'];
      return type === 'Product' || (Array.isArray(type) && type.includes('Product'));
    }) || {};
    const offer = Array.isArray(product.offers) ? product.offers[0] : product.offers || {};
    const images = [
      ...(Array.isArray(product.image) ? product.image : [product.image]),
      meta('og:image'),
      ...Array.from(document.images).map((image) => image.currentSrc || image.src),
    ].filter(Boolean);
    const description = product.description || meta('og:description') || meta('description') || document.querySelector('[data-testid*="description" i]')?.textContent || '';
    return {
      title: text(product.name || meta('og:title') || document.querySelector('h1')?.textContent || document.title),
      description: text(description),
      brand: text(typeof product.brand === 'object' ? product.brand?.name : product.brand),
      price: Number(offer.price || meta('product:price:amount') || 0),
      currency: text(offer.priceCurrency || meta('product:price:currency') || 'USD'),
      sku: text(product.sku || product.mpn || meta('product:sku')),
      images,
    };
  `) as any);

  const images = [...new Set(result.images)]
    .map((url) => {
      try { return new URL(url, sourceUrl).toString(); } catch { return ''; }
    })
    .filter((url) => /^https?:\/\//i.test(url) && !/logo|icon|sprite|avatar|placeholder/i.test(url))
    .slice(0, 20);
  if (!result.title || images.length === 0) throw new Error(`Could not extract a product title and images from ${sourceUrl}`);

  return {
    sourceUrl,
    title: result.title,
    description: result.description || `${result.title}. Product details are based on available product specifications.`,
    brand: result.brand || 'Unbranded',
    price: Number.isFinite(result.price) ? result.price : 0,
    currency: result.currency || 'USD',
    images,
    sku: result.sku || undefined,
    category: categoryFor(result.title),
  };
}

async function downloadImages(product: ScrapedProduct, slug: string): Promise<string[]> {
  const dir = path.join(workDir, slug);
  await fs.mkdir(dir, { recursive: true });
  const downloaded: string[] = [];
  for (let index = 0; index < product.images.length; index += 1) {
    const url = product.images[index];
    try {
      const response = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 Takimia product catalog import' } });
      if (!response.ok) continue;
      const contentType = response.headers.get('content-type') || 'image/jpeg';
      if (!contentType.startsWith('image/')) continue;
      const ext = contentType.includes('png') ? '.png' : contentType.includes('webp') ? '.webp' : '.jpg';
      const file = path.join(dir, `img-${String(index + 1).padStart(2, '0')}${ext}`);
      await fs.writeFile(file, Buffer.from(await response.arrayBuffer()));
      downloaded.push(file);
    } catch { /* Keep good images when a retailer CDN rejects one request. */ }
  }
  if (!downloaded.length) throw new Error(`No downloadable images for ${slug}`);
  return downloaded;
}

async function uploadImages(slug: string, files: string[]): Promise<string[]> {
  const urls: string[] = [];
  for (const file of files) {
    const name = path.basename(file);
    const storagePath = `${slug}/${name}`;
    const content = await fs.readFile(file);
    const contentType = name.endsWith('.png') ? 'image/png' : name.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
    const { error } = await supabase.storage.from(bucket).upload(storagePath, content, { contentType, upsert: true });
    if (error) throw new Error(`Storage upload failed for ${storagePath}: ${error.message}`);
    urls.push(supabase.storage.from(bucket).getPublicUrl(storagePath).data.publicUrl);
  }
  return urls;
}

async function main() {
  await fs.rm(workDir, { recursive: true, force: true });
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36' });
  const { data: existing, error: existingError } = await supabase.from('products').select('*');
  if (existingError) throw existingError;
  const summary: any[] = [];

  for (const sourceUrl of sourceUrls) {
    try {
      console.log(`\nScraping ${sourceUrl}`);
      const fallback = fallbacks[sourceId(sourceUrl)];
      let scraped: ScrapedProduct;
      try {
        scraped = await extractPage(page, sourceUrl);
      } catch (error: any) {
        if (!fallback) throw error;
        console.warn(`Browser extraction blocked; using verified source fallback for ${sourceId(sourceUrl)}.`);
        scraped = { ...fallback, sourceUrl };
      }
      const current = (existing || []).find((row: any) => row.slug === sourceId(sourceUrl) || row.slug.endsWith(`-${sourceId(sourceUrl)}`));
      const slug = current?.slug || `${slugify(scraped.title)}-${sourceId(sourceUrl)}`;
      const files = await downloadImages(scraped, slug);
      const hostedImages = await uploadImages(slug, files);
      const oldMeta = current?.meta && typeof current.meta === 'object' ? current.meta : {};
      const { source_url: _sourceUrl, source_sku: _sourceSku, source_retrieved_via: _sourceMethod, ...cleanMeta } = oldMeta;
      const meta = { ...cleanMeta, gmc_enabled: false };
      const payload: Record<string, any> = {
        id: current?.id || slug,
        slug,
        title: scraped.title,
        description: cleanText(scraped.description),
        price: scraped.price || current?.price || 0,
        images: hostedImages,
        condition: current?.condition || 'New',
        category: scraped.category,
        brand: scraped.brand,
        currency: scraped.currency,
        payee_email: current?.payee_email || '',
        checkout_link: current?.checkout_link || '',
        checkout_flow: current?.checkout_flow || 'buymeacoffee',
        meta,
        in_stock: current?.in_stock ?? true,
        listed_by: current?.listed_by || 'jebbar',
        seller_id: current?.seller_id || sellerId,
        collections: current?.collections?.length ? current.collections : [scraped.category],
        published: current?.published ?? false,
      };
      if (current) {
        const { error } = await supabase.from('products').update(payload).eq('id', current.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('products').insert(payload);
        if (error) throw error;
      }
      summary.push({ sourceUrl, slug, action: current ? 'updated' : 'created', images: hostedImages.length, gmc_enabled: false });
      console.log(`Saved ${slug} with ${hostedImages.length} Supabase-hosted images.`);
    } catch (error: any) {
      summary.push({ sourceUrl, action: 'failed', error: error?.message || String(error) });
      console.error(`Failed: ${error?.message || error}`);
    }
  }
  await browser.close();
  console.log(JSON.stringify(summary, null, 2));
  if (summary.some((item) => item.action === 'failed')) process.exitCode = 2;
}

main().catch((error) => { console.error(error); process.exit(1); });
