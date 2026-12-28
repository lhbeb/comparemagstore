import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';

dotenv.config({ path: '.env.local' });
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error('Missing Takimia Supabase credentials.');

const supabase = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });

const updates = [
  {
    slug: 'delonghi-magnifica-evo-6513285',
    mpn: 'ECAM29084SB',
    description: `The De'Longhi Magnifica Evo is a fully automatic espresso machine with a built-in conical burr grinder and 13 grind settings. Its seven one-touch or customizable recipes include espresso, coffee, cappuccino, latte macchiato, Over Ice, hot water, and My Latte. LatteCrema automatically textures milk or milk alternatives for milk-based drinks. A 60 oz water reservoir reduces refill frequency, and removable dishwasher-safe parts simplify cleanup.\n\nFeatures:\nBuilt-in conical burr grinder\n13 adjustable grind settings\nSeven one-touch or customizable recipes\nLatteCrema automatic milk system\nOver Ice and My Latte functions\n60 oz removable water reservoir\nDishwasher-safe removable components\nSilver finish`,
  },
  {
    slug: 'nespresso-vertuo-pop-coffee-and-espresso-maker-by-de-longhi-with-milk-frother-liquorice-black',
    mpn: 'ENV92BAE',
    description: `The Nespresso Vertuo Pop+ Coffee and Espresso Maker brews single servings from compatible Vertuo capsules with one-touch operation. Its barcode-reading system identifies each capsule and adjusts brewing parameters. The compact Liquorice Black machine prepares five cup sizes, from espresso to larger coffee servings, and this bundle includes a milk frother accessory. Bluetooth and Wi-Fi connectivity allow pairing with the Nespresso app for machine updates. The removable 25.4 fl oz water tank and used-capsule container support everyday use.\n\nFeatures:\nAutomatic Vertuo capsule brewing\nBarcode-reading brewing adjustment\nFive cup sizes\nHot or over-ice brewing\nBluetooth and Wi-Fi app connectivity\nMilk frother accessory included\nRemovable 25.4 fl oz water tank\nLiquorice Black finish`,
  },
  {
    slug: 'hamilton-beach-flexbrew-5-in-1-coffee-maker-hot-or-iced-single-serve-pod-or-coffee-grounds-12-cup-coffee-pot-black',
    description: `The Hamilton Beach FlexBrew 5-in-1 Coffee Maker prepares single-serve hot or iced coffee with compatible K-Cup pods or ground coffee, as well as a full 12-cup carafe using grounds. Single-serve portions are up to 10 oz with a pod or 14 oz with grounds. The touchscreen offers regular and bold strength settings and Auto Brew scheduling. A removable 60 oz water reservoir, side-positioned carafe storage, and an approximately 7-inch-wide footprint help conserve counter space.\n\nFeatures:\nFive brewing options\nHot or iced single-serve coffee\nCompatible with K-Cup pods and ground coffee\n12-cup carafe brewing\nTouchscreen controls\nAuto Brew scheduling\nRegular and bold strength settings\n60 oz removable water reservoir\nApproximately 7-inch-wide footprint`,
  },
  {
    slug: 'bella-pro-12-cup-programmable-coffee-maker-stainless-steel',
    mpn: '90194',
    description: `The bella PRO 12-Cup Programmable Coffee Maker is a drip brewer with a programmable timer for preparing coffee ahead of time. Its strong-brew selector adjusts the brew strength, while pause-and-serve lets you pour before the cycle finishes. The LED display includes a freshness timer showing how long ago the coffee finished brewing. The unit shuts off automatically after two hours, and the carafe and accessories are dishwasher-safe.\n\nFeatures:\n12-cup drip brewing\nProgrammable up to 24 hours in advance\nStrong-brew selector\nPause-and-serve function\nLED display and freshness timer\nTwo-hour automatic shutoff\nDishwasher-safe carafe and accessories\nStainless steel finish`,
  },
  {
    slug: 'gaggia-classic-pro-e24-espresso-machine-semi-automatic-espresso-maker-with-commercial-style-portafilter-steam-wand-and-stainless-steel-design',
    description: `The Gaggia Classic Pro E24 is a semi-automatic espresso machine made in Italy for home espresso preparation. Its lead-free brass boiler and group head provide thermal stability, and the 58 mm stainless steel portafilter supports standard espresso preparation. The machine operates at 9-bar brew pressure and includes a commercial-style steam wand with a two-hole tip for texturing milk. A single-piece stainless steel body and mechanical rocker switches complete the design.\n\nFeatures:\nSemi-automatic espresso brewing\nLead-free brass boiler and group head\n58 mm stainless steel portafilter\n9-bar brew pressure\nCommercial-style two-hole steam wand\nSingle-piece stainless steel body\nMechanical rocker switches\nMade in Italy`,
  },
  {
    slug: 'shark-powerdetect-thermacharged-robot-vacuum-and-mop-2-in-1-with-nevertouch-pro-6683568',
    description: `The Shark PowerDetect ThermaCharged Robot Vacuum and Mop combines floor vacuuming with heated mop cleaning. Its NeverTouch Pro Base uses heated water to clean the mop system and heated air to dry it between cycles. Dirt Detect helps direct cleaning to areas with more debris, while edge cleaning reaches along walls. NeverStuck navigation, DryGuard moisture protection, and Recharge and Resume support routine automated cleaning. The system provides up to three hours of cleaning power and is designed for hard floors and carpets.\n\nFeatures:\nRobot vacuum and mop\nNeverTouch Pro Base with heated mop cleaning\nHeated-air mop drying\nDirt Detect\nEdge cleaning\nNeverStuck navigation\nDryGuard moisture protection\nRecharge and Resume\nUp to three hours of cleaning power`,
  },
];

async function main() {
  for (const item of updates) {
    const { data: product, error } = await supabase.from('products')
      .select('id,slug,title,meta')
      .eq('slug', item.slug)
      .single();
    if (error) throw new Error(`Could not load ${item.slug}: ${error.message}`);

    const meta = product.meta && typeof product.meta === 'object' && !Array.isArray(product.meta)
      ? { ...product.meta }
      : {};
    if (item.mpn) meta.mpn = item.mpn;

    const saved = await supabase.from('products').update({ description: item.description, meta })
      .eq('id', product.id)
      .select('id,slug,title,description,meta')
      .single();
    if (saved.error) throw new Error(`Could not save ${item.slug}: ${saved.error.message}`);
    console.log(JSON.stringify({ slug: saved.data.slug, id: saved.data.id, mpn: saved.data.meta?.mpn, descriptionLength: saved.data.description.length }));
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
