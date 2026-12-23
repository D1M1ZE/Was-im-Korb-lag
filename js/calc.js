// Berechnungen. Reine Funktionen, keine Seiteneffekte.

import { NUTRIENTS, ETHANOL_DENSITY } from './nutrients.js';

// Buchungsarten
export const TYPES = {
  purchase: 'Einkauf',
  loose: 'Ohne Barcode',
  meal: 'Auswärts',
  waste: 'Weggeworfen',
};

// Vorzeichen in Summen: Weggeworfenes wird abgezogen.
export function sign(entry) {
  return entry.type === 'waste' ? -1 : 1;
}

// Bringt Produkte aus älteren Versionen in das aktuelle Format
// (früher: kcal100, fat100, … direkt am Produkt).
export function normalizeProduct(p) {
  if (!p) return p;
  if (!p.per100) {
    p.per100 = {};
    for (const n of NUTRIENTS) {
      const v = p[n.key + '100'];
      if (v != null && v !== '' && n.key !== 'alcohol') p.per100[n.key] = Number(v);
      delete p[n.key + '100'];
    }
    if (p.alcohol100 != null) p.alcoholVol = p.alcohol100;
    delete p.alcohol100;
  }
  if (!p.kind) p.kind = 'barcode';
  if (p.edible == null) p.edible = 1;
  return p;
}

// Gramm, auf die sich die Nährwerte beziehen: Abtropfgewicht, falls angegeben.
export function effectiveGrams(product) {
  const d = Number(product.drainedGrams);
  return d > 0 ? d : Number(product.grams) || 0;
}

// Vollständiges Nährwertprofil pro 100 g: Werte des Referenz-Lebensmittels,
// überschrieben von den Werten des Produkts (Packungsangaben / eigene Eingaben).
export function profileFor(product, ref) {
  const per100 = { ...(ref ? ref.values : {}) };
  const own = product.per100 || {};
  for (const k in own) {
    if (own[k] != null && own[k] !== '') per100[k] = Number(own[k]);
  }
  // Salz von der Packung → Natrium passend dazu
  if (own.salt != null && own.sodium == null) per100.sodium = Math.round(own.salt / 2.5 * 1000 * 10) / 10;
  if (own.sodium != null && own.salt == null) per100.salt = Math.round(own.sodium * 2.5 / 1000 * 1000) / 1000;
  if (product.alcoholVol != null && product.alcoholVol !== '') {
    per100.alcohol = Math.round(Number(product.alcoholVol) * ETHANOL_DENSITY * 100) / 100;
  }
  return per100;
}

// Prüft Werte pro 100 g auf offensichtliche Fehler (Tippfehler, kJ statt kcal,
// fehlerhafte Daten bei Open Food Facts). Gibt eine Liste von Hinweisen zurück.
// alcoholVol: % vol (Alkohol hat 7 kcal pro g).
export function plausibility(per100, alcoholVol) {
  const v = (k) => (per100 && per100[k] != null && per100[k] !== '' ? Number(per100[k]) : null);
  const out = [];
  const fat = v('fat'); const carbs = v('carbs'); const protein = v('protein');
  const fiber = v('fiber'); const salt = v('salt'); const kcal = v('kcal');
  const sum = (fat || 0) + (carbs || 0) + (protein || 0) + (fiber || 0) + (salt || 0);
  if (sum > 101) {
    out.push(`Fett, Kohlenhydrate, Eiweiß, Ballaststoffe und Salz ergeben zusammen ${Math.round(sum)} g – in 100 g kann aber höchstens 100 g stecken.`);
  }
  if (v('sugar') != null && carbs != null && v('sugar') > carbs + 0.5) out.push('„davon Zucker“ ist größer als die Kohlenhydrate.');
  if (v('satFat') != null && fat != null && v('satFat') > fat + 0.5) out.push('„davon gesättigte Fettsäuren“ ist größer als das Fett.');
  // kcal nur prüfen, wenn Fett, Kohlenhydrate und Eiweiß alle angegeben sind
  if (kcal != null && fat != null && carbs != null && protein != null) {
    const alc = alcoholVol > 0 ? alcoholVol * ETHANOL_DENSITY * 7 : 0;
    const calc = 9 * (fat || 0) + 4 * (carbs || 0) + 4 * (protein || 0) + 2 * (fiber || 0) + alc;
    const big = Math.max(kcal, calc);
    if (big > 30 && Math.abs(kcal - calc) > 0.25 * big) {
      const kj = Math.abs(kcal / 4.184 - calc) < 0.15 * calc;
      out.push(`Die kcal (${Math.round(kcal)}) passen nicht zu Fett, Kohlenhydraten und Eiweiß (das ergäbe etwa ${Math.round(calc)} kcal).` +
        (kj ? ' Vielleicht sind das kJ statt kcal?' : ' Bitte mit der Packung vergleichen.'));
    }
  }
  return out;
}

// Absolute Mengen für eine Menge in Gramm.
// Was an eigenen Produkten zu prüfen ist (Produkte-Tab). Gibt Map id → [Text].
// - unmögliche Nährwerte (plausibility)
// - Barcode-Produkt ohne BLS-Verknüpfung: Vitamine und Mineralstoffe fehlen
// - am selben Tag zweimal gekauft, aber mit verschiedenen Werten: vermutlich
//   einmal falsch erfasst und neu gescannt (eine Buchung ist doppelt)
export function productChecks(products, entries) {
  const out = new Map();
  const add = (id, text) => { if (!out.has(id)) out.set(id, []); out.get(id).push(text); };
  for (const p of products) {
    if (p.ignored || (p.kind !== 'barcode' && p.kind !== 'loose')) continue;
    if (plausibility(p.per100, p.alcoholVol).length) add(p.id, 'Nährwerte können so nicht stimmen');
    if (p.kind === 'barcode' && !p.refId) add(p.id, 'ohne Verknüpfung: Vitamine fehlen');
  }
  const byDay = new Map();
  for (const e of entries) {
    if (e.type !== 'purchase') continue;
    const k = e.productId + '|' + e.date;
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k).push(e);
  }
  for (const list of byDay.values()) {
    const kcals = new Set(list.map((e) => Math.round(e.kcal || 0)));
    if (kcals.size < 2) continue;
    const [y, m, d] = list[0].date.split('-');
    add(list[0].productId, `${d}.${m}. ${list.length}× gekauft mit verschiedenen Werten – doppelt? (Verlauf)`);
  }
  return out;
}

export function amountsFor(grams, edible, per100) {
  const out = {};
  const g = grams * edible;
  for (const k in per100) {
    if (per100[k] == null) continue;
    out[k] = Math.round((g * per100[k]) / 100 * 1000) / 1000;
  }
  return out;
}

// kcal = Gramm × essbarer Anteil × kcal pro 100 g / 100
export function kcalFor(grams, edible, kcal100) {
  return (grams * edible * kcal100) / 100;
}

// Erzeugt eine Buchung.
//   type:    purchase | loose | waste | meal
//   grams:   Menge (bei purchase automatisch aus dem Produkt)
//   per100:  Nährwertprofil (aus profileFor oder Snapshot eines Kaufs)
//   kcal:    nur bei meal (geschätzte kcal)
// Gewicht ist jede Packung anders (Frischetheke, Waage): beim Buchen fragen.
// Auch Produkte mit Waage-/Theken-Barcode (beginnt mit 2) gelten so.
export function isVariableWeight(p) {
  const code = String((p && (p.barcode || p.id)) || '');
  return !!(p && (p.variableWeight || (p.kind === 'barcode' && (/^2\d{12}$/.test(code) || /^2\d{7}$/.test(code)))));
}

// grams bei Einkauf: nur für Produkte mit wechselndem Gewicht, sonst die Packungsgröße
export function makeEntry({ type, product, per100, refName, grams, edible, kcal, now = new Date() }) {
  const e = {
    uid: newUid(),
    type,
    productId: product.id,
    ts: now.toISOString(),
    date: localDate(now),
    snap: {
      name: product.name,
      brand: product.brand || '',
      kind: product.kind,
      edible: edible != null ? edible : (product.edible == null ? 1 : Number(product.edible)),
      isAlcohol: !!product.isAlcohol,
      refName: refName || '',
    },
  };
  // Vorrat (reicht mehrere Tage): wird in der Auswertung verteilt
  if ((type === 'purchase' || type === 'loose') && Number(product.spreadDays) > 1) {
    e.snap.spreadDays = Math.round(Number(product.spreadDays));
  }
  if (type === 'meal') {
    e.grams = null;
    e.kcal = round1(Number(kcal) || 0);
    e.n = { kcal: e.kcal };
    return e;
  }
  e.grams = type === 'purchase' ? (Number(grams) > 0 ? Number(grams) : effectiveGrams(product)) : Number(grams) || 0;
  e.snap.per100 = per100;
  e.n = amountsFor(e.grams, e.snap.edible, per100);
  e.kcal = round1(e.n.kcal || 0);
  return e;
}

// Feste Kennung einer Buchung. Bleibt beim Ändern gleich, damit ein Backup
// sie wiedererkennt, auch wenn Datum oder Uhrzeit geändert wurden.
export function newUid() {
  if (globalThis.crypto && crypto.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
}

// Buchung mit den (korrigierten) Werten eines Produkts neu berechnen. Zeitpunkt,
// Kennung und Art bleiben. Einkauf: Packungsgröße, essbarer Anteil und Vorrat vom
// Produkt; ohne Barcode/weggeworfen: Gramm und Anteil bleiben, wie gebucht.
// Gibt die neue Buchung zurück oder null, wenn sich nichts ändert.
export function recalcEntry(entry, product, per100, refName = '') {
  if (!['purchase', 'loose', 'waste'].includes(entry.type)) return null;
  const e = { ...entry, snap: { ...entry.snap } };
  if (e.type === 'purchase') {
    // wechselndes Gewicht: jede Packung behält ihr eigenes Gewicht
    const g = isVariableWeight(product) ? 0 : effectiveGrams(product);
    if (g > 0) e.grams = g;
    e.snap.edible = product.edible == null ? 1 : Number(product.edible);
  }
  if (e.type !== 'waste') {
    if (Number(product.spreadDays) > 1) e.snap.spreadDays = Math.round(Number(product.spreadDays));
    else delete e.snap.spreadDays;
  }
  e.snap.name = product.name;
  e.snap.brand = product.brand || '';
  e.snap.isAlcohol = !!product.isAlcohol;
  e.snap.per100 = per100;
  e.snap.refName = refName || '';
  e.n = amountsFor(e.grams || 0, e.snap.edible == null ? 1 : e.snap.edible, per100);
  e.kcal = round1(e.n.kcal || 0);
  const sorted = (o) => (o ? Object.keys(o).sort().map((k) => [k, o[k]]) : null);
  const key = (x) => JSON.stringify([x.grams, x.snap.edible, x.snap.spreadDays || null, x.snap.name, x.snap.brand || '',
    !!x.snap.isAlcohol, sorted(x.snap.per100), x.snap.refName || '']);
  return key(e) === key(entry) ? null : e;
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

// Summiert Nährwerte über Buchungen (Weggeworfenes negativ).
// coverage[k] = Anteil der kcal, für die der Wert bekannt ist (0–1).
export function totals(entries) {
  const sum = {};
  const kcalWith = {};
  let kcalAll = 0;
  for (const e of entries) {
    const s = sign(e);
    const kcal = (e.n && e.n.kcal) || 0;
    kcalAll += s * kcal;
    for (const k in e.n || {}) {
      sum[k] = (sum[k] || 0) + s * e.n[k];
      kcalWith[k] = (kcalWith[k] || 0) + s * kcal;
    }
  }
  const coverage = {};
  for (const k in sum) coverage[k] = kcalAll > 0 ? Math.min(1, Math.max(0, kcalWith[k] / kcalAll)) : 0;
  return { sum, coverage, kcal: kcalAll };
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

// ---------------------------------------------------------------- Auswärts essen

function addInto(target, n) {
  for (const k in n) target[k] = (target[k] || 0) + n[k];
}

// Mahlzeit (Kantine, Restaurant …). Optional mit Bestandteilen:
//   components = [{ refId, name, grams, per100 }]
// Mit Bestandteilen werden kcal und alle Nährwerte daraus berechnet.
// Ohne Angabe zählt die geschätzte kcal-Zahl; `auto` = kcal wurde nicht von
// Hand geändert, darf also später durch den gelernten Durchschnitt ersetzt werden.
export function makeMeal({ product, kcal, components, auto = false, now = new Date() }) {
  const e = makeEntry({ type: 'meal', product, kcal, now });
  if (components && components.length) {
    e.components = components.map((c) => ({
      refId: c.refId, name: c.name, grams: Number(c.grams) || 0,
      n: amountsFor(Number(c.grams) || 0, 1, c.per100 || {}),
    }));
    e.n = {};
    for (const c of e.components) addInto(e.n, c.n);
    e.kcal = round1(e.n.kcal || 0);
    e.auto = false;
  } else {
    e.auto = !!auto;
  }
  return e;
}

// Lernt aus Mahlzeiten mit angegebenen Gerichten: pro Favorit (productId) und
// insgesamt die Summe aller Nährwerte und kcal.
export function mealProfiles(entries) {
  const by = new Map();
  const all = { n: {}, kcal: 0, count: 0 };
  for (const e of entries) {
    if (e.type !== 'meal' || !e.components || !e.components.length) continue;
    if (!by.has(e.productId)) by.set(e.productId, { n: {}, kcal: 0, count: 0 });
    for (const p of [by.get(e.productId), all]) {
      addInto(p.n, e.n);
      p.kcal += e.kcal;
      p.count++;
    }
  }
  return { by, all };
}

// Ab so vielen angegebenen Mahlzeiten wird auch die kcal-Zahl gelernt.
export const LEARN_MIN = 3;

// Gelernter kcal-Durchschnitt eines Favoriten (oder null).
export function learnedKcal(profiles, productId) {
  const p = profiles.by.get(productId);
  return p && p.count >= LEARN_MIN ? round1(p.kcal / p.count) : null;
}

// Ergänzt Mahlzeiten ohne Angabe um geschätzte Nährwerte: Nährstoffe pro kcal
// wie bei den angegebenen Gerichten desselben Favoriten (sonst aller Favoriten).
// Bei nicht von Hand geänderten kcal wird auch die kcal-Zahl gelernt.
// Gibt neue Objekte zurück; gespeicherte Buchungen bleiben unverändert.
export function withEstimates(entries) {
  const profiles = mealProfiles(entries);
  return entries.map((e) => {
    if (e.type !== 'meal' || (e.components && e.components.length)) return e;
    const own = profiles.by.get(e.productId);
    const p = own || (profiles.all.count ? profiles.all : null);
    if (!p || !(p.kcal > 0)) return e;
    let kcal = e.kcal;
    const lk = learnedKcal(profiles, e.productId);
    if (e.auto && lk != null) kcal = lk;
    const n = {};
    for (const k in p.n) n[k] = (p.n[k] / p.kcal) * kcal;
    n.kcal = kcal;
    return { ...e, kcal, n, estimated: true, estFrom: p.count };
  });
}
