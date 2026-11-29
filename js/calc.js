// Berechnungen. Reine Funktionen, keine Seiteneffekte.

// Nährwertfelder pro 100 g (bzw. 100 ml). Reihenfolge = Reihenfolge in Formular/Export.
export const NUTRIENTS = [
  { key: 'fat', label: 'Fett', unit: 'g' },
  { key: 'satFat', label: 'davon ges. Fettsäuren', unit: 'g' },
  { key: 'carbs', label: 'Kohlenhydrate', unit: 'g' },
  { key: 'sugar', label: 'davon Zucker', unit: 'g' },
  { key: 'fiber', label: 'Ballaststoffe', unit: 'g' },
  { key: 'protein', label: 'Eiweiß', unit: 'g' },
  { key: 'salt', label: 'Salz', unit: 'g' },
  { key: 'alcohol', label: 'Alkohol', unit: '% vol' },
];

// Gramm, auf die sich die Nährwerte beziehen: Abtropfgewicht, falls angegeben.
export function effectiveGrams(product) {
  const d = Number(product.drainedGrams);
  return d > 0 ? d : Number(product.grams) || 0;
}

// Snapshot der für die Berechnung relevanten Produktwerte. Wird in jeder
// Buchung gespeichert, damit spätere Änderungen am Produkt alte Buchungen
// nicht verändern.
export function snapshot(product) {
  const s = {
    name: product.name,
    brand: product.brand || '',
    grams: Number(product.grams) || 0,
    drainedGrams: Number(product.drainedGrams) || 0,
    edible: product.edible == null ? 1 : Number(product.edible),
    kcal100: Number(product.kcal100) || 0,
    isAlcohol: !!product.isAlcohol,
  };
  for (const n of NUTRIENTS) {
    const v = product[n.key + '100'];
    s[n.key + '100'] = v === '' || v == null ? null : Number(v);
  }
  return s;
}

// kcal = Gramm × essbarer Anteil × kcal pro 100 g / 100
export function kcalFor(grams, edible, kcal100) {
  return (grams * edible * kcal100) / 100;
}

// Nährwerte in Gramm für eine Menge. Alkohol: % vol → Gramm Alkohol
// (Dichte von Ethanol 0,789 g/ml; ml ≈ g beim Getränk).
export function nutrientsFor(grams, edible, snap) {
  const out = {};
  const g = grams * edible;
  for (const n of NUTRIENTS) {
    const v = snap[n.key + '100'];
    if (v == null) continue;
    out[n.key] = n.key === 'alcohol' ? (g * v / 100) * 0.789 : (g * v) / 100;
  }
  return out;
}

// Erzeugt eine Kauf-Buchung aus einem Produkt.
export function purchaseEntry(product, now = new Date()) {
  const snap = snapshot(product);
  const grams = effectiveGrams(product);
  return {
    type: 'purchase',
    productId: product.id,
    ts: now.toISOString(),
    date: localDate(now),
    grams,
    snap,
    kcal: round1(kcalFor(grams, snap.edible, snap.kcal100)),
    nutrients: roundAll(nutrientsFor(grams, snap.edible, snap)),
  };
}

export function localDate(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function round1(x) {
  return Math.round(x * 10) / 10;
}

function roundAll(obj) {
  const o = {};
  for (const k in obj) o[k] = Math.round(obj[k] * 100) / 100;
  return o;
}

// Erkennt Multipack-Angaben wie "6 x 1,5 l", "4x125g", "10 × 25 g".
// Gibt { count, unitGrams } zurück oder null.
export function parseMultipack(quantity) {
  if (!quantity) return null;
  const m = String(quantity)
    .replace(',', '.')
    .match(/(\d+)\s*[x×*]\s*(\d+(?:\.\d+)?)\s*(kg|g|l|cl|ml)\b/i);
  if (!m) return null;
  const count = parseInt(m[1], 10);
  let amount = parseFloat(m[2]);
  const unit = m[3].toLowerCase();
  if (unit === 'kg' || unit === 'l') amount *= 1000;
  if (unit === 'cl') amount *= 10;
  if (count < 2) return null;
  return { count, unitGrams: amount };
}
