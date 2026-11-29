import * as db from './db.js';
import * as scanner from './scanner.js';
import * as refdb from './refdb.js';
import { lookup } from './off.js';
import {
  sign, makeEntry, profileFor, localDate, parseMultipack, totals, effectiveGrams, kcalFor,
  makeMeal, mealProfiles, learnedKcal, withEstimates, LEARN_MIN, amountsFor, round1,
} from './calc.js';
import { demoEntries } from './demo.js';
import { NUTRIENTS, LABEL_KEYS, GROUPS, GROUP_LABELS, fmtAmount } from './nutrients.js';
import * as backup from './backup.js';
import * as stats from './stats.js';

const $ = (sel) => document.querySelector(sel);
// Zeitpunkt aus einem datetime-local-Feld. Unverändert → genauer Ausgangszeitpunkt;
// geändert → Sekunden/Millisekunden vom Ausgangszeitpunkt übernehmen, damit zwei
// Buchungen in derselben Minute unterscheidbar bleiben. null = ungültig.
function whenFrom(input, base) {
  const b = new Date(base);
  if (!input.value || input.value === toLocalInput(b)) return b;
  const d = new Date(input.value);
  if (Number.isNaN(d.getTime())) return null;
  d.setSeconds(b.getSeconds(), b.getMilliseconds());
  return d;
}

// Wert für <input type="datetime-local"> (lokale Zeit)
function toLocalInput(d) {
  const t = new Date(d);
  return `${localDate(t)}T${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
}

const fmt = (x, d = 0) => Number(x).toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d });

// ================================================================ Navigation

let currentView = 'scan';

function showView(name) {
  currentView = name;
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + name));
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
  if (name !== 'scan') stopCamera();
  renderCurrent();
}

document.querySelectorAll('.tabs button').forEach((b) => {
  b.addEventListener('click', () => showView(b.dataset.view));
});

let currentSeg = 'loose';
document.querySelectorAll('[data-seg]').forEach((b) => {
  b.addEventListener('click', () => {
    currentSeg = b.dataset.seg;
    document.querySelectorAll('[data-seg]').forEach((x) => x.classList.toggle('active', x === b));
    document.querySelectorAll('.seg').forEach((s) => s.classList.toggle('active', s.id === 'seg-' + currentSeg));
    renderCurrent();
  });
});

function renderCurrent() {
  if (currentView === 'history') { if (currentHSeg === 'stats') renderStats(); else renderHistory(); }
  if (currentView === 'products') renderProducts();
  if (currentView === 'add') {
    if (currentSeg === 'loose') renderLoose();
    if (currentSeg === 'meal') renderMeals();
    if (currentSeg === 'waste') renderWaste();
  }
}

// ================================================================ Toast & Feedback

let toastTimer = null;

function toast(text, actionLabel, action, ms = 5000) {
  $('#toast-text').textContent = text;
  const btn = $('#toast-action');
  btn.textContent = actionLabel || '';
  btn.onclick = action ? () => { hideToast(); action(); } : null;
  $('#toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, ms);
}

function hideToast() {
  $('#toast').hidden = true;
}

let audioCtx = null;
function beep(ok = true) {
  try {
    if (navigator.vibrate) navigator.vibrate(ok ? 60 : [40, 60, 40]);
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.frequency.value = ok ? 1200 : 400;
    g.gain.value = 0.08;
    o.connect(g).connect(audioCtx.destination);
    o.start();
    o.stop(audioCtx.currentTime + 0.09);
  } catch (_) { /* ohne Ton */ }
}

// ================================================================ Kamera

const video = $('#video');
const camBox = document.querySelector('.camera');
const camBtn = $('#cam-toggle');
const camMsg = $('#cam-msg');

async function startCamera() {
  camMsg.textContent = 'Kamera wird gestartet …';
  try {
    await scanner.start(video, onScan);
    camBox.classList.add('on');
    camBtn.textContent = 'Kamera aus';
    camMsg.textContent = 'Barcode in den Rahmen halten.';
    sessionStorage.setItem('cam', '1');
  } catch (err) {
    camBox.classList.remove('on');
    camBtn.textContent = 'Kamera starten';
    camMsg.textContent = cameraError(err);
  }
}

function stopCamera() {
  if (!scanner.isRunning()) return;
  scanner.stop();
  camBox.classList.remove('on');
  camBtn.textContent = 'Kamera starten';
  camMsg.textContent = '';
}

function cameraError(err) {
  const n = err && err.name;
  if (n === 'NotAllowedError') return 'Kamera-Zugriff verweigert. Bitte in den Browser-Einstellungen erlauben.';
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'Keine Kamera gefunden. Barcode kann unten eingetippt werden.';
  if (n === 'InsecureContext' || !window.isSecureContext) return 'Kamera braucht HTTPS.';
  return 'Kamera konnte nicht gestartet werden (' + (n || err) + ').';
}

camBtn.addEventListener('click', () => {
  if (scanner.isRunning()) { stopCamera(); sessionStorage.removeItem('cam'); }
  else startCamera();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopCamera();
  else if (currentView === 'scan' && sessionStorage.getItem('cam') && !anyDialogOpen()) startCamera();
});

// ================================================================ Scan-Logik

// Derselbe Code wird kurz nach einem Scan ignoriert, damit ein Produkt, das
// noch vor der Kamera liegt, nicht mehrfach gebucht wird. Für eine weitere
// Packung: Produkt kurz wegnehmen und neu scannen.
const COOLDOWN_MS = 2500;
let lastCode = null;
let lastCodeAt = 0;
let busy = false;

function anyDialogOpen() {
  return !!document.querySelector('dialog[open]');
}

function onScan(code) {
  const now = Date.now();
  if (code === lastCode && now - lastCodeAt < COOLDOWN_MS) {
    lastCodeAt = now; // solange es im Bild ist, bleibt die Sperre aktiv
    return;
  }
  if (busy || anyDialogOpen()) return;
  lastCode = code;
  lastCodeAt = now;
  handleCode(code);
}

async function handleCode(code) {
  busy = true;
  try {
    const product = await db.getProduct(code);
    if (product) {
      if (product.ignored) {
        beep(true);
        toast(`Ignoriert: ${product.name}`, 'Bearbeiten', () => openProductForm(product, 'edit'));
        return;
      }
      await bookPurchase(product);
      return;
    }

    // Unbekannt: bei Open Food Facts nachsehen
    beep(true);
    toast('Suche bei Open Food Facts …', null, null, 15000);
    const res = await lookup(code);
    hideToast();
    let data;
    let note;
    if (res.status === 'found') {
      data = res.data;
      const missing = missingFields(data);
      note = missing.length
        ? { text: `Gefunden, aber es fehlt: ${missing.join(', ')}. Bitte ergänzen (steht auf der Packung).`, warn: true }
        : { text: 'Neu aus Open Food Facts. Bitte kurz prüfen, die Daten können Fehler enthalten.', warn: false };
    } else {
      data = { id: code, barcode: code, kind: 'barcode', source: 'manual', edible: 1, ignored: false, per100: {} };
      note = res.status === 'offline'
        ? { text: 'Keine Verbindung zu Open Food Facts. Bitte Name, Gramm und kcal von der Packung eintragen.', warn: true }
        : { text: 'Produkt bei Open Food Facts unbekannt. Bitte Name, Gramm und kcal von der Packung eintragen.', warn: true };
    }
    openProductForm(data, 'new', note);
  } catch (err) {
    console.error(err);
    toast('Fehler: ' + err.message);
  } finally {
    busy = false;
  }
}

function missingFields(p) {
  const m = [];
  if (!p.name) m.push('Name');
  if (!(p.grams > 0)) m.push('Packungsgröße');
  if (p.per100.kcal == null) m.push('kcal');
  return m;
}

// ================================================================ Buchen

async function profileOf(product) {
  let ref = null;
  try { ref = await refdb.getRef(product.refId); } catch (e) { console.warn(e); }
  return { per100: profileFor(product, ref), refName: ref ? ref.name : '' };
}

async function saveEntry(entry, label) {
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

async function bookPurchase(product) {
  const { per100, refName } = await profileOf(product);
  return saveEntry(makeEntry({ type: 'purchase', product, per100, refName }));
}

async function bookLoose(product, grams, edible) {
  const { per100, refName } = await profileOf(product);
  return saveEntry(makeEntry({ type: 'loose', product, per100, refName, grams, edible }));
}

// Weggeworfen: Werte des letzten Kaufs verwenden (so wie gekauft), sonst aktuelle.
async function lastPurchase(productId) {
  const entries = (await db.allEntries())
    .filter((e) => e.productId === productId && (e.type === 'purchase' || e.type === 'loose'))
    .sort((a, b) => b.ts.localeCompare(a.ts));
  return entries[0] || null;
}

async function wasteProfile(product) {
  const last = await lastPurchase(product.id);
  if (last && last.snap.per100) {
    return { per100: last.snap.per100, refName: last.snap.refName, edible: last.snap.edible };
  }
  const p = await profileOf(product);
  return { ...p, edible: product.edible };
}

async function bookWaste(product, grams) {
  const w = await wasteProfile(product);
  return saveEntry(makeEntry({ type: 'waste', product, per100: w.per100, refName: w.refName, grams, edible: w.edible }));
}

// Manuelle Eingabe
$('#manual-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $('#manual-code');
  const code = input.value.replace(/\s+/g, '');
  if (!code) return;
  if (!/^\d+$/.test(code)) { toast('Barcode besteht nur aus Ziffern.'); return; }
  if (!scanner.validChecksum(code) && !(await db.getProduct(code))) {
    if (!confirm('Die Prüfziffer passt nicht. Vertippt? Trotzdem fortfahren?')) return;
  }
  input.value = '';
  input.blur();
  handleCode(code);
});

// ================================================================ Produktformular

const dlg = $('#product-dialog');
const form = $('#product-form');
let formProduct = null;
let formMode = 'new';
let formRef = null;      // aktuell gewähltes Referenz-Lebensmittel (Objekt)
let formOnSaved = null;  // Callback nach dem Speichern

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

async function openProductForm(product, mode, note, onSaved) {
  formProduct = { ...product, per100: { ...(product.per100 || {}) } };
  formMode = mode;
  formOnSaved = onSaved || null;
  form.reset();
  const kind = formProduct.kind || 'barcode';

  // Felder je nach Art ein-/ausblenden
  form.querySelectorAll('[data-kinds]').forEach((el) => {
    el.hidden = !el.dataset.kinds.split(' ').includes(kind);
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
    const el = form.elements[f];
    el.classList.toggle('missing', mode === 'new' && el.required && el.value === '' && !el.closest('[hidden]'));
  }

  $('#pf-ignore').hidden = !(mode === 'new' && kind === 'barcode');
  $('#pf-delete').hidden = mode !== 'edit';
  $('#pf-ignored-row').hidden = !(mode === 'edit' && kind === 'barcode');
  $('#pf-save').textContent = mode === 'new' && kind === 'barcode' ? 'Speichern & buchen' : 'Speichern';

  dlg.showModal();
  if (mode === 'new') {
    const first = ['name', 'grams', 'n_kcal', 'portionKcal']
      .map((f) => form.elements[f]).find((el) => el.required && el.value === '' && !el.closest('[hidden]'));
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
  const pct = numVal('ediblePct');
  p.edible = pct == null ? 1 : Math.min(Math.max(pct, 1), 100) / 100;
  p.refId = formRef ? formRef.id : null;
  p.alcoholVol = numVal('alcoholVol');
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

function closeForm() {
  dlg.close();
  formProduct = null;
  lastCodeAt = Date.now(); // nicht sofort denselben Code erneut erkennen
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  // Pflichtfelder prüfen (nur sichtbare)
  const invalid = [...form.elements].find((el) => el.willValidate && !el.closest('[hidden]') && !el.checkValidity());
  if (invalid) { invalid.reportValidity(); invalid.focus(); return; }
  const p = readForm();
  await db.putProduct(p);
  const mode = formMode;
  const onSaved = formOnSaved;
  closeForm();
  if (mode === 'new' && p.kind === 'barcode') await bookPurchase(p);
  else toast(`${p.name} gespeichert`);
  refresh();
  if (onSaved) onSaved(p);
});

$('#pf-cancel').addEventListener('click', closeForm);

$('#pf-ignore').addEventListener('click', async () => {
  const p = readForm();
  p.ignored = true;
  if (!p.name) p.name = p.barcode ? `Unbekannt (${p.barcode})` : 'Unbekannt';
  await db.putProduct(p);
  closeForm();
  toast(`${p.name} wird künftig ignoriert`);
  refresh();
});

$('#pf-delete').addEventListener('click', async () => {
  if (!confirm('Aus der Liste löschen? Bisherige Buchungen bleiben erhalten.')) return;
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

dlg.addEventListener('cancel', () => { formProduct = null; lastCodeAt = Date.now(); });

// ================================================================ Referenz-Auswahl

const refDlg = $('#ref-dialog');
let refResolve = null;
let refMode = 'all';

// Öffnet die Suche im BLS. mode: 'shop' | 'dish' | 'all'
function pickRef(initialQuery = '', mode = 'all') {
  return new Promise((resolve) => {
    refResolve = resolve;
    refMode = mode;
    const s = $('#ref-search');
    s.value = initialQuery;
    renderRefList();
    refDlg.showModal();
    setTimeout(() => s.focus(), 50);
  });
}

function closeRef(result) {
  refDlg.close();
  const r = refResolve;
  refResolve = null;
  if (r) r(result);
}

let refSeq = 0;
async function renderRefList() {
  const ul = $('#ref-list');
  const q = $('#ref-search').value.trim();
  const seq = ++refSeq;
  let items = [];
  try { items = q ? await refdb.search(q, { mode: refMode }) : []; }
  catch (_) { ul.replaceChildren(emptyLi('Nährwertdatenbank nicht verfügbar (offline?).')); return; }
  if (seq !== refSeq) return;
  ul.replaceChildren();
  if (!q) { ul.appendChild(emptyLi(refMode === 'dish' ? 'Gericht oder Beilage eintippen, z. B. Schnitzel, Pommes, Salat.' : 'Lebensmittel eintippen.')); return; }
  if (!items.length) { ul.appendChild(emptyLi('Nichts gefunden.')); return; }
  for (const r of items) ul.appendChild(refLi(r, () => closeRef(r)));
}

function refLi(r, onClick, extra) {
  return li({
    name: r.name,
    sub: `${r.group} · ${fmt(r.values.kcal || 0)} kcal/100 g` + (r.edible < 1 ? ` · ${fmt(r.edible * 100)} % essbar` : ''),
    onClick,
    ...extra,
  });
}

$('#ref-search').addEventListener('input', () => renderRefList());
$('#ref-cancel').addEventListener('click', () => closeRef(null));
refDlg.addEventListener('cancel', () => closeRef(null));

// ================================================================ Mengen-Dialog

const amDlg = $('#amount-dialog');
const amForm = $('#amount-form');
let amHandler = null;

// opts: { title, info, valueLabel, value, edible (0–1 oder null = ausblenden),
//         preview(value, edible) → Text, ok: async (value, edible) }
function askAmount(opts) {
  $('#am-title').textContent = opts.title;
  $('#am-info').textContent = opts.info || '';
  $('#am-value-text').textContent = opts.valueLabel || 'Gramm';
  amForm.elements.value.value = opts.value != null ? opts.value : '';
  const showEdible = opts.edible != null;
  $('#am-edible-label').hidden = !showEdible;
  amForm.elements.ediblePct.value = showEdible ? Math.round(opts.edible * 1000) / 10 : '';
  $('#am-ok').textContent = opts.okLabel || 'Buchen';
  const update = () => {
    const v = Number(amForm.elements.value.value) || 0;
    const ed = showEdible ? (Number(amForm.elements.ediblePct.value) || 100) / 100 : null;
    $('#am-preview').textContent = opts.preview ? opts.preview(v, ed) : '';
  };
  amForm.elements.value.oninput = update;
  amForm.elements.ediblePct.oninput = update;
  update();
  amHandler = opts;
  amDlg.showModal();
  setTimeout(() => { amForm.elements.value.focus(); amForm.elements.value.select(); }, 50);
}

amForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const v = Number(amForm.elements.value.value);
  if (!(v > 0)) { amForm.elements.value.reportValidity(); return; }
  const ed = $('#am-edible-label').hidden ? null
    : Math.min(Math.max(Number(amForm.elements.ediblePct.value) || 100, 1), 100) / 100;
  const h = amHandler;
  amDlg.close();
  amHandler = null;
  if (h) await h.ok(v, ed);
});
$('#am-cancel').addEventListener('click', () => { amDlg.close(); amHandler = null; });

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
async function renderLoose() {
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

async function seedMeals() {
  if (await db.getMeta('mealsSeeded')) return;
  for (const [i, m] of DEFAULT_MEALS.entries()) {
    await db.putProduct({ id: 'meal:default' + i, kind: 'meal', name: m.name, portionKcal: m.portionKcal, per100: {}, edible: 1, seeded: true });
  }
  await db.setMeta('mealsSeeded', true);
}

const mlDlg = $('#meal-dialog');
const mlForm = $('#meal-form');
let ml = null; // { product, entry, components: [{refId, name, grams, per100, isDish}], defaultKcal, kcalTouched }

// Geschätzte Portion in Gramm. Zuletzt verwendete Menge hat Vorrang.
const lastGrams = new Map();
function defaultGrams(ref) {
  if (lastGrams.has(ref.id)) return lastGrams.get(ref.id);
  const n = ref.name.toLowerCase();
  const head = n.split(/[\s,(]/)[0]; // Hauptwort, z. B. "currywurst" in "Currywurst mit Curryketchup"
  if (/sauce|soße|dressing|dip$|marinade|ketchup|mayonnaise|remoulade|senf/.test(head)) return 80;
  if (/salat$/.test(head) && !/kartoffelsalat|nudelsalat/.test(head)) return 120;
  if (/suppe|eintopf/.test(head)) return 350;
  if (ref.isDish && / mit /.test(n)) return 300;
  return 180;
}

// Öffnet den Dialog für eine neue Mahlzeit (entry = null) oder zum Bearbeiten.
async function openMeal(product, entry = null) {
  const all = await db.allEntries();
  const profiles = mealProfiles(all);
  const lk = learnedKcal(profiles, product.id);
  const own = profiles.by.get(product.id);
  ml = {
    product, entry, components: [], kcalTouched: false,
    defaultKcal: lk != null ? lk : (product.portionKcal || 700),
  };
  if (entry && entry.components) {
    for (const c of entry.components) {
      const ref = await refdb.getRef(c.refId).catch(() => null);
      ml.components.push({ refId: c.refId, name: c.name, grams: c.grams, per100: ref ? ref.values : null, n: c.n });
    }
  }
  $('#ml-title').textContent = product.name;
  mlForm.elements.when.value = toLocalInput(entry ? entry.ts : new Date());
  $('#ml-delete').hidden = !entry;
  mlForm.elements.kcal.value = entry && !entry.components ? entry.kcal : ml.defaultKcal;
  ml.kcalTouched = !!(entry && !entry.components && !entry.auto);
  $('#ml-learn').textContent = lk != null
    ? `Durchschnitt deiner ${own.count} angegebenen Mahlzeiten hier. Ohne Angabe werden die Nährwerte daraus geschätzt.`
    : own
      ? `Noch ${LEARN_MIN - own.count} Mahlzeit(en) mit Angabe, dann lernt die App auch die kcal. Nährwerte werden schon aus ${own.count} Angabe(n) geschätzt.`
      : 'Wenn du öfter angibst, was es gab, schätzt die App daraus die Nährwerte für die Tage ohne Angabe.';
  $('#ml-ok').textContent = entry ? 'Speichern' : 'Buchen';
  renderMealRecent(all, product.id);
  renderMealComponents();
  mlDlg.showModal();
}

function renderMealRecent(all, productId) {
  for (const e of all.filter((x) => x.components).sort((a, b) => a.ts.localeCompare(b.ts))) {
    for (const c of e.components) lastGrams.set(c.refId, c.grams);
  }
  const seen = new Set();
  const recent = [];
  const meals = all.filter((e) => e.type === 'meal' && e.components).sort((a, b) => b.ts.localeCompare(a.ts));
  // erst dieser Favorit, dann alle anderen
  for (const e of [...meals.filter((m) => m.productId === productId), ...meals]) {
    for (const c of e.components) {
      if (seen.has(c.refId)) continue;
      seen.add(c.refId);
      recent.push(c);
    }
  }
  const box = $('#ml-recent');
  box.replaceChildren();
  for (const c of recent.slice(0, 10)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = c.name.length > 40 ? c.name.slice(0, 38) + '…' : c.name;
    b.title = `${c.name} (${fmt(c.grams)} g)`;
    b.onclick = async () => {
      const ref = await refdb.getRef(c.refId).catch(() => null);
      if (!ref) { toast('Nährwertdatenbank nicht verfügbar'); return; }
      ml.components.push({ refId: ref.id, name: ref.name, grams: c.grams, per100: ref.values });
      renderMealComponents();
    };
    box.appendChild(b);
  }
  $('#ml-recent-box').hidden = !recent.length;
}

function compKcal(c) {
  if (c.per100) return kcalFor(Number(c.grams) || 0, 1, c.per100.kcal || 0);
  return c.n ? c.n.kcal || 0 : 0;
}

function renderMealComponents() {
  const ul = $('#ml-components');
  ul.replaceChildren();
  ml.components.forEach((c, i) => {
    const el = document.createElement('li');
    const main = document.createElement('div');
    main.className = 'main';
    main.innerHTML = '<div class="name"></div><div class="sub"></div>';
    main.children[0].textContent = c.name;
    main.children[1].textContent = `${fmt(compKcal(c))} kcal`;
    const input = document.createElement('input');
    input.type = 'number';
    input.inputMode = 'decimal';
    input.min = '0';
    input.value = c.grams;
    input.setAttribute('aria-label', 'Gramm');
    input.oninput = () => { c.grams = Number(input.value) || 0; main.children[1].textContent = `${fmt(compKcal(c))} kcal`; updateMealTotal(); };
    const unit = document.createElement('span');
    unit.className = 'unit';
    unit.textContent = 'g';
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'link';
    del.textContent = '✕';
    del.setAttribute('aria-label', 'Entfernen');
    del.onclick = () => { ml.components.splice(i, 1); renderMealComponents(); };
    el.append(main, input, unit, del);
    ul.appendChild(el);
  });
  $('#ml-kcal-box').hidden = ml.components.length > 0;
  updateMealTotal();
}

function updateMealTotal() {
  if (!ml.components.length) { $('#ml-total').textContent = ''; return; }
  const total = ml.components.reduce((s, c) => s + compKcal(c), 0);
  const grams = ml.components.reduce((s, c) => s + (Number(c.grams) || 0), 0);
  $('#ml-total').textContent = `Zusammen ≈ ${fmt(total)} kcal (${fmt(grams)} g). Portionsgrößen sind Schätzungen.`;
}

$('#ml-add').addEventListener('click', async () => {
  const ref = await pickRef('', 'dish');
  if (!ref) return;
  ml.components.push({ refId: ref.id, name: ref.name, grams: defaultGrams(ref), per100: ref.values });
  renderMealComponents();
});

mlForm.elements.kcal.addEventListener('input', () => { ml.kcalTouched = true; });

mlForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const comps = ml.components.filter((c) => Number(c.grams) > 0);
  if (comps.some((c) => !c.per100)) { toast('Nährwertdatenbank nicht verfügbar (offline?)'); return; }
  const kcal = Number(mlForm.elements.kcal.value);
  if (!comps.length && !(kcal > 0)) { mlForm.elements.kcal.reportValidity(); return; }
  const when = whenFrom(mlForm.elements.when, ml.entry ? ml.entry.ts : new Date());
  if (!when) { mlForm.elements.when.reportValidity(); return; }
  const meal = makeMeal({ product: ml.product, kcal, components: comps, auto: !ml.kcalTouched, now: when });
  const { entry } = ml;
  mlDlg.close();
  ml = null;
  if (entry) {
    meal.id = entry.id;
    if (entry.demo) meal.demo = true;
    await db.putEntry(meal);
    toast('Gespeichert');
    refresh();
  } else {
    await saveEntry(meal);
  }
});

$('#ml-cancel').addEventListener('click', () => { mlDlg.close(); ml = null; });
$('#ml-delete').addEventListener('click', async () => {
  const e = ml && ml.entry;
  if (!e || !confirm(`Buchung „${e.snap.name}" vom ${new Date(e.ts).toLocaleDateString('de-DE')} löschen?`)) return;
  mlDlg.close();
  ml = null;
  await db.deleteEntry(e.id);
  toast('Gelöscht');
  refresh();
});
mlDlg.addEventListener('cancel', () => { ml = null; });

async function renderMeals() {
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

async function openMealForEntry(e) {
  const orig = (await db.allEntries()).find((x) => x.id === e.id) || e;
  const product = (await db.getProduct(orig.productId))
    || { id: orig.productId, kind: 'meal', name: orig.snap.name, portionKcal: orig.kcal, per100: {} };
  openMeal(product, orig);
}

$('#meal-new').addEventListener('click', () => {
  openProductForm({ id: 'meal:' + Date.now().toString(36), kind: 'meal', name: '', portionKcal: null, per100: {}, edible: 1 },
    'new', null, () => renderMeals());
});

// ================================================================ Weggeworfen

async function renderWaste() {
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
  askAmount({
    title: `Weggeworfen: ${product.name}`,
    info: `Restgewicht in Gramm. Essbarer Anteil ${fmt(w.edible * 100)} %.`,
    valueLabel: 'Restgewicht (g)',
    value: '',
    edible: null,
    preview: (g) => g ? `− ${fmt(kcalFor(g, w.edible, w.per100.kcal || 0))} kcal` : '',
    ok: async (g) => {
      await bookWaste(product, g);
      $('#waste-search').value = '';
      renderWaste();
    },
  });
}

$('#waste-search').addEventListener('input', renderWaste);

// ================================================================ Listen-Bausteine

function headLi(text) {
  const el = document.createElement('li');
  el.className = 'list-head';
  el.style.cssText = 'background:none;border:0;padding:0;margin:12px 0 6px';
  el.textContent = text;
  return el;
}

function emptyLi(text) {
  const el = document.createElement('li');
  el.className = 'empty';
  el.style.cssText = 'background:none;border:0;justify-content:center';
  el.textContent = text;
  return el;
}

function li({ name, sub, right, rightClass, badge, badgeClass, onClick, onDelete, onEdit }) {
  const el = document.createElement('li');
  const main = document.createElement('div');
  main.className = 'main';
  const n = document.createElement('div');
  n.className = 'name';
  n.textContent = name;
  main.appendChild(n);
  if (sub) {
    const s = document.createElement('div');
    s.className = 'sub';
    s.textContent = sub;
    main.appendChild(s);
  }
  el.appendChild(main);
  if (badge) {
    const b = document.createElement('span');
    b.className = 'badge' + (badgeClass ? ' ' + badgeClass : '');
    b.textContent = badge;
    el.appendChild(b);
  }
  if (right != null) {
    const r = document.createElement('span');
    r.className = 'kcal' + (rightClass ? ' ' + rightClass : '');
    r.textContent = right;
    el.appendChild(r);
  }
  if (onEdit) {
    const d = document.createElement('button');
    d.className = 'link';
    d.textContent = '✎';
    d.setAttribute('aria-label', 'Bearbeiten');
    d.addEventListener('click', (e) => { e.stopPropagation(); onEdit(); });
    el.appendChild(d);
  }
  if (onDelete) {
    const d = document.createElement('button');
    d.className = 'link';
    d.textContent = '✕';
    d.setAttribute('aria-label', 'Buchung löschen');
    d.addEventListener('click', (e) => { e.stopPropagation(); onDelete(); });
    el.appendChild(d);
  }
  if (onClick) {
    el.classList.add('clickable');
    el.addEventListener('click', onClick);
  }
  return el;
}

function entrySub(e, withDate) {
  const d = new Date(e.ts);
  const parts = [];
  if (withDate) parts.push(d.toLocaleDateString('de-DE'));
  parts.push(d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }));
  if (e.type === 'meal') {
    if (e.components && e.components.length) parts.push(e.components.map((c) => c.name.split(/[,(]/)[0].trim()).join(', '));
    else if (e.estimated) parts.push(`geschätzt aus ${e.estFrom} Angabe(n)`);
    else parts.push('ohne Angabe');
  }
  if (e.grams != null) parts.push(`${fmt(e.grams)} g`);
  if (e.snap.edible < 1 && e.type !== 'meal') parts.push(`${fmt(e.snap.edible * 100)} % essbar`);
  return parts.join(' · ');
}

function entryLi(e, withDate) {
  const badges = { loose: ['ohne Barcode', ''], meal: ['auswärts', 'meal'], waste: ['weggeworfen', 'waste'] };
  let [badge, badgeClass] = badges[e.type] || [];
  if (e.demo) { badge = 'Beispiel'; badgeClass = 'demo'; }
  return li({
    name: e.snap.name,
    sub: entrySub(e, withDate),
    badge,
    badgeClass,
    right: `${e.type === 'waste' ? '−' : ''}${e.estimated ? '≈ ' : ''}${fmt(e.kcal)} kcal`,
    rightClass: e.type === 'waste' ? 'neg' : '',
    onClick: () => (e.type === 'meal' ? openMealForEntry(e) : openEntryEdit(e)),
    onDelete: () => deleteEntryAsk(e),
  });
}

async function deleteEntryAsk(e) {
  if (!confirm(`Buchung „${e.snap.name}" löschen?`)) return;
  await db.deleteEntry(e.id);
  refresh();
}

// ================================================================ Buchung bearbeiten

const edDlg = $('#entry-dialog');
const edForm = $('#entry-form');
let edEntry = null;

// Neue Mengen aus den gespeicherten Werten pro 100 g; ältere Buchungen ohne
// diese Werte werden anteilig umgerechnet.
function rescaleEntry(e, grams, edible) {
  const per100 = e.snap.per100;
  if (per100) return amountsFor(grams, edible, per100);
  const old = (e.grams || 0) * (e.snap.edible == null ? 1 : e.snap.edible);
  const f = old > 0 ? (grams * edible) / old : 0;
  const n = {};
  for (const k in e.n || {}) n[k] = Math.round(e.n[k] * f * 1000) / 1000;
  return n;
}

async function openEntryEdit(e) {
  edEntry = (await db.allEntries()).find((x) => x.id === e.id) || e;
  const labels = { purchase: 'Einkauf', loose: 'Ohne Barcode', waste: 'Weggeworfen' };
  $('#ed-title').textContent = edEntry.snap.name;
  $('#ed-info').textContent = [labels[edEntry.type], edEntry.snap.brand, edEntry.demo ? 'Beispieldaten' : null].filter(Boolean).join(' · ');
  edForm.elements.when.value = toLocalInput(edEntry.ts);
  edForm.elements.grams.value = edEntry.grams || '';
  edForm.elements.ediblePct.value = Math.round((edEntry.snap.edible == null ? 1 : edEntry.snap.edible) * 1000) / 10;
  updateEntryPreview();
  edDlg.showModal();
}

function readEntryForm() {
  const grams = Number(edForm.elements.grams.value);
  const edible = Math.min(Math.max(Number(edForm.elements.ediblePct.value) || 100, 1), 100) / 100;
  return { grams, edible };
}

function updateEntryPreview() {
  if (!edEntry) return;
  const { grams, edible } = readEntryForm();
  const n = rescaleEntry(edEntry, grams || 0, edible);
  const minus = edEntry.type === 'waste' ? '−' : '';
  $('#ed-preview').textContent = `${minus}${fmt(n.kcal || 0)} kcal (vorher ${minus}${fmt(edEntry.kcal)} kcal)`;
}
edForm.elements.grams.addEventListener('input', updateEntryPreview);
edForm.elements.ediblePct.addEventListener('input', updateEntryPreview);

edForm.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const { grams, edible } = readEntryForm();
  if (!(grams > 0)) { edForm.elements.grams.reportValidity(); return; }
  const when = whenFrom(edForm.elements.when, edEntry.ts);
  if (!when) { edForm.elements.when.reportValidity(); return; }
  const e = { ...edEntry, snap: { ...edEntry.snap, edible } };
  e.n = rescaleEntry(edEntry, grams, edible);
  e.grams = grams;
  e.kcal = round1(e.n.kcal || 0);
  e.ts = when.toISOString();
  e.date = localDate(when);
  edDlg.close();
  edEntry = null;
  await db.putEntry(e);
  toast('Gespeichert');
  refresh();
});
$('#ed-cancel').addEventListener('click', () => { edDlg.close(); edEntry = null; });
$('#ed-delete').addEventListener('click', async () => {
  const e = edEntry;
  if (!e || !confirm(`Buchung „${e.snap.name}" vom ${new Date(e.ts).toLocaleDateString('de-DE')} löschen?`)) return;
  edDlg.close();
  edEntry = null;
  await db.deleteEntry(e.id);
  toast(`${e.snap.name} gelöscht`, 'Rückgängig', async () => { await db.putEntry(e); refresh(); });
  refresh();
});
edDlg.addEventListener('cancel', () => { edEntry = null; });

// ================================================================ Ansichten

function renderRecent(entries) {
  const ul = $('#recent');
  ul.replaceChildren();
  const recent = entries.slice(-8).reverse();
  if (!recent.length) {
    ul.appendChild(emptyLi('Noch nichts gebucht. Einfach den ersten Barcode scannen.'));
    return;
  }
  for (const e of recent) ul.appendChild(entryLi(e, true));
}

async function renderHistory() {
  const box = $('#history');
  const entries = withEstimates(await db.allEntries()).sort((a, b) => b.ts.localeCompare(a.ts));
  box.replaceChildren();
  if (!entries.length) {
    box.innerHTML = '<p class="empty">Noch keine Buchungen.</p>';
    return;
  }
  const byDate = new Map();
  for (const e of entries) {
    if (!byDate.has(e.date)) byDate.set(e.date, []);
    byDate.get(e.date).push(e);
  }
  for (const [date, list] of byDate) {
    const head = document.createElement('div');
    head.className = 'day-head';
    const d = new Date(date + 'T12:00:00');
    const sum = list.reduce((s, e) => s + sign(e) * e.kcal, 0);
    head.innerHTML = '<span></span><span></span>';
    head.children[0].textContent = d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
    head.children[1].textContent = `${fmt(sum)} kcal`;
    box.appendChild(head);
    const ul = document.createElement('ul');
    ul.className = 'list';
    for (const e of list) ul.appendChild(entryLi(e, false));
    box.appendChild(ul);
  }
}

async function renderProducts() {
  const ul = $('#products');
  const q = $('#product-search').value.trim().toLowerCase();
  const products = (await db.allProducts())
    .filter((p) => !q || `${p.name} ${p.brand || ''} ${p.barcode || ''}`.toLowerCase().includes(q))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
  // Wie oft und wann zuletzt gebucht
  const used = new Map();
  for (const e of await db.allEntries()) {
    if (e.type === 'waste') continue;
    const u = used.get(e.productId) || { count: 0, last: '' };
    u.count++;
    if (e.ts > u.last) u.last = e.ts;
    used.set(e.productId, u);
  }
  ul.replaceChildren();
  if (!products.length) {
    ul.appendChild(emptyLi(q ? 'Nichts gefunden.' : 'Noch keine Produkte. Gescannte Produkte landen hier.'));
    return;
  }
  const groups = [
    ['Mit Barcode', (p) => !p.ignored && p.kind === 'barcode'],
    ['Ohne Barcode', (p) => !p.ignored && p.kind === 'loose'],
    ['Auswärts (Favoriten)', (p) => !p.ignored && p.kind === 'meal'],
    ['Ignoriert (zählen nicht)', (p) => p.ignored],
  ];
  for (const [title, test] of groups) {
    const list = products.filter(test);
    if (!list.length) continue;
    ul.appendChild(headLi(title));
    for (const p of list) {
      let sub;
      let badge = null;
      if (p.ignored) sub = 'wird ignoriert';
      else if (p.kind === 'meal') sub = `geschätzt ${fmt(p.portionKcal || 0)} kcal`;
      else {
        const ref = refdb.getRefSync(p.refId);
        const kcal = p.per100.kcal != null ? p.per100.kcal : (ref ? ref.values.kcal : null);
        sub = [
          p.kind === 'barcode' ? `${fmt(p.grams || 0)} g` : null,
          kcal != null ? `${fmt(kcal)} kcal/100 g` : null,
          p.edible < 1 ? `${fmt(p.edible * 100)} % essbar` : null,
        ].filter(Boolean).join(' · ');
        if (p.isAlcohol) badge = 'Alkohol';
      }
      const u = used.get(p.id);
      sub += u ? ` · ${u.count}× gebucht, zuletzt ${new Date(u.last).toLocaleDateString('de-DE')}` : ' · noch nicht gebucht';
      ul.appendChild(li({
        name: p.name + (p.brand ? ` · ${p.brand}` : ''),
        sub,
        badge,
        onClick: () => openProductForm(p, 'edit', null, () => renderProducts()),
      }));
    }
  }
}

$('#product-search').addEventListener('input', renderProducts);

// ================================================================ Auswertung

let currentHSeg = 'days';
let stDays = 28;          // 0 = gesamt, 'custom' = eigener Zeitraum
let stNutrient = 'protein';
let stTopAll = false;

document.querySelectorAll('[data-hseg]').forEach((b) => {
  b.addEventListener('click', () => {
    currentHSeg = b.dataset.hseg;
    document.querySelectorAll('[data-hseg]').forEach((x) => x.classList.toggle('active', x === b));
    document.querySelectorAll('.hseg').forEach((x) => x.classList.toggle('active', x.id === 'hseg-' + currentHSeg));
    renderCurrent();
  });
});

document.querySelectorAll('#st-range button').forEach((b) => {
  b.addEventListener('click', () => {
    stDays = b.dataset.days === 'custom' ? 'custom' : Number(b.dataset.days);
    document.querySelectorAll('#st-range button').forEach((x) => x.classList.toggle('active', x === b));
    $('#st-custom').hidden = stDays !== 'custom';
    renderStats();
  });
});
$('#st-from').addEventListener('change', renderStats);
$('#st-to').addEventListener('change', renderStats);

const dShort = (s) => new Date(s + 'T12:00:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
const dLong = (s) => new Date(s + 'T12:00:00').toLocaleDateString('de-DE');
const pct = (x) => `${fmt(x * 100)} %`;

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

// Waagerechter Balken mit Beschriftung links und Wert rechts
function hbar({ label, sub, value, max, text, cls }) {
  const row = el('div', 'hbar' + (cls ? ' ' + cls : ''));
  const head = el('div', 'hbar-head');
  const l = el('span', 'hbar-label', label);
  if (sub) l.appendChild(el('span', 'hbar-sub', ' ' + sub));
  head.append(l, el('span', 'hbar-val', text));
  const track = el('div', 'hbar-track');
  const fill = el('div', 'hbar-fill');
  fill.style.width = `${max > 0 ? Math.max(0, Math.min(1, value / max)) * 100 : 0}%`;
  track.appendChild(fill);
  row.append(head, track);
  return row;
}

function section(box, title, note) {
  const s = el('section', 'st-card');
  s.appendChild(el('h3', 'st-head', title));
  if (note) s.appendChild(el('p', 'small', note));
  box.appendChild(s);
  return s;
}

function tile(label, value, unit, sub) {
  const t = el('div', 'tile');
  t.appendChild(el('div', 'tile-label', label));
  const v = el('div', 'tile-value', value);
  if (unit) v.appendChild(el('span', 'tile-unit', ' ' + unit));
  t.appendChild(v);
  if (sub) t.appendChild(el('div', 'tile-sub', sub));
  return t;
}

// kcal pro Tag als Säulen; Antippen zeigt den Wert
function dayChart(perDay, avg) {
  const wrap = el('div', 'daychart-wrap');
  const max = Math.max(1, ...perDay.map((d) => d.kcal), avg);
  const chart = el('div', 'daychart');
  chart.setAttribute('role', 'img');
  chart.setAttribute('aria-label', `kcal pro Tag, Durchschnitt ${fmt(avg)} kcal`);
  const caption = el('p', 'small daychart-cap', `Säule antippen für den Wert. Linie = Durchschnitt ${fmt(avg)} kcal.`);
  const line = el('div', 'daychart-avg');
  line.style.bottom = `${(avg / max) * 100}%`;
  chart.appendChild(line);
  for (const d of perDay) {
    const b = el('button', 'daybar');
    b.type = 'button';
    const h = Math.max(0, d.kcal) / max * 100;
    b.style.setProperty('--h', `${h}%`);
    const label = `${new Date(d.date + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' })}: ${fmt(d.kcal)} kcal`;
    b.setAttribute('aria-label', label);
    b.addEventListener('click', () => {
      chart.querySelectorAll('.daybar.sel').forEach((x) => x.classList.remove('sel'));
      b.classList.add('sel');
      caption.textContent = label;
    });
    chart.appendChild(b);
  }
  const axis = el('div', 'daychart-axis');
  axis.append(el('span', null, dShort(perDay[0].date)), el('span', null, dShort(perDay[perDay.length - 1].date)));
  wrap.append(chart, axis, caption);
  return wrap;
}

function currentRange(firstDate) {
  const today = localDate();
  if (stDays !== 'custom') return stats.rangeFor(stDays, firstDate, today);
  const fromIn = $('#st-from');
  const toIn = $('#st-to');
  if (!fromIn.value) fromIn.value = stats.addDays(today, -27) > firstDate ? stats.addDays(today, -27) : firstDate;
  if (!toIn.value) toIn.value = today;
  let from = fromIn.value;
  let to = toIn.value;
  if (from > to) [from, to] = [to, from];
  return { from, to };
}

async function renderStats() {
  const box = $('#stats');
  const all = withEstimates(await db.allEntries());
  box.replaceChildren();
  if (!all.length) {
    box.appendChild(el('p', 'empty', 'Noch keine Buchungen. Die Auswertung erscheint nach dem ersten Einkauf.'));
    return;
  }
  const firstDate = all.map((e) => e.date).sort()[0];
  const { from, to } = currentRange(firstDate);
  const s = stats.periodStats(all, from, to);

  box.appendChild(el('p', 'small st-period',
    `${dLong(from)} bis ${dLong(to)} · ${s.nDays} ${s.nDays === 1 ? 'Tag' : 'Tage'} · ${s.count} Buchungen`));

  if (stats.inRampUp(from, firstDate)) {
    box.appendChild(el('p', 'note warn',
      `Hinweis: Du erfasst erst seit ${dLong(firstDate)}. In den ersten ${stats.RAMP_UP_DAYS} Tagen sind die Werte zu niedrig, ` +
      'weil Vorräte fehlen, die du schon vor dem ersten Scan hattest.'));
  }

  // Kennzahlen
  const tiles = el('div', 'tiles');
  tiles.append(
    tile('Ø pro Tag', fmt(s.avg), 'kcal', `${fmt(s.total)} kcal gesamt`),
    tile('Ø ohne Alkohol', fmt(s.avgWithoutAlcohol), 'kcal',
      s.alcohol.kcal > 0 ? `Alkohol: ${fmt(s.alcohol.perDay)} kcal/Tag` : 'kein Alkohol'),
  );
  box.appendChild(tiles);
  const parts = [
    ['Einkauf', s.byType.purchase], ['ohne Barcode', s.byType.loose], ['auswärts', s.byType.meal],
  ].filter(([, v]) => v > 0).map(([l, v]) => `${l} ${fmt(v)}`);
  if (s.byType.waste > 0) parts.push(`weggeworfen −${fmt(s.byType.waste)}`);
  box.appendChild(el('p', 'small', `Zusammensetzung (kcal): ${parts.join(' · ')}`));

  // kcal pro Woche
  const wk = section(box, 'kcal pro Woche', 'Durchschnitt pro Tag in der Woche. Unvollständige Wochen am Rand zählen nur die Tage im Zeitraum.');
  const wMax = Math.max(...s.weeks.map((w) => w.avg), 1);
  for (const w of [...s.weeks].reverse()) {
    wk.appendChild(hbar({
      label: `KW ${w.week}`, sub: `${dShort(w.first)}–${dShort(w.end)}${w.days < 7 ? ` (${w.days} T.)` : ''}`,
      value: w.avg, max: wMax, text: `${fmt(w.avg)} kcal/Tag`,
    }));
  }

  // kcal pro Tag
  if (s.nDays > 1 && s.nDays <= 92) {
    const dc = section(box, 'kcal pro Tag', 'Einkaufstage stechen heraus, weil der Einkauf für mehrere Tage reicht. Aussagekräftiger ist die Woche.');
    dc.appendChild(dayChart(s.perDay, s.avg));
  }

  // Top-Produkte
  const tp = section(box, 'Top-Produkte nach kcal', 'Wo ein Tausch am meisten bringt. Weggeworfenes ist schon abgezogen.');
  if (!s.top.length) tp.appendChild(el('p', 'small', 'Keine Produkte im Zeitraum.'));
  const shown = stTopAll ? s.top.slice(0, 50) : s.top.slice(0, 10);
  const tMax = s.top.length ? s.top[0].kcal : 1;
  shown.forEach((p, i) => {
    const how = p.type === 'meal' ? `${p.count}× auswärts` : `${p.count}× gekauft`;
    const sub = [how, p.wasteKcal > 0 ? `−${fmt(p.wasteKcal)} weggew.` : null, `${pct(p.share)}`].filter(Boolean).join(' · ');
    tp.appendChild(hbar({
      label: `${i + 1}. ${p.name}`, sub: `· ${sub}`,
      value: p.kcal, max: tMax, text: `${fmt(p.kcal)} kcal`, cls: p.isAlcohol ? 'alc' : '',
    }));
  });
  if (s.top.length > 10) {
    const b = el('button', 'link', stTopAll ? 'Weniger anzeigen' : `Alle ${Math.min(s.top.length, 50)} anzeigen`);
    b.type = 'button';
    b.addEventListener('click', () => { stTopAll = !stTopAll; renderStats(); });
    tp.appendChild(b);
  }

  // Alkohol
  const al = section(box, 'Alkohol');
  if (s.alcohol.kcal <= 0 && s.alcohol.grams <= 0) {
    al.appendChild(el('p', 'small', 'Kein Alkohol im Zeitraum. Getränke zählen hier, wenn im Produkt „Alkoholisches Getränk“ angehakt ist.'));
  } else {
    const at = el('div', 'tiles');
    at.append(
      tile('kcal aus Getränken', fmt(s.alcohol.perDay), 'kcal/Tag', `${pct(s.alcohol.share)} aller kcal · ${fmt(s.alcohol.kcal)} gesamt`),
      tile('reiner Alkohol', fmt(s.alcohol.gramsPerWeek), 'g/Woche', `${fmt(s.alcohol.grams)} g im Zeitraum`),
    );
    al.appendChild(at);
    const aMax = s.alcohol.top.length ? s.alcohol.top[0].kcal : 1;
    for (const p of s.alcohol.top.slice(0, 5)) {
      al.appendChild(hbar({ label: p.name, sub: `· ${p.count}×`, value: p.kcal, max: aMax, text: `${fmt(p.kcal)} kcal`, cls: 'alc' }));
    }
  }

  // Nährwerte pro Woche
  const nw = section(box, 'Nährwerte pro Woche', 'Durchschnitt pro Tag in der Woche.');
  const avail = NUTRIENTS.filter((n) => n.key !== 'kcal' && s.nutrients.sum[n.key] != null);
  if (!avail.length) {
    nw.appendChild(el('p', 'small', 'Keine Nährwerte im Zeitraum.'));
  } else {
    if (!avail.some((n) => n.key === stNutrient)) stNutrient = avail[0].key;
    const sel = el('select');
    sel.setAttribute('aria-label', 'Nährwert wählen');
    for (const g of GROUPS) {
      const og = document.createElement('optgroup');
      og.label = GROUP_LABELS[g];
      for (const n of avail.filter((x) => x.group === g)) {
        const o = el('option', null, `${n.label} (${n.unit})`);
        o.value = n.key;
        o.selected = n.key === stNutrient;
        og.appendChild(o);
      }
      if (og.children.length) sel.appendChild(og);
    }
    sel.addEventListener('change', () => { stNutrient = sel.value; renderStats(); });
    nw.appendChild(sel);
    const nu = NUTRIENTS.find((n) => n.key === stNutrient);
    const vals = s.weeks.map((w) => (w.sum[nu.key] || 0) / w.days);
    const nMax = Math.max(...vals, 1e-9);
    [...s.weeks].reverse().forEach((w) => {
      const v = (w.sum[nu.key] || 0) / w.days;
      const cov = Math.round((w.coverage[nu.key] || 0) * 100);
      nw.appendChild(hbar({
        label: `KW ${w.week}`, sub: cov < 95 ? `· erfasst ${cov} %` : '',
        value: v, max: nMax, text: `${fmtAmount(v)} ${nu.unit}/Tag`,
      }));
    });
    const b = el('button', 'secondary small-btn st-all', 'Alle Nährwerte (Ø pro Tag)');
    b.type = 'button';
    b.addEventListener('click', () => showNutrients(from, to));
    nw.appendChild(b);
  }
}

// ================================================================ Nährwert-Übersicht

const nutrDlg = $('#nutr-dialog');

// Durchschnitt pro Tag für einen Zeitraum (von/bis als JJJJ-MM-TT)
async function showNutrients(from, to) {
  const all = withEstimates(await db.allEntries());
  if (!all.length) { toast('Noch keine Buchungen.'); return; }
  const entries = all.filter((e) => e.date >= from && e.date <= to);
  const nDays = stats.dateRange(from, to).length;
  const t = totals(entries);
  const dd = (x) => new Date(x + 'T12:00:00').toLocaleDateString('de-DE');

  $('#nutr-title').textContent = 'Nährwerte pro Tag';
  $('#nutr-info').textContent =
    `Durchschnitt über ${nDays} ${nDays === 1 ? 'Tag' : 'Tage'} (${dd(from)} bis ${dd(to)}). ` +
    'Gekauft minus weggeworfen, plus auswärts. „Erfasst“ = Anteil der kcal, für die der Wert bekannt ist.' +
    (entries.some((e) => e.estimated)
      ? ` ${entries.filter((e) => e.estimated).length} Mahlzeit(en) auswärts ohne Angabe sind aus deinen angegebenen Gerichten geschätzt.`
      : '');

  const body = $('#nutr-body');
  body.replaceChildren();
  const table = document.createElement('table');
  table.className = 'nutr-table';
  for (const g of GROUPS) {
    const th = table.insertRow();
    const c = document.createElement('th');
    c.colSpan = 3;
    c.textContent = GROUP_LABELS[g];
    th.appendChild(c);
    for (const n of NUTRIENTS.filter((x) => x.group === g)) {
      if (t.sum[n.key] == null) continue;
      const r = table.insertRow();
      r.insertCell().textContent = n.label;
      const v = r.insertCell();
      v.className = 'num';
      v.textContent = `${fmtAmount(t.sum[n.key] / nDays)} ${n.unit}`;
      const cov = r.insertCell();
      cov.className = 'cov';
      const pct = Math.round((t.coverage[n.key] || 0) * 100);
      cov.textContent = pct < 95 ? `erfasst ${pct} %` : '';
    }
  }
  body.appendChild(table);
  nutrDlg.showModal();
}

$('#nutr-close').addEventListener('click', () => nutrDlg.close());

// ================================================================ Daten: Backup, Export, Import

const dataDlg = $('#data-dialog');

async function updateDataStatus() {
  const [entries, products, last] = await Promise.all([db.allEntries(), db.allProducts(), db.getMeta('lastBackup')]);
  const first = entries.map((e) => e.ts).sort()[0];
  const due = backup.backupDue(last, first);
  const status = $('#dd-status');
  const counts = `Auf diesem Gerät: ${fmt(entries.length)} Buchungen, ${fmt(products.length)} Produkte.`;
  if (last) {
    const d = backup.daysSinceBackup(last);
    const ago = d === 0 ? 'heute' : d === 1 ? 'gestern' : `vor ${d} Tagen`;
    status.textContent = `Letztes Backup: ${new Date(last).toLocaleDateString('de-DE')} (${ago}). ${counts}`;
  } else {
    status.textContent = `Noch kein Backup. ${counts}`;
  }
  status.classList.toggle('warn', due);
  $('#data-btn').classList.toggle('due', due);
  return { entries, due, last, first };
}

async function openDataDialog() {
  await updateDataStatus();
  // „Teilen“ nur zeigen, wenn der Browser Dateien teilen kann
  const canShare = !!(navigator.canShare && navigator.canShare({ files: [new File(['x'], 'x.csv', { type: 'text/csv' })] }));
  $('#dd-backup-share').hidden = !canShare;
  $('#dd-csv-share').hidden = !canShare;
  $('#dd-version').textContent = `App-Version: ${await appVersion()}`;
  if (!dataDlg.open) dataDlg.showModal();
}

// Datei herunterladen (landet bei Android unter „Downloads“)
function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// Über das Teilen-Menü des Handys weitergeben (Mail, Cloud, Claude-App …).
// Gibt false zurück, wenn abgebrochen.
async function share(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  try {
    await navigator.share({ files: [file], title: name });
    return true;
  } catch (err) {
    if (err && err.name === 'AbortError') return false;
    throw err;
  }
}

async function backupBlob() {
  const [products, entries, meta] = await Promise.all([db.allProducts(), db.allEntries(), db.allMeta()]);
  const data = backup.makeBackup({ products, entries, meta });
  return new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
}

async function saveBackup(viaShare) {
  try {
    const blob = await backupBlob();
    const name = backup.fileName('backup', localDate());
    if (viaShare) { if (!(await share(blob, name))) return; }
    else download(blob, name);
    await db.setMeta('lastBackup', new Date().toISOString());
    await updateDataStatus();
    toast(viaShare ? 'Backup geteilt.' : `Backup gespeichert: ${name}`);
  } catch (err) {
    console.error(err);
    toast('Backup fehlgeschlagen: ' + (err.message || err));
  }
}

async function exportCSV(viaShare) {
  const days = Number($('#dd-range').value);
  let entries = withEstimates(await db.allEntries());
  if (days > 0) {
    const d = new Date();
    d.setDate(d.getDate() - (days - 1));
    const from = localDate(d);
    entries = entries.filter((e) => e.date >= from);
  }
  if (!entries.length) { toast('Keine Buchungen in diesem Zeitraum.'); return; }
  const blob = new Blob([backup.toCSV(entries)], { type: 'text/csv' });
  const name = backup.fileName(days > 0 ? `${days}-tage` : 'alles', localDate());
  try {
    if (viaShare) { if (!(await share(blob, name))) return; }
    else download(blob, name);
    toast(`${fmt(entries.length)} Buchungen exportiert.`);
  } catch (err) {
    console.error(err);
    toast('Export fehlgeschlagen: ' + (err.message || err));
  }
}

async function importBackup(file) {
  try {
    const data = backup.parseBackup(await file.text());
    const [entries, products, meta] = await Promise.all([db.allEntries(), db.allProducts(), db.allMeta()]);
    const plan = backup.planImport(data, { entries, products, meta });
    const s = plan.summary;
    if (!s.entriesNew && !plan.products.length && !plan.meta.length) {
      toast('Nichts Neues: alles aus dem Backup ist schon vorhanden.');
      return;
    }
    const when = new Date(data.exportedAt).toLocaleDateString('de-DE');
    const msg = `Backup vom ${when} einspielen?\n\n` +
      `• ${s.entriesNew} neue Buchungen` + (s.entriesSkipped ? ` (${s.entriesSkipped} schon vorhanden)` : '') + '\n' +
      `• ${s.productsNew} neue Produkte` + (s.productsUpdated ? `, ${s.productsUpdated} aktualisiert` : '') + '\n\n' +
      'Vorhandenes bleibt erhalten.';
    if (!confirm(msg)) return;
    await db.importData(plan);
    await refresh();
    await updateDataStatus();
    toast(`Eingespielt: ${s.entriesNew} Buchungen, ${plan.products.length} Produkte.`);
  } catch (err) {
    console.error(err);
    toast(err.message || String(err), null, null, 8000);
  }
}

// Einmal am Tag erinnern, wenn das letzte Backup eine Woche her ist
async function checkBackupReminder() {
  const { due, last, first } = await updateDataStatus();
  if (!due) return;
  const today = localDate();
  if ((await db.getMeta('backupNag')) === today) return;
  await db.setMeta('backupNag', today);
  const text = last
    ? `Letztes Backup vor ${backup.daysSinceBackup(last)} Tagen.`
    : 'Noch kein Backup. Deine Daten liegen nur auf diesem Gerät.';
  toast(text, 'Sichern', openDataDialog, 10000);
}

async function appVersion() {
  try {
    const k = (await caches.keys()).find((x) => x.startsWith('korb-'));
    return k ? k.slice(5) : 'ohne Offline-Speicher';
  } catch (_) { return 'unbekannt'; }
}

$('#dd-demo-add').addEventListener('click', async () => {
  const all = await db.allEntries();
  if (all.some((e) => e.demo) && !confirm('Es gibt schon Beispieldaten. Trotzdem nochmal hinzufügen?')) return;
  const demo = demoEntries();
  await db.importData({ products: [], entries: demo, meta: [] });
  await refresh();
  await updateDataStatus();
  toast(`${demo.length} Beispiel-Buchungen hinzugefügt (letzte 6 Wochen).`);
});
$('#dd-demo-del').addEventListener('click', async () => {
  const ids = (await db.allEntries()).filter((e) => e.demo).map((e) => e.id);
  if (!ids.length) { toast('Keine Beispieldaten vorhanden.'); return; }
  await db.deleteEntries(ids);
  await refresh();
  await updateDataStatus();
  toast(`${ids.length} Beispiel-Buchungen entfernt.`);
});
$('#dd-clear-entries').addEventListener('click', async () => {
  const n = (await db.allEntries()).length;
  if (!n) { toast('Keine Buchungen vorhanden.'); return; }
  if (!confirm(`Wirklich alle ${n} Buchungen löschen? Produkte und Favoriten bleiben.`)) return;
  await db.clearStores(['entries']);
  await refresh();
  await updateDataStatus();
  toast('Alle Buchungen gelöscht.');
});
$('#dd-clear-all').addEventListener('click', async () => {
  if (!confirm('Wirklich ALLES löschen (Buchungen, Produkte, Favoriten, Einstellungen)? Das lässt sich nicht rückgängig machen.')) return;
  await db.clearStores(['entries', 'products', 'meta']);
  location.reload();
});

$('#data-btn').addEventListener('click', openDataDialog);
$('#dd-close').addEventListener('click', () => dataDlg.close());
$('#dd-backup').addEventListener('click', () => saveBackup(false));
$('#dd-backup-share').addEventListener('click', () => saveBackup(true));
$('#dd-csv').addEventListener('click', () => exportCSV(false));
$('#dd-csv-share').addEventListener('click', () => exportCSV(true));
$('#dd-import').addEventListener('click', () => $('#dd-file').click());
$('#dd-file').addEventListener('change', (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) importBackup(f);
});

// ================================================================ Allgemein

async function refresh() {
  const entries = withEstimates(await db.allEntries()).sort((a, b) => a.ts.localeCompare(b.ts));
  const today = localDate();
  const sum = entries.filter((e) => e.date === today).reduce((s, e) => s + sign(e) * e.kcal, 0);
  $('#today-sum').textContent = sum ? `heute ${fmt(sum)} kcal` : '';
  renderRecent(entries);
  renderCurrent();
}

// ================================================================ Start

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  // Hatte die Seite schon einen Service Worker, ist ein Wechsel ein Update
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) toast('Neue Version der App geladen.', 'Neu laden', () => location.reload(), 15000);
  });
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW', e));
}
db.requestPersistence();
seedMeals().then(refresh).then(checkBackupReminder);
// Nährwertdatenbank im Hintergrund laden (danach zeigt die Produktliste kcal aus Referenzen)
refdb.load().then(() => { if (currentView === 'products') renderProducts(); }).catch((e) => console.warn(e));
if (sessionStorage.getItem('cam')) startCamera();

// Für Tests/Debugging
window.__korb = { handleCode, db, refdb, effectiveGrams, withEstimates, backup };
