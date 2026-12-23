// Dialog: Produkt neu anlegen, prüfen (Open Food Facts) oder bearbeiten.

import * as db from './db.js';
import * as refdb from './refdb.js';
import { parseMultipack, plausibility, profileFor, recalcEntry, isVariableWeight } from './calc.js';
import { NUTRIENTS, LABEL_KEYS, fmtAmount } from './nutrients.js';
import { bookPurchase } from './booking.js';
import { pickRef } from './ref-picker.js';
import { scanCooldown, rememberLater } from './scan.js';
import { $, fmt, toast, refresh, ask, goHistory } from './ui.js';

const dlg = $('#product-dialog');
const form = $('#product-form');
let formProduct = null;
let formMode = 'new';
let formRef = null;      // aktuell gewähltes Referenz-Lebensmittel (Objekt)
let formOnSaved = null;  // Callback nach dem Speichern
let formOpts = {};       // { bookAt: Date } – Buchungszeit (vorgemerkte Barcodes)

// Nährwertfelder einmalig erzeugen
(function buildNutrientFields() {
  const labelBox = $('#pf-label-fields');
  const moreBox = $('#pf-more-fields');
  for (const n of NUTRIENTS) {
    if (n.key === 'kcal' || n.key === 'alcohol' || n.key === 'water') continue;
    const label = document.createElement('label');
    label.textContent = `${n.label} (${n.unit})`;
    const input = document.createElement('input');
    input.name = 'n_' + n.key;
    input.type = 'number';
    input.step = 'any';
    input.min = '0';
    input.inputMode = 'decimal';
    label.appendChild(input);
    (LABEL_KEYS.includes(n.key) ? labelBox : moreBox).appendChild(label);
  }
})();

function setVal(name, v) {
  form.elements[name].value = v == null || Number.isNaN(v) ? '' : v;
}

function numVal(name) {
  const v = form.elements[name].value;
  return v === '' ? null : Number(v);
}

// Referenzwerte als Platzhalter anzeigen
function showRef(ref) {
  formRef = ref;
  $('#pf-ref-name').textContent = ref ? ref.name : 'keine Referenz';
  $('#pf-ref-clear').hidden = !ref;
  for (const n of NUTRIENTS) {
    const input = form.elements['n_' + n.key];
    if (!input) continue;
    const v = ref ? ref.values[n.key] : null;
    input.placeholder = v != null ? fmtAmount(v) : '';
  }
  const needKcal = !ref && formProduct && formProduct.kind !== 'meal';
  $('#kcal-req').hidden = !needKcal;
  form.elements.n_kcal.required = needKcal;
  // Neues Produkt ohne eigene kcal: Die Werte kommen aus dem BLS und gelten pro
  // 100 g essbarem Anteil. Dann auch dessen Anteil übernehmen (Schale, Knochen …).
  const pctEl = form.elements.ediblePct;
  if (ref && ref.edible < 1 && formMode === 'new' && form.elements.n_kcal.value === '' &&
      (pctEl.value === '' || Number(pctEl.value) === 100)) {
    setVal('ediblePct', Math.round(ref.edible * 1000) / 10);
  }
  updateEggs();
}

// ================================================================ Eier

// Eierpackungen nennen Stück statt Gramm und meist keine Nährwerte.
// Typisches Gewicht mit Schale je Gewichtsklasse (EU: S < 53, M 53–63, L 63–73, XL ≥ 73 g).
export const EGG_GRAMS = { S: 50, M: 58, L: 68, XL: 76 };
const EGG_REF = 'bls:E111100'; // Hühnerei roh (88 % essbar)
const EGG_CAT = /^en:(fresh-|free-range-|organic-|barn-|cage-|large-|medium-)?(chicken-)?eggs$/;

export function looksLikeEggs({ name, categories, refId, eggCount }) {
  if (eggCount) return true;
  const cats = categories || [];
  if (cats.some((c) => /chocolate|easter|confection/.test(c))) return false;
  if (refId === EGG_REF || cats.some((c) => EGG_CAT.test(c))) return true;
  return /\beier\b/i.test(name || '') && !/schoko|likör|nudel|osterei/i.test(name || '');
}

// Anzahl aus der Mengenangabe („10 Stück“, „10 Eier“, „6“)
export function eggCountFrom(quantityText, grams) {
  const m = String(quantityText || '').match(/(\d+)\s*(stück|stk|st\b|eier|x\b|$)/i);
  if (m && Number(m[1]) > 0 && Number(m[1]) <= 60) return Number(m[1]);
  if (grams > 0 && grams <= 30) return grams; // „10“ ohne Einheit
  return null;
}

let eggsShown = false;
function updateEggs() {
  const box = $('#pf-eggs');
  const show = !!formProduct && formProduct.kind === 'barcode' && looksLikeEggs({
    name: form.elements.name.value, categories: formProduct.categories,
    refId: formRef ? formRef.id : null, eggCount: formProduct.eggCount,
  });
  box.hidden = !show;
  if (show && !eggsShown) {
    // erstmals erkannt: Anzahl und Größe vorbelegen; Gewicht nur, wenn noch keins
    // (oder nur die Stückzahl) drinsteht
    const g = numVal('grams');
    const count = formProduct.eggCount || eggCountFrom(formProduct.quantityText, g) || 10;
    setVal('eggCount', count);
    form.elements.eggSize.value = formProduct.eggSize || 'M';
    if (!(g > 30)) applyEggs();
    else eggSummary();
  }
  eggsShown = show;
}

function eggSummary() {
  const n = numVal('eggCount') || 0;
  const per = EGG_GRAMS[form.elements.eggSize.value] || EGG_GRAMS.M;
  $('#pf-eggs-sum').textContent = n ? `${fmt(n)} × ${per} g ≈ ${fmt(n * per)} g mit Schale` : '';
}

async function applyEggs() {
  const n = numVal('eggCount') || 0;
  if (n > 0) {
    setVal('grams', n * (EGG_GRAMS[form.elements.eggSize.value] || EGG_GRAMS.M));
    form.elements.grams.classList.remove('missing');
  }
  eggSummary();
  if (!formRef) {
    let ref = null;
    try { ref = await refdb.getRef(EGG_REF); } catch (_) { /* offline */ }
    if (ref && !formRef && formProduct) { showRef(ref); updateSuggestion(); }
  } else if (formRef.id === EGG_REF && form.elements.n_kcal.value === '' && Number(form.elements.ediblePct.value) === 100) {
    setVal('ediblePct', Math.round(formRef.edible * 1000) / 10);
  }
}

form.elements.eggCount.addEventListener('input', applyEggs);
form.elements.eggSize.addEventListener('change', applyEggs);

// Vorschlag für die Referenz: bei Produkten aus Open Food Facts über deren
// Kategorien, bei selbst eingetippten Produkten über den Namen (bester Treffer).
// Referenz über die OFF-Kategorie. Bei allgemeinen Kategorien (Brot, Wurst, Käse)
// genauer über den Namen, aber nur in derselben BLS-Hauptgruppe.
async function categoryRef(name, categories) {
  const m = await refdb.categoryMatch(categories);
  if (!m) return null;
  if (m.generic && name) {
    const hit = (await refdb.search(name, { mode: 'all', limit: 1 }))[0];
    if (hit && hit.id[4] === m.ref.id[4]) return hit;
  }
  return m.ref;
}

async function suggestRef(name, categories) {
  // Kategorie zuerst; kennt die App sie nicht, Vorschlag über den Namen
  // (nur als Knopf, nicht automatisch: „Ritter Sport Vollmilch“ ist keine Milch)
  const byCat = await categoryRef(name, categories);
  if (byCat) return byCat;
  if (!name || name.trim().length < 3) return null;
  const hits = await refdb.search(name, { mode: 'all', limit: 1 });
  return hits[0] || null;
}

let suggestSeq = 0;
async function updateSuggestion() {
  const box = $('#pf-ref-suggest');
  if (formRef || !formProduct || formProduct.kind === 'meal') { box.hidden = true; return; }
  const seq = ++suggestSeq;
  let s = null;
  try { s = await suggestRef(form.elements.name.value, formProduct.categories); } catch (_) { /* offline */ }
  if (seq !== suggestSeq || formRef) return; // veraltet
  box.hidden = !s;
  if (s) {
    const btn = $('#pf-ref-suggest-btn');
    btn.textContent = s.name + ' übernehmen';
    btn.onclick = () => { showRef(s); updateSuggestion(); };
  }
}

let suggestTimer = null;
form.elements.name.addEventListener('input', () => {
  clearTimeout(suggestTimer);
  suggestTimer = setTimeout(() => { updateSuggestion(); updateEggs(); }, 250);
});

// product: Produktdaten; mode: 'new' | 'edit'; note: { text, warn, offline } oder null;
// onSaved(p): nach dem Speichern (auch nach „Ignorieren“);
// opts.bookAt: Zeitpunkt der Buchung, wenn nicht jetzt
export async function openProductForm(product, mode, note, onSaved, opts = {}) {
  formProduct = { ...product, per100: { ...(product.per100 || {}) } };
  formMode = mode;
  formOnSaved = onSaved || null;
  formOpts = opts;
  form.reset();
  eggsShown = false;
  $('#pf-eggs').hidden = true;
  const kind = formProduct.kind || 'barcode';

  // Felder je nach Art ein-/ausblenden
  form.querySelectorAll('[data-kinds]').forEach((x) => {
    x.hidden = !x.dataset.kinds.split(' ').includes(kind);
  });

  const titles = {
    barcode: mode === 'edit' ? 'Produkt bearbeiten' : 'Neues Produkt',
    loose: mode === 'edit' ? 'Lebensmittel ohne Barcode' : 'Neues Lebensmittel ohne Barcode',
    meal: mode === 'edit' ? 'Favorit bearbeiten' : 'Neuer Favorit (auswärts)',
  };
  $('#pf-title').textContent = titles[kind];
  const noteEl = $('#pf-note');
  noteEl.textContent = note ? note.text : '';
  noteEl.className = 'note' + (note && note.warn ? ' warn' : '');
  noteEl.hidden = !note;
  $('#pf-barcode').textContent = formProduct.barcode ? `Barcode: ${formProduct.barcode}` : '';
  // „N Buchungen anzeigen“: springt in den Verlauf, gefiltert auf dieses Produkt
  const hBtn = $('#pf-history');
  hBtn.hidden = true;
  if (mode === 'edit' && formProduct.id) {
    const n = (await db.allEntries()).filter((e) => e.productId === formProduct.id).length;
    if (n) {
      hBtn.textContent = `${n} ${n === 1 ? 'Buchung' : 'Buchungen'} anzeigen`;
      hBtn.hidden = false;
      hBtn.onclick = () => goHistory(formProduct.id);
    }
  }

  setVal('name', formProduct.name);
  setVal('brand', formProduct.brand);
  setVal('grams', formProduct.grams);
  setVal('drainedGrams', formProduct.drainedGrams);
  setVal('portionKcal', formProduct.portionKcal);
  setVal('ediblePct', Math.round((formProduct.edible == null ? 1 : formProduct.edible) * 1000) / 10);
  setVal('alcoholVol', formProduct.alcoholVol);
  setVal('spreadDays', formProduct.spreadDays);
  for (const n of NUTRIENTS) {
    if (form.elements['n_' + n.key]) setVal('n_' + n.key, formProduct.per100[n.key]);
  }
  form.elements.isAlcohol.checked = !!formProduct.isAlcohol;
  // Theken-Barcode (beginnt mit 2): immer wechselndes Gewicht
  const storeCode = isVariableWeight({ kind: formProduct.kind, id: formProduct.id, barcode: formProduct.barcode });
  form.elements.variableWeight.checked = isVariableWeight(formProduct);
  form.elements.variableWeight.disabled = storeCode;
  form.elements.ignored.checked = !!formProduct.ignored;
  form.elements.name.required = true;
  form.elements.grams.required = kind === 'barcode';
  form.elements.portionKcal.required = kind === 'meal';

  // Multipack-Frage nur bei neuen Produkten, einmalig
  const mp = mode === 'new' && kind === 'barcode'
    ? (formProduct.multipack || parseMultipack(formProduct.quantityText)) : null;
  const mpBox = $('#pf-multipack');
  mpBox.hidden = !mp;
  if (mp) {
    const total = mp.count * mp.unitGrams;
    $('#mp-pack').textContent = `Ganze Packung: ${mp.count} × ${fmt(mp.unitGrams)} g = ${fmt(total)} g`;
    $('#mp-unit').textContent = `Ein Stück: ${fmt(mp.unitGrams)} g`;
    form.elements.mp.value = 'pack';
    setVal('grams', total);
    form.elements.mp.forEach((r) => {
      r.onchange = () => setVal('grams', r.value === 'pack' ? total : mp.unitGrams);
    });
  }

  let ref = null;
  try { ref = await refdb.getRef(formProduct.refId); } catch (_) { /* offline */ }
  // Neues Produkt aus Open Food Facts: passende Referenz über die Kategorie vorbelegen
  if (!ref && mode === 'new' && formProduct.categories) {
    try { ref = await categoryRef(formProduct.name, formProduct.categories); } catch (_) { /* offline */ }
  }
  showRef(ref);
  updateSuggestion();

  // Fehlende Pflichtfelder markieren
  for (const f of ['name', 'grams', 'n_kcal', 'portionKcal']) {
    const x = form.elements[f];
    x.classList.toggle('missing', mode === 'new' && x.required && x.value === '' && !x.closest('[hidden]'));
  }

  $('#pf-ignore').hidden = !(mode === 'new' && kind === 'barcode');
  $('#pf-later').hidden = !(note && note.offline && mode === 'new' && kind === 'barcode');
  $('#pf-delete').hidden = mode !== 'edit';
  $('#pf-ignored-row').hidden = !(mode === 'edit' && kind === 'barcode');
  $('#pf-save').textContent = mode === 'new' && kind === 'barcode' ? 'Speichern & buchen' : 'Speichern';

  updatePlaus();
  dlg.showModal();
  if (mode === 'new') {
    const first = ['name', 'grams', 'n_kcal', 'portionKcal']
      .map((f) => form.elements[f]).find((x) => x.required && x.value === '' && !x.closest('[hidden]'));
    if (first) setTimeout(() => first.focus(), 50);
  }
}

// Offensichtliche Fehler in den Nährwerten anzeigen (z. B. kJ statt kcal)
function plausWarnings() {
  if (!formProduct || formProduct.kind === 'meal') return [];
  const per100 = {};
  for (const k of ['kcal', 'fat', 'satFat', 'carbs', 'sugar', 'fiber', 'protein', 'salt']) {
    const v = numVal('n_' + k);
    if (v != null) per100[k] = v;
  }
  return plausibility(per100, numVal('alcoholVol'));
}

function updatePlaus() {
  const box = $('#pf-plaus');
  const w = plausWarnings();
  $('#pf-plaus-box').hidden = !w.length;
  box.textContent = w.length ? 'Bitte prüfen: ' + w.join(' ') : '';
  if (w.length) $('#pf-label-fields').closest('details').open = true;
}

let plausTimer = null;
form.addEventListener('input', () => { clearTimeout(plausTimer); plausTimer = setTimeout(updatePlaus, 300); });

function readForm() {
  const p = { ...formProduct };
  p.name = form.elements.name.value.trim();
  if (p.kind === 'meal') {
    p.portionKcal = numVal('portionKcal');
    return p;
  }
  p.per100 = {};
  for (const n of NUTRIENTS) {
    if (!form.elements['n_' + n.key]) continue;
    const v = numVal('n_' + n.key);
    if (v != null) p.per100[n.key] = v;
  }
  const pctV = numVal('ediblePct');
  p.edible = pctV == null ? 1 : Math.min(Math.max(pctV, 1), 100) / 100;
  p.refId = formRef ? formRef.id : null;
  p.alcoholVol = numVal('alcoholVol');
  const sd = Math.round(numVal('spreadDays') || 0);
  p.spreadDays = sd > 1 ? Math.min(sd, 365) : null;
  p.isAlcohol = form.elements.isAlcohol.checked || (p.alcoholVol != null && p.alcoholVol > 0.5);
  if (p.kind === 'barcode') {
    p.brand = form.elements.brand.value.trim();
    p.grams = numVal('grams');
    p.drainedGrams = numVal('drainedGrams');
    p.ignored = formMode === 'new' ? false : form.elements.ignored.checked;
    if (form.elements.variableWeight.checked) p.variableWeight = true;
    else delete p.variableWeight;
    if (!$('#pf-multipack').hidden) p.multipackChoice = form.elements.mp.value;
    if (!$('#pf-eggs').hidden && numVal('eggCount') > 0) {
      p.eggCount = numVal('eggCount');
      p.eggSize = form.elements.eggSize.value;
    } else {
      delete p.eggCount;
      delete p.eggSize;
    }
  }
  delete p.multipack;
  return p;
}

// Produkt geändert (Werte korrigiert, Vorrat …): bisherige Buchungen neu berechnen?
// Sonst gelten die neuen Werte erst ab dem nächsten Einkauf (jede Buchung merkt
// sich die Werte von damals).
async function offerRecalc(p) {
  if (p.kind === 'meal') return;
  let ref = null;
  try { ref = await refdb.getRef(p.refId); } catch (_) { /* offline */ }
  const per100 = profileFor(p, ref);
  const changed = (await db.allEntries())
    .filter((e) => e.productId === p.id)
    .map((e) => recalcEntry(e, p, per100, ref ? ref.name : ''))
    .filter(Boolean);
  if (!changed.length) return;
  const before = changed.length === 1 ? 'Die bisherige Buchung' : `Die ${changed.length} bisherigen Buchungen`;
  if (!(await ask(`${before} von „${p.name}“ ${changed.length === 1 ? 'nutzt' : 'nutzen'} noch die alten Werte. ` +
    'Mit den neuen Werten neu berechnen?', { ok: 'Neu berechnen', cancel: 'Nur künftige' }))) return;
  for (const e of changed) await db.putEntry(e);
  toast(changed.length === 1 ? 'Buchung neu berechnet' : `${changed.length} Buchungen neu berechnet`);
}

function closeForm() {
  dlg.close();
  formProduct = null;
  scanCooldown();
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  // Pflichtfelder prüfen (nur sichtbare)
  const invalid = [...form.elements].find((x) => x.willValidate && !x.closest('[hidden]') && !x.checkValidity());
  if (invalid) { invalid.reportValidity(); invalid.focus(); return; }
  const warn = plausWarnings();
  if (warn.length && !(await ask(warn.join('\n\n') + '\n\nTrotzdem speichern?', { ok: 'Trotzdem speichern', cancel: 'Korrigieren' }))) return;
  const p = readForm();
  await db.putProduct(p);
  const mode = formMode;
  const onSaved = formOnSaved;
  closeForm();
  if (mode === 'new' && p.kind === 'barcode') await bookPurchase(p, formOpts.bookAt || new Date());
  else toast(`${p.name} gespeichert`);
  if (mode === 'edit') await offerRecalc(p);
  refresh();
  if (onSaved) onSaved(p);
});

$('#pf-cancel').addEventListener('click', closeForm);

$('#pf-ignore').addEventListener('click', async () => {
  const p = readForm();
  p.ignored = true;
  if (!p.name) p.name = p.barcode ? `Unbekannt (${p.barcode})` : 'Unbekannt';
  await db.putProduct(p);
  const onSaved = formOnSaved;
  closeForm();
  toast(`${p.name} wird künftig ignoriert`);
  refresh();
  if (onSaved) onSaved(p);
});

// Ohne Verbindung: Barcode mit Zeitpunkt merken, Daten später nachsehen
$('#pf-later').addEventListener('click', async () => {
  const code = formProduct.barcode;
  closeForm();
  await rememberLater(code);
  toast('Vorgemerkt. Sobald du wieder Netz hast, kannst du es im Tab „Scannen“ nachsehen.');
});

$('#pf-delete').addEventListener('click', async () => {
  if (!(await ask('Aus der Liste löschen? Bisherige Buchungen bleiben erhalten.', { ok: 'Löschen', danger: true }))) return;
  await db.deleteProduct(formProduct.id);
  closeForm();
  toast('Gelöscht');
  refresh();
});

$('#pf-ref-pick').addEventListener('click', async () => {
  const ref = await pickRef(formProduct && formProduct.kind === 'barcode' ? '' : form.elements.name.value,
    formProduct && formProduct.kind === 'loose' ? 'shop' : 'all');
  if (ref) { showRef(ref); updateSuggestion(); }
});

$('#pf-ref-clear').addEventListener('click', () => { showRef(null); updateSuggestion(); });

dlg.addEventListener('cancel', () => { formProduct = null; scanCooldown(); });
