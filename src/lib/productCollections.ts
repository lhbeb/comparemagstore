export const DEFAULT_PRODUCT_COLLECTION = 'shop';

export const PRODUCT_COLLECTION_OPTIONS = [
  { value: DEFAULT_PRODUCT_COLLECTION, label: 'Shop (All Products)' },
  { value: 'sectional-sofas', label: 'Sectional Sofas' },
  { value: 'dining-sets', label: 'Dining Sets' },
  { value: 'lounge-chairs', label: 'Lounge Chairs' },
  { value: 'fire-pit-tables', label: 'Fire Pit Tables' },
  { value: 'umbrellas', label: 'Umbrellas & Shade' },
  { value: 'outdoor-accessories', label: 'Outdoor Accessories' },
] as const;

export function getCollectionsForCategory(category: string): string[] {
  const normalized = category.toLowerCase().trim();

  if (/sectional|sofa|couch|loveseat|conversation set|seating set/.test(normalized)) {
    return ['sectional-sofas'];
  }

  if (/dining|bistro|bar set|table set/.test(normalized)) {
    return ['dining-sets'];
  }

  if (/fire[\s-]?pit|fire[\s-]?table|hearth|propane|heater|chiminea/.test(normalized)) {
    return ['fire-pit-tables'];
  }

  if (/umbrella|parasol|cantilever|canopy|gazebo|pergola|shade/.test(normalized)) {
    return ['umbrellas'];
  }

  if (/lounge|chaise|adirondack|armchair|club chair|rocker|glider|hammock|chair/.test(normalized)) {
    return ['lounge-chairs'];
  }

  if (/accessor|cushion|pillow|cover|planter|rug|lantern|ottoman|side table|deck box/.test(normalized)) {
    return ['outdoor-accessories'];
  }

  return ['sectional-sofas'];
}
