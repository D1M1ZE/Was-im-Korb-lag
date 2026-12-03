// Dialog: Produkt neu anlegen, prüfen (Open Food Facts) oder bearbeiten.

import * as db from './db.js';
import * as refdb from './refdb.js';
import { parseMultipack } from './calc.js';
import { NUTRIENTS, LABEL_KEYS, fmtAmount } from './nutrients.js';
import { bookPurchase, lastPurchase } from './booking.js';
import { pickRef } from './ref-picker.js';
import { scanCooldown, rememberLater } from './scan.js';
import { $, fmt, toast, refresh, ask } from './ui.js';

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
}

// Vorschlag für die Referenz: bei Produkten aus Open Food Facts über deren
// Kategorien, bei selbst eingetippten Produkten über den Namen (bester Treffer).
async function suggestRef(name, categories) {
  if (categories && categories.length) return refdb.refForCategories(categories);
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
  suggestTimer = setTimeout(updateSuggestion, 250);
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
    try { ref = await refdb.refForCategories(formProduct.categories); } catch (_) { /* offline */ }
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

  dlg.showModal();
  if (mode === 'new') {
    const first = ['name', 'grams', 'n_kcal', 'portionKcal']
      .map((f) => form.elements[f]).find((x) => x.required && x.value === '' && !x.closest('[hidden]'));
    if (first) setTimeout(() => first.focus(), 50);
  }
}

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
    if (!$('#pf-multipack').hidden) p.multipackChoice = form.elements.mp.value;
  }
  delete p.multipack;
  return p;
}

// Vorrat am Produkt geändert: auch für den letzten Einkauf übernehmen?
// (Sonst gilt die Änderung erst ab dem nächsten Einkauf.)
async function offerSpreadForLast(p) {
  const last = await lastPurchase(p.id);
  if (!last || (last.snap.spreadDays || null) === (p.spreadDays || null)) return;
  const when = new Date(last.ts).toLocaleDateString('de-DE');
  const text = p.spreadDays
    ? `Auch den letzten Einkauf vom ${when} auf ${p.spreadDays} Tage verteilen?`
    : `Beim letzten Einkauf vom ${when} die Verteilung auf ${last.snap.spreadDays} Tage auch entfernen?`;
  if (!(await ask(text, { ok: 'Ja', cancel: 'Nur künftige' }))) return;
  const snap = { ...last.snap };
  if (p.spreadDays) snap.spreadDays = p.spreadDays;
  else delete snap.spreadDays;
  await db.putEntry({ ...last, snap });
  toast('Letzter Einkauf angepasst');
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
  const p = readForm();
  const spreadBefore = formProduct.spreadDays || null;
  await db.putProduct(p);
  const mode = formMode;
  const onSaved = formOnSaved;
  closeForm();
  if (mode === 'new' && p.kind === 'barcode') await bookPurchase(p, formOpts.bookAt || new Date());
  else toast(`${p.name} gespeichert`);
  if (mode === 'edit' && (p.spreadDays || null) !== spreadBefore) await offerSpreadForLast(p);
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
