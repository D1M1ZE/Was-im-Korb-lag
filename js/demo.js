// Beispieldaten zum Ausprobieren der Auswertung. Alle Buchungen tragen
// `demo: true` und eine Produkt-ID „demo:…“, damit sie sich sauber wieder
// entfernen lassen und nichts an echten Produkten oder Favoriten lernen.

import { makeEntry, makeMeal, profileFor } from './calc.js';

// Ungefähre Werte pro 100 g
const P = {
  brot: { name: 'Vollkornbrot', grams: 500, per100: { kcal: 218, fat: 1.5, satFat: 0.3, carbs: 39, sugar: 3, fiber: 8, protein: 7, salt: 1.1, iron: 2.2, magnesium: 70, vitB1: 0.2 } },
  gouda: { name: 'Gouda jung, Scheiben', grams: 400, per100: { kcal: 356, fat: 28, satFat: 19, carbs: 0, sugar: 0, fiber: 0, protein: 25, salt: 1.8, calcium: 800, vitA: 260, vitB12: 1.5 } },
  chips: { name: 'Kartoffelchips Paprika', grams: 175, per100: { kcal: 536, fat: 33, satFat: 3, carbs: 51, sugar: 3, fiber: 4.5, protein: 6, salt: 1.5, potassium: 1200 } },
  pils: { name: 'Pils 6 × 0,5 l', grams: 3000, alcoholVol: 4.9, isAlcohol: true, per100: { kcal: 43, fat: 0, carbs: 3, sugar: 0.2, fiber: 0, protein: 0.5, salt: 0, potassium: 40, niacin: 0.6 } },
  hafer: { name: 'Haferflocken zart', grams: 500, per100: { kcal: 372, fat: 7, satFat: 1.3, carbs: 59, sugar: 0.7, fiber: 10, protein: 13.5, salt: 0, iron: 4.5, magnesium: 130, zinc: 4, vitB1: 0.6 } },
  milch: { name: 'Fettarme Milch 1,5 %', grams: 1000, per100: { kcal: 47, fat: 1.5, satFat: 1, carbs: 4.9, sugar: 4.9, fiber: 0, protein: 3.4, salt: 0.13, calcium: 120, iodine: 11, vitB2: 0.18, vitB12: 0.4 } },
  nudeln: { name: 'Spaghetti', grams: 500, per100: { kcal: 359, fat: 2, satFat: 0.4, carbs: 71, sugar: 3.5, fiber: 3, protein: 12.5, salt: 0, iron: 1.5, magnesium: 50 } },
  pesto: { name: 'Pesto Genovese', grams: 190, per100: { kcal: 520, fat: 53, satFat: 6, carbs: 6, sugar: 3, fiber: 2, protein: 5, salt: 2.8, vitE: 6 } },
  aepfel: { name: 'Äpfel', grams: 1000, edible: 0.9, per100: { kcal: 54, fat: 0.2, carbs: 12, sugar: 10, fiber: 2, protein: 0.3, salt: 0, vitC: 12, potassium: 120 } },
  schoko: { name: 'Vollmilchschokolade', grams: 100, per100: { kcal: 533, fat: 31, satFat: 19, carbs: 56, sugar: 54, fiber: 2, protein: 7, salt: 0.2, magnesium: 60 } },
  joghurt: { name: 'Naturjoghurt 3,5 %', grams: 500, per100: { kcal: 69, fat: 3.5, satFat: 2.3, carbs: 4.7, sugar: 4.7, fiber: 0, protein: 4.6, salt: 0.15, calcium: 140, iodine: 8 } },
};

// Wochenplan: [Wochentag 0 = Mo, Produkt-Schlüssel, Wahrscheinlichkeit]
const PLAN = [
  [0, 'brot', 1], [0, 'gouda', 0.9], [0, 'milch', 1], [0, 'joghurt', 0.7], [0, 'aepfel', 0.8],
  [3, 'nudeln', 0.9], [3, 'pesto', 0.6], [3, 'hafer', 0.5], [3, 'brot', 0.5],
  [4, 'chips', 0.8], [4, 'schoko', 0.7], [5, 'pils', 0.7], [5, 'milch', 0.6], [5, 'chips', 0.4],
];

// Reproduzierbarer Zufall, damit Tests gleich bleiben
function rng(seed) {
  let x = seed >>> 0 || 1;
  return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return ((x >>> 0) % 10000) / 10000; };
}

function at(today, daysBack, hour, minute = 0) {
  const d = new Date(today);
  d.setDate(d.getDate() - daysBack);
  d.setHours(hour, minute, 0, 0);
  return d;
}

export function demoEntries({ today = new Date(), weeks = 6, seed = 42 } = {}) {
  const rand = rng(seed);
  const out = [];
  const totalDays = weeks * 7;
  for (let back = totalDays - 1; back >= 0; back--) {
    const d = at(today, back, 12);
    const wd = (d.getDay() + 6) % 7;
    for (const [day, key, prob] of PLAN) {
      if (day !== wd || rand() > prob) continue;
      const it = P[key];
      const product = { id: 'demo:' + key, kind: 'barcode', name: it.name, brand: 'Beispiel', grams: it.grams,
        edible: it.edible || 1, isAlcohol: !!it.isAlcohol, alcoholVol: it.alcoholVol, per100: it.per100 };
      const e = makeEntry({ type: 'purchase', product, per100: profileFor(product, null), now: at(today, back, 17, 30 + out.length % 25) });
      e.demo = true;
      out.push(e);
    }
    // Kantine an Werktagen, manchmal mit Angabe
    if (wd < 5 && rand() < 0.75) {
      const meal = { id: 'demo:kantine', kind: 'meal', name: 'Kantine Mittag (Beispiel)', portionKcal: 700 };
      const e = makeMeal({ product: meal, kcal: 650 + Math.round(rand() * 200), auto: false, now: at(today, back, 12, 15) });
      e.demo = true;
      out.push(e);
    }
    // Ab und zu etwas weggeworfen
    if (wd === 6 && rand() < 0.6) {
      const it = P.brot;
      const product = { id: 'demo:brot', kind: 'barcode', name: it.name, brand: 'Beispiel', grams: it.grams, edible: 1, per100: it.per100 };
      const e = makeEntry({ type: 'waste', product, per100: it.per100, grams: 100 + Math.round(rand() * 150), now: at(today, back, 20) });
      e.demo = true;
      out.push(e);
    }
  }
  // Nichts in der Zukunft
  return out.filter((e) => new Date(e.ts) <= today);
}
