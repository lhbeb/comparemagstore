# Takimia GMC Product Risk Audit

Audit date: 2026-11-29 (Africa/Casablanca)

## Scope

- Source audited: the live Takimia Google feed at `https://takimia.com/api/feed/google`.
- Products currently submitted by the feed: **124**.
- Feed rule in code: `meta.gmc_enabled === true`, published, valid title/slug/image, positive price, and currency.
- This is a GMC enforcement-risk assessment. “High risk” does not prove a product is counterfeit; it identifies products whose branded/model-specific presentation is most likely to trigger brand-authorization or counterfeit notices.

## Classification

### High GMC/counterfeit-enforcement risk: 124 products disabled in this cleanup

All currently submitted products with a named brand, trademark, branded model number, or brand-sensitive electronics/product line were placed in this group. The main groups are:

- Sony / PlayStation, Microsoft / Xbox, Nintendo, Valve / Steam Deck: consoles and accessories
- Samsung, Canon, Sony, LG, GE, Whirlpool, Bosch, Maytag: TVs, cameras, refrigerators, ranges, washers, dryers, and dishwashers
- Toro, Honda, Husqvarna, EGO, Cub Cadet, Greenworks, Ryobi, Troy-Bilt, CRAFTSMAN, Bad Boy, DR Power: outdoor power equipment
- ZLINE, Z GRILLS, Rubbermaid, DuraMax, Keter, Suncast, Lifetime, Handy Home: ranges, grills, and storage sheds
- JURA, De’Longhi, Gaggia, Breville, Lavazza, Philips, Ninja, Keurig, Hamilton Beach, Bella Pro: coffee and beverage appliances
- EcoFlow, Jackery, Shark, Brother, Champion, MotoTec, TrailMaster, and other named-brand goods

The feed includes several “bundle”, “limited edition”, “restored”, or model-number listings. Those are especially sensitive for GMC review because brand ownership, authenticity, condition, and authorized-reseller evidence may be expected.

### Retained GMC-enabled products: 38 products

- 38 beverage-appliance products from the requested brands: JURA, De’Longhi, Gaggia, Breville, Lavazza, Philips, Ninja, Keurig, Hamilton Beach, and Bella Pro.

This product has no obvious trademark signal in the live feed, but it still needs normal price, image, shipping, condition, and landing-page review before being treated as safe.

## Required database action once Supabase is restored

For the 124 non-beverage/non-approved products in this cleanup:

1. Merge `gmc_enabled: false` into `meta` without deleting other metadata.
2. Set `published: false` in `meta` so the products become drafts and disappear from the public catalog/feed.
3. Verify the live feed contains only the retained low-risk product.
4. Keep the original metadata in a backup/export before the bulk update so products can be restored after authenticity/authorization documentation is available.

## Completed database action

- 124 products were updated with `meta.gmc_enabled: false` and `meta.published: false`.
- 38 requested beverage-appliance products were restored with `meta.gmc_enabled: true` and `meta.published: true`.
- The generic `30-Inch Mini Rider Bagger` was also drafted and disabled.
- Final live GMC feed: **38 products**.
- All other products are excluded from GMC; the targeted high-risk products are drafts.

The first attempt used a stale, quota-restricted Supabase project from `takimia.com/.env.local`. The active database was then identified from `last takimia nev vars.txt`, and the updates succeeded there.

