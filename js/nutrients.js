// Katalog aller Nährwerte. Alle Angaben pro 100 g (bzw. 100 ml).
// `label: true` = steht üblicherweise auf der Packung (EU-Nährwerttabelle).
// `off` = Feldname bei Open Food Facts (dort in g pro 100 g normiert, `offFactor`
// rechnet in unsere Einheit um).

export const NUTRIENTS = [
  // Energie & Makronährstoffe
  { key: 'kcal', label: 'Energie', unit: 'kcal', group: 'Makro', label_: true, off: 'energy-kcal' },
  { key: 'fat', label: 'Fett', unit: 'g', group: 'Makro', label_: true, off: 'fat' },
  { key: 'satFat', label: 'davon gesättigte Fettsäuren', unit: 'g', group: 'Makro', label_: true, off: 'saturated-fat' },
  { key: 'monoFat', label: 'einfach ungesättigte Fettsäuren', unit: 'g', group: 'Makro', off: 'monounsaturated-fat' },
  { key: 'polyFat', label: 'mehrfach ungesättigte Fettsäuren', unit: 'g', group: 'Makro', off: 'polyunsaturated-fat' },
  { key: 'omega3', label: 'davon Omega-3', unit: 'g', group: 'Makro', off: 'omega-3-fat' },
  { key: 'omega6', label: 'davon Omega-6', unit: 'g', group: 'Makro', off: 'omega-6-fat' },
  { key: 'cholesterol', label: 'Cholesterin', unit: 'mg', group: 'Makro', off: 'cholesterol', offFactor: 1e3 },
  { key: 'carbs', label: 'Kohlenhydrate', unit: 'g', group: 'Makro', label_: true, off: 'carbohydrates' },
  { key: 'sugar', label: 'davon Zucker', unit: 'g', group: 'Makro', label_: true, off: 'sugars' },
  { key: 'fiber', label: 'Ballaststoffe', unit: 'g', group: 'Makro', label_: true, off: 'fiber' },
  { key: 'protein', label: 'Eiweiß', unit: 'g', group: 'Makro', label_: true, off: 'proteins' },
  { key: 'salt', label: 'Salz', unit: 'g', group: 'Makro', label_: true, off: 'salt' },
  { key: 'alcohol', label: 'Alkohol', unit: 'g', group: 'Makro' },
  { key: 'water', label: 'Wasser', unit: 'g', group: 'Makro' },

  // Mineralstoffe & Spurenelemente
  { key: 'calcium', label: 'Calcium', unit: 'mg', group: 'Mineralstoffe', off: 'calcium', offFactor: 1e3 },
  { key: 'iron', label: 'Eisen', unit: 'mg', group: 'Mineralstoffe', off: 'iron', offFactor: 1e3 },
  { key: 'magnesium', label: 'Magnesium', unit: 'mg', group: 'Mineralstoffe', off: 'magnesium', offFactor: 1e3 },
  { key: 'phosphorus', label: 'Phosphor', unit: 'mg', group: 'Mineralstoffe', off: 'phosphorus', offFactor: 1e3 },
  { key: 'potassium', label: 'Kalium', unit: 'mg', group: 'Mineralstoffe', off: 'potassium', offFactor: 1e3 },
  { key: 'sodium', label: 'Natrium', unit: 'mg', group: 'Mineralstoffe', off: 'sodium', offFactor: 1e3 },
  { key: 'zinc', label: 'Zink', unit: 'mg', group: 'Mineralstoffe', off: 'zinc', offFactor: 1e3 },
  { key: 'copper', label: 'Kupfer', unit: 'mg', group: 'Mineralstoffe', off: 'copper', offFactor: 1e3 },
  { key: 'manganese', label: 'Mangan', unit: 'mg', group: 'Mineralstoffe', off: 'manganese', offFactor: 1e3 },
  { key: 'iodine', label: 'Jod', unit: 'µg', group: 'Mineralstoffe', off: 'iodine', offFactor: 1e6 },
  { key: 'fluoride', label: 'Fluorid', unit: 'µg', group: 'Mineralstoffe', off: 'fluoride', offFactor: 1e6 },

  // Vitamine
  { key: 'vitA', label: 'Vitamin A (RAE)', unit: 'µg', group: 'Vitamine', off: 'vitamin-a', offFactor: 1e6 },
  { key: 'betaCarotene', label: 'Beta-Carotin', unit: 'µg', group: 'Vitamine', off: 'beta-carotene', offFactor: 1e6 },
  { key: 'vitD', label: 'Vitamin D', unit: 'µg', group: 'Vitamine', off: 'vitamin-d', offFactor: 1e6 },
  { key: 'vitE', label: 'Vitamin E', unit: 'mg', group: 'Vitamine', off: 'vitamin-e', offFactor: 1e3 },
  { key: 'vitK', label: 'Vitamin K', unit: 'µg', group: 'Vitamine', off: 'vitamin-k', offFactor: 1e6 },
  { key: 'vitC', label: 'Vitamin C', unit: 'mg', group: 'Vitamine', off: 'vitamin-c', offFactor: 1e3 },
  { key: 'vitB1', label: 'Vitamin B1 (Thiamin)', unit: 'mg', group: 'Vitamine', off: 'vitamin-b1', offFactor: 1e3 },
  { key: 'vitB2', label: 'Vitamin B2 (Riboflavin)', unit: 'mg', group: 'Vitamine', off: 'vitamin-b2', offFactor: 1e3 },
  { key: 'niacin', label: 'Niacin (B3)', unit: 'mg', group: 'Vitamine', off: 'vitamin-pp', offFactor: 1e3 },
  { key: 'vitB5', label: 'Pantothensäure (B5)', unit: 'mg', group: 'Vitamine', off: 'pantothenic-acid', offFactor: 1e3 },
  { key: 'vitB6', label: 'Vitamin B6', unit: 'mg', group: 'Vitamine', off: 'vitamin-b6', offFactor: 1e3 },
  { key: 'biotin', label: 'Biotin', unit: 'µg', group: 'Vitamine', off: 'biotin', offFactor: 1e6 },
  { key: 'folate', label: 'Folat-Äquivalent', unit: 'µg', group: 'Vitamine', off: 'vitamin-b9', offFactor: 1e6 },
  { key: 'vitB12', label: 'Vitamin B12', unit: 'µg', group: 'Vitamine', off: 'vitamin-b12', offFactor: 1e6 },
];

export const BY_KEY = Object.fromEntries(NUTRIENTS.map((n) => [n.key, n]));
export const LABEL_KEYS = NUTRIENTS.filter((n) => n.label_).map((n) => n.key);
export const GROUPS = ['Makro', 'Mineralstoffe', 'Vitamine'];
export const GROUP_LABELS = { Makro: 'Energie & Makronährstoffe', Mineralstoffe: 'Mineralstoffe', Vitamine: 'Vitamine' };

// Ethanol: 1 % vol entspricht 0,789 g Alkohol pro 100 ml
export const ETHANOL_DENSITY = 0.789;

// Zahl schön formatieren, je nach Größenordnung
export function fmtAmount(v) {
  if (v == null) return '–';
  const a = Math.abs(v);
  const d = a >= 100 ? 0 : a >= 10 ? 1 : a >= 1 ? 1 : a >= 0.1 ? 2 : 3;
  return v.toLocaleString('de-DE', { maximumFractionDigits: d });
}
