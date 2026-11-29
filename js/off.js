// Abfrage bei Open Food Facts (https://world.openfoodfacts.org).
// Die Datenbank wird von Nutzern gepflegt; Ergebnisse werden deshalb vor dem
// Speichern immer zur Kontrolle angezeigt.

import { parseMultipack } from './calc.js';

const FIELDS = [
  'product_name', 'product_name_de', 'generic_name_de', 'brands',
  'quantity', 'product_quantity', 'product_quantity_unit',
  'nutriments', 'categories_tags',
].join(',');

// Ergebnis:
//   { status: 'found', data }   – Produkt gefunden (data kann unvollständig sein)
//   { status: 'notfound' }      – Barcode unbekannt
//   { status: 'offline' }       – keine Verbindung / Fehler
export async function lookup(barcode, { timeoutMs = 10000 } = {}) {
  const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json?lc=de&fields=${FIELDS}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (res.status === 404) return { status: 'notfound' };
    if (!res.ok) return { status: 'offline' };
    const json = await res.json();
    if (json.status !== 1 || !json.product) return { status: 'notfound' };
    return { status: 'found', data: mapProduct(barcode, json.product) };
  } catch (_) {
    return { status: 'offline' };
  } finally {
    clearTimeout(timer);
  }
}

function num(v) {
  if (v === '' || v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// Wandelt die OFF-Antwort in unser Produktformat um.
export function mapProduct(barcode, p) {
  const n = p.nutriments || {};
  let kcal = num(n['energy-kcal_100g']);
  if (kcal == null && num(n.energy_100g) != null) {
    kcal = Math.round(num(n.energy_100g) / 4.184); // kJ → kcal
  }

  // Packungsgröße in g bzw. ml
  let grams = num(p.product_quantity);
  const unit = (p.product_quantity_unit || '').toLowerCase();
  if (grams != null && (unit === 'kg' || unit === 'l')) grams *= 1000;
  if (grams != null && unit === 'cl') grams *= 10;

  const cats = p.categories_tags || [];
  const alcohol = num(n.alcohol_100g) ?? num(n.alcohol);
  const isAlcohol = (alcohol != null && alcohol > 0.5) ||
    cats.some((c) => c === 'en:alcoholic-beverages');

  const name = (p.product_name_de || p.product_name || p.generic_name_de || '').trim();

  return {
    id: barcode,
    barcode,
    kind: 'barcode',
    source: 'off',
    name,
    brand: (p.brands || '').split(',')[0].trim(),
    quantityText: p.quantity || '',
    grams,
    drainedGrams: null,
    kcal100: kcal,
    fat100: num(n.fat_100g),
    satFat100: num(n['saturated-fat_100g']),
    carbs100: num(n.carbohydrates_100g),
    sugar100: num(n.sugars_100g),
    fiber100: num(n.fiber_100g),
    protein100: num(n.proteins_100g),
    salt100: num(n.salt_100g),
    alcohol100: alcohol,
    isAlcohol,
    edible: 1,
    ignored: false,
    multipack: parseMultipack(p.quantity),
  };
}
