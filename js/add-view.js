// Tab „Eintragen“: ohne Barcode, auswärts (Favoriten), weggeworfen.

import * as db from './db.js';
import * as refdb from './refdb.js';
import { kcalFor, mealProfiles, learnedKcal, effectiveGrams } from './calc.js';
import { profileOf, bookLoose, lastPurchase, wasteProfile, bookWaste } from './booking.js';
import { askAmount } from './amount.js';
import { openProductForm } from './product-form.js';
import { refLi } from './ref-picker.js';
import { openMeal } from './meal-dialog.js';
import { $, fmt, li, headLi, emptyLi } from './ui.js';

// ================================================================ Ohne Barcode

function looseIdFor(refId) {
  return 'loose:' + refId;
}

async function chooseLoose(item) {
  // item: eigenes Produkt (kind loose) oder Referenz aus dem BLS
  let product = item.kind === 'loose' ? item : await db.getProduct(looseIdFor(item.id));
  const isNew = !product;
  if (isNew) {
    product = {
      id: looseIdFor(item.id), kind: 'loose', name: item.name, refId: item.id,
      edible: item.edible, per100: {}, isAlcohol: (item.values.alcohol || 0) > 0.5, alcoholVol: null,
      source: 'bls', ignored: false,
    };
  }
  const { per100 } = await profileOf(product);
  const lastUse = await lastPurchase(product.id);
  askAmount({
    title: product.name,
    info: `${fmt(per100.kcal || 0)} kcal pro 100 g essbarem Anteil. Gewicht wie gekauft eingeben.`,
    valueLabel: 'Gramm (wie gekauft)',
    value: lastUse ? lastUse.grams : '',
    edible: product.edible,
    preview: (g, ed) => g ? `≈ ${fmt(kcalFor(g, ed, per100.kcal || 0))} kcal (${fmt(g * ed)} g essbar)` : '',
    ok: async (g, ed) => {
      if (isNew || ed !== product.edible) {
        product.edible = ed; // Anteil merken
        await db.putProduct(product);
      }
      await bookLoose(product, g, ed);
      $('#loose-search').value = '';
      renderLoose();
    },
  });
}

let looseSeq = 0;
export async function renderLoose() {
  const ul = $('#loose-list');
  const q = $('#loose-search').value.trim();
  const qn = q.toLowerCase();
  const seq = ++looseSeq;
  const own = (await db.allProducts())
    .filter((p) => p.kind === 'loose' && (!qn || p.name.toLowerCase().includes(qn)))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const ownRefIds = new Set(own.map((p) => p.refId));
  let refs = [];
  let offline = false;
  if (q) {
    try { refs = (await refdb.search(q, { mode: 'shop' })).filter((r) => !ownRefIds.has(r.id)); }
    catch (_) { offline = true; }
  }
  if (seq !== looseSeq) return;
  ul.replaceChildren();

  if (own.length) {
    ul.appendChild(headLi('Meine'));
    for (const p of own) {
      ul.appendChild(li({
        name: p.name,
        sub: (p.edible < 1 ? `${fmt(p.edible * 100)} % essbar` : 'ohne Barcode'),
        onClick: () => chooseLoose(p),
        onEdit: () => openProductForm(p, 'edit', null, () => renderLoose()),
      }));
    }
  }
  if (refs.length) {
    ul.appendChild(headLi('Bundeslebensmittelschlüssel'));
    for (const r of refs) ul.appendChild(refLi(r, () => chooseLoose(r)));
  }
  if (offline) ul.appendChild(emptyLi('Nährwertdatenbank nicht verfügbar (offline?).'));
  else if (!q && !own.length) ul.appendChild(emptyLi('Lebensmittel eintippen, z. B. Banane, Kotelett, Brötchen.'));
  else if (q && !own.length && !refs.length) ul.appendChild(emptyLi('Nichts gefunden.'));
}

$('#loose-search').addEventListener('input', () => renderLoose());
$('#loose-new').addEventListener('click', () => {
  openProductForm({
    id: 'loose:own:' + Date.now().toString(36), kind: 'loose', name: $('#loose-search').value.trim(),
    edible: 1, per100: {}, refId: null, source: 'manual', ignored: false,
  }, 'new', null, () => renderLoose());
});

// ================================================================ Auswärts

const DEFAULT_MEALS = [
  { name: 'Kantine Mittag', portionKcal: 700 },
  { name: 'Restaurant', portionKcal: 1000 },
  { name: 'Lieferdienst', portionKcal: 1000 },
];

export async function seedMeals() {
  if (await db.getMeta('mealsSeeded')) return;
  for (const [i, m] of DEFAULT_MEALS.entries()) {
    await db.putProduct({ id: 'meal:default' + i, kind: 'meal', name: m.name, portionKcal: m.portionKcal, per100: {}, edible: 1, seeded: true });
  }
  await db.setMeta('mealsSeeded', true);
}

export async function renderMeals() {
  const ul = $('#meal-list');
  const all = await db.allEntries();
  const profiles = mealProfiles(all);
  const meals = (await db.allProducts()).filter((p) => p.kind === 'meal')
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
  ul.replaceChildren();
  if (!meals.length) ul.appendChild(emptyLi('Noch keine Favoriten.'));
  for (const m of meals) {
    const lk = learnedKcal(profiles, m.id);
    const own = profiles.by.get(m.id);
    ul.appendChild(li({
      name: m.name,
      sub: own ? `${own.count}× mit Gericht angegeben` + (lk != null ? ' · kcal gelernt' : '') : null,
      right: `${fmt(lk != null ? lk : m.portionKcal || 0)} kcal`,
      onClick: () => openMeal(m),
      onEdit: () => openProductForm(m, 'edit', null, () => renderMeals()),
    }));
  }
}

$('#meal-new').addEventListener('click', () => {
  openProductForm({ id: 'meal:' + Date.now().toString(36), kind: 'meal', name: '', portionKcal: null, per100: {}, edible: 1 },
    'new', null, () => renderMeals());
});

// ================================================================ Weggeworfen

export async function renderWaste() {
  const ul = $('#waste-list');
  const qn = $('#waste-search').value.trim().toLowerCase();
  const entries = await db.allEntries();
  const lastBought = new Map();
  for (const e of entries) {
    if (e.type !== 'purchase' && e.type !== 'loose') continue;
    if (!lastBought.has(e.productId) || lastBought.get(e.productId) < e.ts) lastBought.set(e.productId, e.ts);
  }
  const products = (await db.allProducts())
    .filter((p) => p.kind !== 'meal' && !p.ignored)
    .filter((p) => !qn || `${p.name} ${p.brand || ''}`.toLowerCase().includes(qn))
    // zuletzt gekaufte zuerst
    .sort((a, b) => (lastBought.get(b.id) || '').localeCompare(lastBought.get(a.id) || '') || a.name.localeCompare(b.name, 'de'));
  ul.replaceChildren();
  if (!products.length) ul.appendChild(emptyLi(qn ? 'Nichts gefunden.' : 'Noch keine Produkte.'));
  for (const p of products.slice(0, 100)) {
    const lb = lastBought.get(p.id);
    ul.appendChild(li({
      name: p.name + (p.brand ? ` · ${p.brand}` : ''),
      sub: lb ? `zuletzt gekauft ${new Date(lb).toLocaleDateString('de-DE')}` : 'noch nicht gekauft',
      onClick: () => chooseWaste(p),
    }));
  }
}

async function chooseWaste(product) {
  const w = await wasteProfile(product);
  // Mehr wegwerfen als gekauft ist fast immer ein Tippfehler (z. B. 2500 statt 250)
  const bought = w.lastGrams || effectiveGrams(product) || null;
  const tooMuch = (g) => bought && g > bought;
  askAmount({
    title: `Weggeworfen: ${product.name}`,
    info: `Restgewicht in Gramm. Essbarer Anteil ${fmt(w.edible * 100)} %.` +
      (bought ? ` Gekauft: ${fmt(bought)} g.` : ''),
    valueLabel: 'Restgewicht (g)',
    value: '',
    edible: null,
    preview: (g) => g ? `− ${fmt(kcalFor(g, w.edible, w.per100.kcal || 0))} kcal` +
      (tooMuch(g) ? ` · mehr als gekauft (${fmt(bought)} g)!` : '') : '',
    check: (g) => tooMuch(g)
      ? `${fmt(g)} g ist mehr, als du gekauft hast (${fmt(bought)} g). Vertippt?` : null,
    ok: async (g) => {
      await bookWaste(product, g);
      $('#waste-search').value = '';
      renderWaste();
    },
  });
}

$('#waste-search').addEventListener('input', renderWaste);
