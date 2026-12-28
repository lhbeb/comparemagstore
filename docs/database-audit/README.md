# Takimia Supabase database and storage audit

Audit date: 2026-10-13  
Project reference: `uozcmaheslvjrwfxfzip`

This map was built from the live Supabase REST schema, service-role row counts, anonymous-access checks, Auth Admin API, Storage API, application queries, and the repository migrations. No customer rows, credentials, password hashes, checkout links, or secret values are included in the artifacts.

## Audit artifacts

- `takimia-live-schema-map-2026-10-13.json` contains every live public table and column exposed by PostgREST, row counts, anonymous visibility, detected keys, exposed RPC signatures, sanitized distributions, relationship checks, and bucket configuration.
- `takimia-storage-inventory-2026-10-13.csv` contains all 1,616 live storage objects with path, MIME type, size, timestamps, and whether live database data references the object.
- `database/audits/read-only-structure-audit.sql` is a SELECT-only SQL audit for exact PostgreSQL metadata that the REST APIs do not expose, including policies, grants, indexes, triggers, sequences, extensions, and routine definitions.

## Live topology

```mermaid
erDiagram
  sellers ||..o{ products : "seller_id (value-valid, FK missing)"
  products ||--o{ checkout_link_rotation_counters : "slug / product_slug"
  products ||..o{ orders : "slug / product_slug (no FK)"
  admin_roles ||--o{ admin_audit_log : "admin_id"
  admin_roles ||--o{ admin_roles : "created_by"
```

The live project exposes 12 tables and 3 RPC functions in `public`. No custom view is exposed. Supabase Auth contains zero users; this application uses its own `admin_roles` table and password/session logic. Supabase-managed `auth` and `storage` schemas also exist, but their internal tables are not exposed through the public REST schema.

## Public tables

| Table | Columns | Live rows | Rows visible with anon key | Purpose |
|---|---:|---:|---:|---|
| `admin_audit_log` | 11 | 20 | 0 | Administrative action history |
| `admin_permissions` | 7 | 32 | 0 | Permission catalog and minimum role |
| `admin_roles` | 10 | 2 | 0 | Custom administrator accounts and password hashes |
| `brands` | 4 | 0 | 0 | Optional normalized brand lookup; currently unused |
| `categories` | 5 | 0 | 0 | Optional normalized category lookup; currently unused |
| `checkout_link_rotation_counters` | 3 | 21 | 0 | Atomic checkout-link rotation counter per product |
| `error_logs` | 13 | 42,907 at snapshot | 0 | Client/runtime error ingestion and resolution state |
| `orders` | 36 | 241 | **241** | Checkout, customer, shipping, email, conversion, payment, and payout state |
| `payment_settings` | 10 | 1 | 0 | Encrypted-at-rest application payment credentials/configuration |
| `products` | 26 | 150 | **150** | Catalog, content, checkout, seller, stock, publishing, and metadata |
| `sellers` | 10 | 3 | 3 | Seller profiles and reviews |
| `site_settings` | 4 | 1 | 0 | Database-backed feature flags |

The JSON map records every column's type, required status, primary-key marker, and foreign-key marker. Sensitive column values were intentionally excluded.

## Verified relationships and constraints

- `checkout_link_rotation_counters.product_slug -> products.slug` is a live foreign key with cascade delete.
- `admin_audit_log.admin_id -> admin_roles.id` is a live foreign key with set-null delete.
- `admin_roles.created_by -> admin_roles.id` is a live self-reference.
- `products.seller_id` currently resolves for every product, but **there is no live foreign key** to `sellers.id`. PostgREST returned `PGRST200` when asked to embed the relationship.
- `orders.product_slug` is plain text and has no foreign key to `products.slug`, allowing historical orders to survive product deletion but also allowing invalid product slugs.
- The repository intends `products.slug`, seller usernames, permission keys, provider names, and Stripe Checkout session IDs to be unique. Exact live index/constraint definitions require the included read-only SQL report because PostgREST does not expose PostgreSQL catalogs.

## Exposed RPC functions

| Function | Arguments | Use |
|---|---|---|
| `claim_checkout_link_rotation_index` | `p_product_slug text` | Atomically claims the next checkout link index |
| `check_admin_permission` | `p_admin_email text`, `p_permission_key text` | Resolves custom admin role permissions |
| `log_admin_action` | admin email, action, optional resource/details/request fields | Writes an admin audit entry |

Repository migrations also define trigger-only functions for `updated_at` maintenance and published-state synchronization. They are not exposed as REST RPC endpoints.

## Storage map

There is one bucket:

| Bucket | Public | Objects | Size | Referenced | Candidate unreferenced |
|---|---:|---:|---:|---:|---:|
| `product-images` | Yes | 1,616 | 379,092,253 bytes (361.5 MiB) | 1,125 | 491 |

Bucket limits and formats:

- Maximum object size: 52,428,800 bytes (50 MiB).
- Allowed: JPEG, PNG, WebP, JPG alias, GIF, AVIF, and MP4.
- Actual inventory: 887 JPEG, 521 WebP, 184 PNG, 23 AVIF, and 1 GIF. No MP4 object currently exists.
- The bucket has 223 top-level prefixes. Of those, 138 exactly match a current product slug; other prefixes cover review images, seller images, older product aliases, and renamed products.
- All 1,125 database-referenced objects exist. No broken Supabase object reference was found.
- The 491 objects without a reference in current product images, embedded product reviews, seller profiles/reviews, or stored order payloads are cleanup candidates only. Some may be deliberately retained historical assets and must be reviewed before deletion.

The CSV inventory is the complete object-level map; no files were changed or deleted during this audit.

## Live data profile

### Products

- 150 products, all using `USD` and `buymeacoffee` checkout.
- 135 in stock and 15 sold out.
- 70 published and 80 unpublished.
- 123 have GMC enabled, 26 disabled, and 1 has no GMC flag.
- Every product has images, metadata, and a seller ID. Every current seller ID resolves to one of the 3 seller rows.
- All 150 rows, including all 80 unpublished rows, are readable with the anonymous key because the product SELECT policy is unrestricted.
- Category data is stored as free text while the `categories` table is empty. The live data contains capitalization, whitespace, and naming variants such as `Lawn Mowers`, `lawn mowers`, `Gaming Consoles`, `Video Game Consoles`, and values with leading spaces. The `brands` table is also empty while `products.brand` remains free text.

### Orders

- 241 rows: 231 `completed`, 10 `pending_payment`.
- 236 Buy Me a Coffee orders and 5 Stripe orders.
- 26 converted and 215 not converted, which does not align directly with the 231 `completed` statuses.
- All 241 payout statuses are `pending`.
- 236 have email sent and 5 do not.
- **Every order is readable with the anonymous key.** The exposed columns include customer name, email, phone, full shipping address, full order JSON, payment identifiers, and email/payment error fields.

### Administration and payment

- 2 active admins, both `SUPER_ADMIN`.
- 32 permission definitions.
- 20 audit-log entries.
- Supabase Auth has 0 users. Authentication is custom and backed by `admin_roles`.
- One Stripe payment configuration exists and is active, but its mode is `test`; all current products use Buy Me a Coffee checkout.
- One site flag exists: `clearance_banner_enabled = true`.

### Error log

- The snapshot contained 42,907 rows, all unresolved and all typed `client`.
- The count is actively increasing. Separate rate checks found 8,885 entries in the prior 24 hours and 576 in the prior hour.
- In the latest 500-row sample, 495 entries were `Cannot read properties of undefined (reading 'M_ID')` on `/admin/orders`.
- The remaining sampled errors were DOM `removeChild` failures and React hydration error 418 on search/product pages.
- The error table began receiving rows on 2026-09-03. Without retention or deduplication, this is an unbounded operational table.

## Security and integrity findings

### Critical: anonymous order disclosure

The live anonymous key can select every row and every exposed column from `orders`. The repository policy called `Admin read access for orders` uses `USING (true)` without restricting the role, so its name does not match its behavior. This exposes customer and payment-related data through the public REST API.

### High: missing checkout lead table

`src/app/api/checkout/email-capture/route.ts` and the shipping-email flow query `checkout_email_leads`, and migration `20261006_checkout_email_leads.sql` defines it. The table is absent from the live REST schema. Email capture attempts will fail until that migration is applied and the PostgREST schema cache reloads.

### High: runaway error ingestion

The public can insert error logs, and the current `/admin/orders` client error is producing hundreds of duplicate entries per hour. This creates cost, noise, and denial-of-service risk unless ingestion is rate-limited/deduplicated and old rows are retained for a bounded period.

### Medium: unpublished catalog rows are public

Anonymous callers can read all 150 products, including 80 marked unpublished. This exposes draft product content, checkout links, payee email fields, and internal metadata. Public catalog access should normally be restricted to rows where `published = true` unless draft access is intentional.

### Medium: seller relationship is not enforced

All current `products.seller_id` values are valid, but the live foreign key is missing. This likely happened because a migration used `ADD COLUMN IF NOT EXISTS ... REFERENCES`; PostgreSQL skipped the whole clause when the column already existed, so it never added the constraint.

### Medium: custom authentication is detached from Supabase Auth

There are no Supabase Auth users. The custom `admin_roles` table stores password hashes in the public schema and application code performs custom session handling. Anonymous access is blocked in the current checks, but this design needs strict service-role isolation, secure password hashing, session rotation, and audit coverage.

### Medium: catalog normalization drift

The normalized `categories` and `brands` tables contain no rows, while product strings are inconsistent. This weakens filtering, GMC mapping, reporting, and foreign-key integrity.

### Low: storage accumulation

491 public objects are not referenced by current live data. They occupy part of the 361.5 MiB bucket and may be historical or abandoned imports. The inventory provides a review list before any cleanup.

## Repository-to-production drift

- `checkout_email_leads` exists in a migration and is used by application routes, but is not live.
- `products.seller_id` is intended to reference `sellers.id`, but the live FK is absent.
- The consolidated migration predates the later `stripe-hosted` checkout-flow migration and the later `site_settings` and checkout-lead migrations. It is not a complete description of the current intended schema despite its filename.
- `site_settings` is live, but the admin page still contains fallback copy instructing an operator to run its migration when the table is unavailable.
- The code uses application configuration for catalog categories rather than the empty database lookup tables.

## Recommended repair order

1. Replace the anonymous order SELECT policy with service-role/admin-only access immediately, then verify the anon count becomes zero.
2. Fix the `/admin/orders` `M_ID` client error; add server-side rate limiting/deduplication and a retention policy for `error_logs`.
3. Apply and verify `20261006_checkout_email_leads.sql` because production code already depends on it.
4. Add the missing `products.seller_id -> sellers.id` foreign key after running the included orphan check.
5. Restrict anonymous product reads to `published = true` if drafts should remain private.
6. Normalize product category and brand values, then either populate and enforce the lookup tables or remove the unused tables.
7. Review the 491 unreferenced storage objects from the CSV before deleting any object.
8. Run `database/audits/read-only-structure-audit.sql` in the Supabase SQL editor and archive its results to confirm the exact live policies, grants, indexes, triggers, extensions, and sequences.

## Audit boundary

The service-role key provides complete data access through Supabase REST, Auth Admin, and Storage APIs but does not expose PostgreSQL system catalogs. Therefore table/column/relationship facts and API-visible access were verified live; exact catalog-only metadata is captured as repository evidence and can be verified without mutation using the included SQL audit. No database or storage mutation was performed.
