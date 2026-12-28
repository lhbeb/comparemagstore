# Legacy non-coffee review-product backup

These review-only fixtures were removed from the public catalog on 2026-11-29 while Takimia is restricted to coffee machines and coffee equipment. They are retained here for possible future restoration; they are not imported, linked, or rendered by the storefront.

| Slug | Product | Category | Brand | Previous review count |
| --- | --- | --- | --- | ---: |
| `canon-powershot-g7x-mark-iii` | Canon PowerShot G7 X Mark III Digital Camera | Cameras | Canon | 156 |
| `nvidia-geforce-rtx-5060-8gb` | NVIDIA GeForce RTX 5060 8GB Graphics Card | Computer Components | NVIDIA | 89 |
| `ninja-creami-deluxe-ice-cream-slushie-maker` | Ninja CREAMi Deluxe Ice Cream & Slushie Maker | Kitchen Appliances | Ninja | 234 |

The live seller/product database is protected at read time by the coffee-only review filters in `src/lib/supabase/products.ts` and `src/lib/supabase/sellers.ts`. The old rows remain recoverable in the database until the paused Supabase project accepts the corresponding draft/GMC update.
