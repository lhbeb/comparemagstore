type ProductAttributesInput = {
  title?: string | null;
  category?: string | null;
  meta?: Record<string, unknown> | null;
};

export type DerivedGmcAttributes = {
  googleProductCategory: string;
  gender?: 'male' | 'female' | 'unisex';
  ageGroup?: 'newborn' | 'infant' | 'toddler' | 'kids' | 'adult';
};

const CATEGORY_PATHS = {
  unlockedPhone: '543514',
  mobilePhone: '267',
  gameConsole: '1294',
  gameRacingWheel: '543591',
  logSplitter: '7030',
  gazebo: '716',
  outdoorGrill: '2985',
  pressureWasher: '1226',
  generator: '1218',
  outdoorPlayset: '6271',
  frozenDrinkMaker: '5156',
  coffee: 'Home & Garden > Kitchen & Dining > Kitchen Appliances > Coffee Makers & Espresso Machines',
  outdoorFurniture: 'Furniture > Outdoor Furniture',
  outdoorFurnitureSet: 'Furniture > Outdoor Furniture > Outdoor Furniture Sets',
  outdoorSeating: 'Furniture > Outdoor Furniture > Outdoor Seating',
  outdoorChair: 'Furniture > Outdoor Furniture > Outdoor Seating > Outdoor Chairs',
  outdoorBench: 'Furniture > Outdoor Furniture > Outdoor Seating > Outdoor Benches',
  outdoorSofa: 'Furniture > Outdoor Furniture > Outdoor Seating > Outdoor Sofas',
  outdoorSectional: 'Furniture > Outdoor Furniture > Outdoor Seating > Outdoor Sectional Sofa Units',
  outdoorTable: 'Furniture > Outdoor Furniture > Outdoor Tables',
  outdoorOttoman: 'Furniture > Outdoor Furniture > Outdoor Ottomans',
  outdoorFirePit: 'Home & Garden > Lawn & Garden > Outdoor Living > Outdoor Fireplaces & Fire Pits',
  patioUmbrella: 'Home & Garden > Lawn & Garden > Outdoor Living > Outdoor Umbrellas & Sunshades',
  outdoorAccessories: 'Home & Garden > Lawn & Garden > Outdoor Living',
  washer: 'Home & Garden > Household Appliances > Laundry Appliances > Washers & Dryers > Washing Machines',
  dryer: 'Home & Garden > Household Appliances > Laundry Appliances > Washers & Dryers > Dryers',
  mower: 'Home & Garden > Lawn & Garden > Lawn Mowers',
  outdoorPower: 'Home & Garden > Lawn & Garden > Outdoor Power Equipment',
  shed: 'Home & Garden > Lawn & Garden > Outdoor Storage Sheds',
  appliance: 'Home & Garden > Household Appliances',
  default: '',
} as const;

function normalized(value: unknown): string {
  return String(value || '').trim().toLowerCase();
}

function validGender(value: unknown): DerivedGmcAttributes['gender'] | undefined {
  const valueText = normalized(value);
  return valueText === 'male' || valueText === 'female' || valueText === 'unisex'
    ? valueText
    : undefined;
}

function validAgeGroup(value: unknown): DerivedGmcAttributes['ageGroup'] | undefined {
  const valueText = normalized(value);
  return ['newborn', 'infant', 'toddler', 'kids', 'adult'].includes(valueText)
    ? valueText as DerivedGmcAttributes['ageGroup']
    : undefined;
}

export function deriveGoogleProductCategory(product: ProductAttributesInput): string {
  const existing = String(
    product.meta?.gmc_category || product.meta?.google_product_category || '',
  ).trim();
  const isGenericHomeAndGarden = /^\s*(?:536|home\s*&\s*garden)\s*$/i.test(existing);
  if (existing && !isGenericHomeAndGarden) return existing;

  const normalizedCategory = normalized(product.category);
  const text = normalized(`${product.category || ''} ${product.title || ''}`);
  const isPhoneCategory = /^(?:phone|phones|smartphone|smartphones|mobile phones?)$/.test(normalizedCategory);
  if (isPhoneCategory || /\b(?:smartphone|mobile phone|cell phone|iphone|nothing phone)\b/.test(text)) {
    return /\bunlocked\b/.test(text) ? CATEGORY_PATHS.unlockedPhone : CATEGORY_PATHS.mobilePhone;
  }
  if (/video game console|playstation\s*5|\bps5\b|nintendo switch|xbox series/.test(text)) return CATEGORY_PATHS.gameConsole;
  if (/racing wheel|steering wheel system|game wheel/.test(text)) return CATEGORY_PATHS.gameRacingWheel;
  if (/log splitter/.test(text)) return CATEGORY_PATHS.logSplitter;
  if (/gazebo|outdoor canop/.test(text)) return CATEGORY_PATHS.gazebo;
  if (/pellet grill|outdoor grill|grills and smokers|barbecue grill/.test(text)) return CATEGORY_PATHS.outdoorGrill;
  if (/pressure washer/.test(text)) return CATEGORY_PATHS.pressureWasher;
  if (/outdoor playset|swing set|playset|woodland climber/.test(text)) return CATEGORY_PATHS.outdoorPlayset;
  if (/frozen drink maker|slushi|slush machine/.test(text)) return CATEGORY_PATHS.frozenDrinkMaker;
  if (/fire[\s-]?pit|fire[\s-]?table|chiminea/.test(text)) return CATEGORY_PATHS.outdoorFirePit;
  if (/umbrella|parasol|cantilever|shade/.test(text)) return CATEGORY_PATHS.patioUmbrella;
  if (/dining set|conversation set|seating set|furniture set|patio set/.test(text)) return CATEGORY_PATHS.outdoorFurnitureSet;
  if (/sectional|sofa|loveseat|lounge chair|chaise|adirondack|rocker|glider/.test(text)) return CATEGORY_PATHS.outdoorSeating;
  if (/patio|outdoor furniture|garden furniture|wicker|rattan|teak|acacia/.test(text)) return CATEGORY_PATHS.outdoorFurniture;
  if (/outdoor accessor|patio cushion|furniture cover|planter/.test(text)) return CATEGORY_PATHS.outdoorAccessories;
  if (/coffee|espresso|cappuccino|barista|grinder|frother|keurig/.test(text)) return CATEGORY_PATHS.coffee;
  if (/washer|washing machine|laundry/.test(text)) return CATEGORY_PATHS.washer;
  if (/dryer|tumble dry/.test(text)) return CATEGORY_PATHS.dryer;
  if (/mower|lawn tractor|riding mower/.test(text)) return CATEGORY_PATHS.mower;
  if (/portable power station|power station|generac gb\d+/.test(text)) return CATEGORY_PATHS.generator;
  if (/outdoor power|brush mower|snow blower|chainsaw|trimmer|generator/.test(text)) return CATEGORY_PATHS.outdoorPower;
  if (/shed|storage building|outdoor storage/.test(text)) return CATEGORY_PATHS.shed;
  if (/appliance|dishwasher|refrigerator|range|oven|cooktop/.test(text)) return CATEGORY_PATHS.appliance;
  return existing || CATEGORY_PATHS.default;
}

export function deriveGmcAttributes(product: ProductAttributesInput): DerivedGmcAttributes {
  const text = normalized(`${product.category || ''} ${product.title || ''}`);
  const apparel = /\b(?:apparel|clothing|shirt|shoes|footwear|dress|pants|jacket)\b/.test(text);
  const gender = validGender(product.meta?.gmc_gender) || (apparel ? 'unisex' : undefined);
  const ageGroup = validAgeGroup(product.meta?.gmc_age_group) || (apparel ? 'adult' : undefined);

  return {
    googleProductCategory: deriveGoogleProductCategory(product),
    ...(gender ? { gender } : {}),
    ...(ageGroup ? { ageGroup } : {}),
  };
}
