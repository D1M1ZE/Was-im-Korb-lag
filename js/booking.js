// Buchen: Einkauf, ohne Barcode, weggeworfen. Speichert die Buchung und zeigt
// „Rückgängig“ an.

import * as db from './db.js';
import * as refdb from './refdb.js';
import { makeEntry, profileFor, isVariableWeight, amountsFor } from './calc.js';
import { askAmount } from './amount.js';
import { fmt, toast, beep, refresh } from './ui.js';

export async function profileOf(product) {
  let ref = null;
  try { ref = await refdb.getRef(product.refId); } catch (e) { console.warn(e); }
  return { per100: profileFor(product, ref), refName: ref ? ref.name : '' };
}

export async function saveEntry(entry, label) {
  await db.addEntry(entry);
  beep(true);
  const kcalText = `${entry.type === 'waste' ? '−' : ''}${fmt(entry.kcal)} kcal`;
  toast(`✓ ${label || entry.snap.name}: ${kcalText}`, 'Rückgängig', async () => {
    await db.deleteEntry(entry.id);
    toast(`${entry.snap.name} entfernt`);
    refresh();
  });
  refresh();
  return entry;
}

// Buchung löschen, mit „Rückgängig“. Holt die gespeicherte Fassung, damit beim
// Wiederherstellen keine angezeigten Schätzungen mitgespeichert werden.
export async function removeEntry(id) {
  const e = await db.getEntry(id);
  if (!e) return;
  await db.deleteEntry(id);
  toast(`${e.snap.name} gelöscht`, 'Rückgängig', async () => {
    await db.putEntry(e);
    toast(`${e.snap.name} wiederhergestellt`);
    refresh();
  });
  refresh();
}

// grams: nur bei wechselndem Gewicht (Theke), sonst gilt die Packungsgröße
export async function bookPurchase(product, now = new Date(), grams = null) {
  const { per100, refName } = await profileOf(product);
  return saveEntry(makeEntry({ type: 'purchase', product, per100, refName, grams, now }));
}

// Einkauf aus dem Scan: bei wechselndem Gewicht (Frischetheke) erst nach dem
// Gewicht vom Etikett fragen, vorbelegt mit dem letzten Mal
export async function bookScanned(product, now = new Date()) {
  if (!isVariableWeight(product)) return bookPurchase(product, now);
  const { per100 } = await profileOf(product);
  const last = await lastPurchase(product.id);
  const edible = product.edible == null ? 1 : Number(product.edible);
  askAmount({
    title: product.name,
    info: 'Gewicht steht auf dem Etikett (jede Packung ist anders).' + (last ? ` Letztes Mal: ${fmt(last.grams)} g.` : ''),
    value: last ? last.grams : product.grams,
    preview: (g) => `${fmt(amountsFor(g, edible, per100).kcal || 0)} kcal`,
    ok: (g) => bookPurchase(product, now, g),
  });
  return null;
}

export async function bookLoose(product, grams, edible) {
  const { per100, refName } = await profileOf(product);
  return saveEntry(makeEntry({ type: 'loose', product, per100, refName, grams, edible }));
}

// Weggeworfen: Werte des letzten Kaufs verwenden (so wie gekauft), sonst aktuelle.
export async function lastPurchase(productId) {
  const entries = (await db.allEntries())
    .filter((e) => e.productId === productId && (e.type === 'purchase' || e.type === 'loose'))
    .sort((a, b) => b.ts.localeCompare(a.ts));
  return entries[0] || null;
}

export async function wasteProfile(product) {
  const last = await lastPurchase(product.id);
  if (last && last.snap.per100) {
    return { per100: last.snap.per100, refName: last.snap.refName, edible: last.snap.edible, lastGrams: last.grams };
  }
  const p = await profileOf(product);
  return { ...p, edible: product.edible, lastGrams: null };
}

export async function bookWaste(product, grams) {
  const w = await wasteProfile(product);
  return saveEntry(makeEntry({ type: 'waste', product, per100: w.per100, refName: w.refName, grams, edible: w.edible }));
}
