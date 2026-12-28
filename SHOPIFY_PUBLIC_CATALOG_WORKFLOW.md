# Shopify CSV Import and Public Variant Sync

This is the no-Shopify-App workflow for connecting Takimia products to `takimia.myshopify.com`.

The workflow is:

1. Export products from a store as a Shopify-compatible CSV.
2. Import the CSV into the target Shopify store.
3. Wait for Shopify to publish the products.
4. Read the public Shopify catalog from `/products.json`.
5. Match the Shopify products to the store's Supabase products.
6. Save the Shopify variant IDs in Supabase.

No Shopify app, OAuth flow, Admin API token, or Playwright browser session is required.

## 1. Export the products

For Takimia, sign in to the admin dashboard and use the Shopify CSV export action on the Products page. The export endpoint is:

```text
/api/shopify/export-csv
```

The downloaded file is a Shopify product import CSV. It includes product handles, titles, descriptions, prices, inventory settings, SKUs, and image URLs.

The image URLs must be publicly reachable. For Takimia, product images should use Takimia URLs such as:

```text
https://takimia.com/api/product-images/...
```

Do not use private Supabase storage URLs in the CSV.

## 2. Import the CSV into Shopify

In the target Shopify admin:

1. Open Products.
2. Choose Import.
3. Upload the exported CSV.
4. Review the preview.
5. Confirm the import.

Shopify creates the product and variant records during import. The Shopify variant IDs are not supplied by Takimia's CSV and should not be invented manually.

After import, confirm that the products are active and visible on the storefront. Allow a short time for the storefront catalog to update.

## 3. Confirm the public catalog

Open the target storefront catalog endpoint:

```text
https://takimia.myshopify.com/products.json?limit=250
```

A successful response contains products with this shape:

```json
{
  "products": [
    {
      "id": "<Shopify product ID>",
      "handle": "30-inch-mini-rider-bagger",
      "variants": [
        {
          "id": 61275196850510,
          "title": "Default Title"
        }
      ]
    }
  ]
}
```

The `variants[].id` value is the ID needed by Takimia checkout.

## 4. Configure the public storefront domain

In Takimia `.env.local`, set the current public Shopify storefront domain:

```env
SHOPIFY_PUBLIC_STORE_DOMAIN=takimia.myshopify.com
SHOPIFY_STORE_DOMAIN=takimia.myshopify.com
```

This file is local configuration and must not be committed. Product metadata stores
the verified checkout domain, so deployed checkout does not depend on a different
server environment default. Never copy variant IDs between Shopify stores.

## 5. Run the sync

From the Takimia project directory:

```powershell
npm run shopify:sync-public-variants
```

Preview without changing Supabase:

```powershell
npm run shopify:sync-public-variants -- --store=takimia.myshopify.com --dry-run
```

To extract the IDs from every individual product page's HTML instead of the
catalog JSON, use the page-source mode:

```powershell
npm run shopify:sync-public-variants -- --store=takimia.myshopify.com --source=pages
```

This mode requires the offer variant ID in JSON-LD to match the hidden
add-to-cart form's variant ID. It also verifies the page canonical, product ID,
price, and currency. All pages must pass before any database update. The local
`shopify-page-source-mapping-*.json` report records each page URL and both IDs;
Supabase records `shopify_sync_source=product-page-source` and the source URL.

The script reads:

- Takimia products from Supabase.
- Shopify products from the public `/products.json` endpoint.
- The unique Shopify variant for each matched product. Ambiguous products or
  multi-variant products require an explicit mapping instead of guessing.

It matches by:

1. Exact product handle.
2. Exact normalized product title when the handles differ.

Before writing, it verifies that every Takimia product has one unique match with
the same price and currency. Any mismatch stops the whole run before changes.
A verified local JSON snapshot is saved in `data/shopify-checkout-before-*.json`
before the first update, preserving existing links, metadata, and checkout flows.

For each match, it writes these fields into the product `meta` JSON:

```text
shopify_variant_id
shopify_variant_gid
shopify_product_id
shopify_store_domain
shopify_handle
shopify_synced_at
shopify_sync_source
```

It also sets the product checkout flow to `shopify`, stores its cart permalink in
`checkout_link`, replaces the active link array with that permalink, and disables
the old Buy Me a Coffee rotation. Other metadata, prices, and stock flags remain
unchanged. Conditional updates refuse to overwrite concurrent admin changes.

## 6. Verify the result

The sync output should report:

```text
"updated": 155
"unmatched": 0
```

Verify one product directly with the public endpoint:

```text
https://takimia.myshopify.com/products/30-inch-mini-rider-bagger.js
```

The 30-Inch Mini Rider Bagger variant ID verified on 2026-10-19 is:

```text
61275196850510
```

A direct cart test is:

```text
https://takimia.myshopify.com/cart/61275196850510:1
```

## 7. Repeat for another store

For another store, repeat the same process:

1. Export that store's products as a Shopify CSV.
2. Import the CSV into the target Shopify storefront.
3. Set `SHOPIFY_PUBLIC_STORE_DOMAIN` to that storefront's public domain.
4. Run `npm run shopify:sync-public-variants` from the corresponding codebase.
5. Confirm that every expected product has a non-empty `meta.shopify_variant_id`.

## Important limitations

- The public catalog must be enabled and reachable.
- A valid variant ID does not guarantee that checkout can accept the item.
  Review `shopifyUnavailable` in the sync output and the mapping report. Shopify
  must make the items available to the applicable sales channel, inventory
  location, and buyer market. The sync never invents inventory or changes stock.
- Product titles or handles must remain stable enough to match correctly.
- Products with multiple variants are rejected until the correct variant is selected explicitly.
- The CSV import should be completed before running the sync.
- If `/products.json` is blocked or unavailable, use a browser-based fallback such as Playwright to load each public product page and extract its variant data.
