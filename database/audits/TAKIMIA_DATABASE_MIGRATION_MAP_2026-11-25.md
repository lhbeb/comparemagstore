# Takimia database migration map — 2026-11-25

## SQL supplied by the user

The supplied consolidated SQL is byte-for-byte the same as
[`full-current-schema-2026-11-25.sql`](../migrations/full-current-schema-2026-11-25.sql)
(SHA-256 `15FC0C...B8B13`, 1,645 lines). It defines the schema, functions,
triggers, indexes, row-level security, and checkout integration objects. Its
header explicitly says it does not copy live table rows, Auth users, Storage
objects, or Vault/cron secrets.

## Current source inventory

Source public API schema snapshot:
[`takimia-live-public-openapi-2026-11-25.json`](takimia-live-public-openapi-2026-11-25.json)

There are 20 public REST tables, totaling 117,965 rows at inspection time.
The source has no Supabase Auth users. The public `product-images` bucket has
1,021 objects, approximately 213,980,402 bytes (about 0.20 GiB). Two private
Make handoff tables exist in `takimia_make`; they are schema objects, not part
of the public REST inventory.

| Table | Source rows |
|---|---:|
| `admin_audit_log` | 101 |
| `admin_permissions` | 32 |
| `admin_roles` | 3 |
| `api_rate_limits` | 1,388 |
| `brands` | 0 |
| `categories` | 0 |
| `checkout_email_leads` | 1,052 |
| `checkout_link_rotation_counters` | 85 |
| `error_logs` | 112,580 |
| `orders` | 2,535 |
| `payment_settings` | 2 |
| `products` | 162 |
| `sellers` | 5 |
| `site_settings` | 1 |
| `square_account_links` | 1 |
| `square_checkout_settings` | 1 |
| `square_credentials` | 2 |
| `stripe_account_links` | 3 |
| `stripe_reconciliation_state` | 0 |
| `stripe_webhook_events` | 13 |

## Destination check and completed copy

The destination exposes the same 20 table definitions and already has the
public `product-images` bucket. Its seeded `square_checkout_settings` row is
the only row present among the tables currently readable through the API.
Several baseline tables, including `products`, `orders`, `admin_roles`, and
`payment_settings`, return PostgreSQL `42501` permission errors even when
accessed with the destination service-role key. The consolidated SQL grants
that role on newer tables but omitted broad grants on older tables. The user
ran the destination-grants SQL below, after which all table counts became
readable.

Run [`20261125_destination_service_role_grants.sql`](../migrations/20261125_destination_service_role_grants.sql)
in the destination project's SQL Editor. This grants the trusted server-side
`service_role` access to the destination public schema and repairs the order
number sequence. It does not broaden `anon` or `authenticated` grants or turn
off RLS.

## Data and object migration result

The prepared script
[`migrate-takimia-database-to-target.ts`](../../scripts/migrate-takimia-database-to-target.ts)
copies all 20 public tables in foreign-key-safe order, preserves IDs, copies
the 1,021 `product-images` objects, and rewrites product-image URLs to the
new project's Storage host. It re-encrypts Stripe and Square account-history
secrets using the destination project's service-role key, since the app derives
the encryption key from that key. Plaintext payment credentials remain only
in process memory and are copied as the corresponding database records.

The migration completed and was verified against the live source:

- All 20 public table counts matched at final verification: 117,980 rows.
- All 1,130 product image object paths matched exactly; total object bytes
  matched at 231,805,787 bytes, and SHA-256 hashes matched for all 1,130
  downloaded source/target object pairs.
- Product image URLs now reference the new project's Storage host; 775 such
  product image URLs were found and none still pointed to the source host.
- All 62 product/seller review entries were copied. Of 59 review-image fields,
  14 were blank, 36 unique reachable image files (6,254,015 bytes) were copied
  into `product-images/review-images/`, and their review references were
  updated to the destination bucket. SHA-256 checks matched all 36 copied
  review images. Nine nonblank image references on `takimia.com` returned HTTP
  502 during repeated fetches; no local copies were found. Those nine review
  references remain as source-domain URLs and need the originals or a working
  source endpoint to migrate their binaries.
- Stripe account-history secrets (3 rows), Square access-token histories (1
  row), and the Square webhook signature secret decrypted successfully with
  the destination-derived encryption key and matched the source values.
- Source Supabase Auth user count was zero.

The script used the target URL and service-role key only in the process
environment and printed counts only. It can be rerun safely if a final delta
sync is needed while the source remains live:

```powershell
$env:TARGET_SUPABASE_URL = 'https://<new-project-ref>.supabase.co'
$env:TARGET_SUPABASE_SERVICE_ROLE_KEY = '<new-project-service-role-key>'
npx tsx scripts/migrate-takimia-database-to-target.ts
Remove-Item Env:TARGET_SUPABASE_URL
Remove-Item Env:TARGET_SUPABASE_SERVICE_ROLE_KEY
```

The destination order-number sequence still needs a final reset **after** the
data import. Run
[`20261125_post_data_order_sequence_reset.sql`](../migrations/20261125_post_data_order_sequence_reset.sql)
in the destination SQL Editor. It will set the sequence to the imported
maximum (`9881`) so the next generated order number is `9882`.

## Out-of-band Supabase items

- Auth users: source inspection found zero; the migration script stops if this
  changes so password identities are not silently omitted.
- Storage: included by the script above.
- Vault secrets and `pg_cron` jobs: not included in SQL schema or service-role
  data API. Their source inventory and any required destination recreation
  remain a separate cutover item; only secret names (never values) belong in
  the inventory.
- Project-level API keys, SMTP settings, Auth settings, Edge Functions, and
  Realtime configuration are project settings, not Postgres rows. Review and
  recreate them separately during cutover.
- Deploy application code configured for the new Supabase URL/anon key/service
  key only after data and project settings are verified.
