import * as db from './db.js';
import * as scanner from './scanner.js';
import { lookup } from './off.js';
import { NUTRIENTS, purchaseEntry, localDate, parseMultipack } from './calc.js';

const $ = (sel) => document.querySelector(sel);
const fmt = (x, d = 0) => Number(x).toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d });

// ---------------------------------------------------------------- Navigation

let currentView = 'scan';

function showView(name) {
  currentView = name;
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + name));
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
  if (name !== 'scan') stopCamera();
  if (name === 'history') renderHistory();
  if (name === 'products') renderProducts();
}

document.querySelectorAll('.tabs button').forEach((b) => {
  b.addEventListener('click', () => showView(b.dataset.view));
});

// ---------------------------------------------------------------- Toast

let toastTimer = null;

function toast(text, actionLabel, action, ms = 5000) {
  const el = $('#toast');
  $('#toast-text').textContent = text;
  const btn = $('#toast-action');
  btn.textContent = actionLabel || '';
  btn.onclick = action ? () => { hideToast(); action(); } : null;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, ms);
}

function hideToast() {
  $('#toast').hidden = true;
}

// Kurzes Feedback beim erfolgreichen Scan.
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

// ---------------------------------------------------------------- Kamera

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
  else if (currentView === 'scan' && sessionStorage.getItem('cam') && !dialogOpen()) startCamera();
});

// ---------------------------------------------------------------- Scan-Logik

// Derselbe Code wird kurz nach einem Scan ignoriert, damit ein Produkt, das
// noch vor der Kamera liegt, nicht mehrfach gebucht wird. Für eine weitere
// Packung: Produkt kurz wegnehmen und neu scannen, oder "+1" im Hinweis.
const COOLDOWN_MS = 2500;
let lastCode = null;
let lastCodeAt = 0;
let busy = false;

function dialogOpen() {
  return $('#product-dialog').open;
}

function onScan(code) {
  const now = Date.now();
  if (code === lastCode && now - lastCodeAt < COOLDOWN_MS) {
    lastCodeAt = now; // solange es im Bild ist, bleibt die Sperre aktiv
    return;
  }
  if (busy || dialogOpen()) return;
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
      await book(product);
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
      data = { id: code, barcode: code, kind: 'barcode', source: 'manual', edible: 1, ignored: false };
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
  if (p.kcal100 == null) m.push('kcal');
  return m;
}

async function book(product) {
  const entry = await db.addEntry(purchaseEntry(product));
  beep(true);
  toast(
    `✓ ${product.name}: ${fmt(entry.kcal)} kcal`,
    'Rückgängig',
    async () => {
      await db.deleteEntry(entry.id);
      toast(`${product.name} entfernt`);
      refresh();
    },
  );
  refresh();
  return entry;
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

// ---------------------------------------------------------------- Produktformular

const dlg = $('#product-dialog');
const form = $('#product-form');
let formProduct = null;
let formMode = 'new';

// Nährwertfelder einmalig erzeugen
(function buildNutrientFields() {
  const box = $('#pf-nutrient-fields');
  for (const n of NUTRIENTS) {
    const label = document.createElement('label');
    label.textContent = `${n.label} (${n.unit})`;
    const input = document.createElement('input');
    input.name = n.key + '100';
    input.type = 'number';
    input.step = 'any';
    input.min = '0';
    input.inputMode = 'decimal';
    label.appendChild(input);
    box.appendChild(label);
  }
})();

function setVal(name, v) {
  form.elements[name].value = v == null || Number.isNaN(v) ? '' : v;
}

function openProductForm(product, mode, note) {
  formProduct = { ...product };
  formMode = mode;
  form.reset();

  $('#pf-title').textContent = mode === 'edit' ? 'Produkt bearbeiten' : 'Neues Produkt';
  const noteEl = $('#pf-note');
  noteEl.textContent = note ? note.text : '';
  noteEl.className = 'note' + (note && note.warn ? ' warn' : '');
  $('#pf-barcode').textContent = product.barcode ? `Barcode: ${product.barcode}` : '';

  setVal('name', product.name);
  setVal('brand', product.brand);
  setVal('grams', product.grams);
  setVal('drainedGrams', product.drainedGrams);
  setVal('kcal100', product.kcal100);
  setVal('ediblePct', product.edible == null ? 100 : Math.round(product.edible * 1000) / 10);
  for (const n of NUTRIENTS) setVal(n.key + '100', product[n.key + '100']);
  form.elements.isAlcohol.checked = !!product.isAlcohol;
  form.elements.ignored.checked = !!product.ignored;

  // Multipack-Frage nur bei neuen Produkten, einmalig
  const mp = mode === 'new' ? (product.multipack || parseMultipack(product.quantityText)) : null;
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

  // Fehlende Pflichtfelder markieren
  for (const f of ['name', 'grams', 'kcal100']) {
    form.elements[f].classList.toggle('missing', mode === 'new' && form.elements[f].value === '');
  }

  $('#pf-ignore').hidden = mode !== 'new';
  $('#pf-delete').hidden = mode !== 'edit';
  form.elements.ignored.closest('label').hidden = mode === 'new';
  $('#pf-save').textContent = mode === 'new' ? 'Speichern & buchen' : 'Speichern';

  dlg.showModal();
  if (mode === 'new') {
    const first = ['name', 'grams', 'kcal100'].find((f) => form.elements[f].value === '');
    if (first) setTimeout(() => form.elements[first].focus(), 50);
  }
}

function readForm() {
  const p = { ...formProduct };
  const num = (name) => {
    const v = form.elements[name].value;
    return v === '' ? null : Number(v);
  };
  p.name = form.elements.name.value.trim();
  p.brand = form.elements.brand.value.trim();
  p.grams = num('grams');
  p.drainedGrams = num('drainedGrams');
  p.kcal100 = num('kcal100');
  const pct = num('ediblePct');
  p.edible = pct == null ? 1 : Math.min(Math.max(pct, 1), 100) / 100;
  for (const n of NUTRIENTS) p[n.key + '100'] = num(n.key + '100');
  p.isAlcohol = form.elements.isAlcohol.checked;
  p.ignored = formMode === 'new' ? false : form.elements.ignored.checked;
  delete p.multipack;
  if (!$('#pf-multipack').hidden) p.multipackChoice = form.elements.mp.value;
  return p;
}

function closeForm() {
  dlg.close();
  formProduct = null;
  // Nach dem Schließen nicht sofort denselben Code erneut erkennen
  lastCodeAt = Date.now();
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!form.reportValidity()) return;
  const p = readForm();
  await db.putProduct(p);
  const mode = formMode;
  closeForm();
  if (mode === 'new') await book(p);
  else { toast(`${p.name} gespeichert`); refresh(); }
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
  if (!confirm('Produkt aus der Liste löschen? Bisherige Buchungen bleiben erhalten.')) return;
  await db.deleteProduct(formProduct.id);
  closeForm();
  toast('Produkt gelöscht');
  refresh();
});

dlg.addEventListener('cancel', () => { formProduct = null; lastCodeAt = Date.now(); });

// ---------------------------------------------------------------- Listen

function li({ name, sub, right, badge, onClick, onDelete }) {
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
    b.className = 'badge';
    b.textContent = badge;
    el.appendChild(b);
  }
  if (right != null) {
    const r = document.createElement('span');
    r.className = 'kcal';
    r.textContent = right;
    el.appendChild(r);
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

function entrySub(e) {
  const time = new Date(e.ts).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const edible = e.snap.edible < 1 ? ` · ${fmt(e.snap.edible * 100)} % essbar` : '';
  return `${time} · ${fmt(e.grams)} g${edible}`;
}

async function deleteEntryAsk(e) {
  if (!confirm(`Buchung „${e.snap.name}" löschen?`)) return;
  await db.deleteEntry(e.id);
  refresh();
}

async function renderRecent(entries) {
  const ul = $('#recent');
  ul.replaceChildren();
  const recent = entries.slice(-8).reverse();
  if (!recent.length) {
    ul.innerHTML = '<li class="empty">Noch nichts gebucht. Einfach den ersten Barcode scannen.</li>';
    return;
  }
  for (const e of recent) {
    ul.appendChild(li({
      name: e.snap.name,
      sub: `${new Date(e.ts).toLocaleDateString('de-DE')} · ${entrySub(e)}`,
      right: `${fmt(e.kcal)} kcal`,
      onDelete: () => deleteEntryAsk(e),
    }));
  }
}

async function renderHistory() {
  const box = $('#history');
  const entries = (await db.allEntries()).sort((a, b) => b.ts.localeCompare(a.ts));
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
    const sum = list.reduce((s, e) => s + (e.type === 'waste' ? -e.kcal : e.kcal), 0);
    head.innerHTML = '<span></span><span></span>';
    head.children[0].textContent = d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
    head.children[1].textContent = `${fmt(sum)} kcal gekauft`;
    box.appendChild(head);
    const ul = document.createElement('ul');
    ul.className = 'list';
    for (const e of list) {
      ul.appendChild(li({
        name: e.snap.name,
        sub: entrySub(e),
        right: `${fmt(e.kcal)} kcal`,
        onDelete: () => deleteEntryAsk(e),
      }));
    }
    box.appendChild(ul);
  }
}

async function renderProducts() {
  const ul = $('#products');
  const q = $('#product-search').value.trim().toLowerCase();
  const products = (await db.allProducts())
    .filter((p) => !q || `${p.name} ${p.brand || ''} ${p.barcode || ''}`.toLowerCase().includes(q))
    .sort((a, b) => (a.ignored - b.ignored) || a.name.localeCompare(b.name, 'de'));
  ul.replaceChildren();
  if (!products.length) {
    ul.innerHTML = `<li class="empty">${q ? 'Nichts gefunden.' : 'Noch keine Produkte. Gescannte Produkte landen hier.'}</li>`;
    return;
  }
  for (const p of products) {
    ul.appendChild(li({
      name: p.name + (p.brand ? ` · ${p.brand}` : ''),
      sub: p.ignored ? 'wird ignoriert' : `${fmt(p.grams)} g · ${fmt(p.kcal100)} kcal/100 g`
        + (p.edible < 1 ? ` · ${fmt(p.edible * 100)} % essbar` : ''),
      badge: p.ignored ? 'ignoriert' : (p.isAlcohol ? 'Alkohol' : null),
      onClick: () => openProductForm(p, 'edit'),
    }));
  }
}

$('#product-search').addEventListener('input', renderProducts);

async function refresh() {
  const entries = (await db.allEntries()).sort((a, b) => a.ts.localeCompare(b.ts));
  const today = localDate();
  const sum = entries.filter((e) => e.date === today)
    .reduce((s, e) => s + (e.type === 'waste' ? -e.kcal : e.kcal), 0);
  $('#today-sum').textContent = sum ? `heute ${fmt(sum)} kcal` : '';
  renderRecent(entries);
  if (currentView === 'history') renderHistory();
  if (currentView === 'products') renderProducts();
}

// ---------------------------------------------------------------- Start

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW', e));
}
db.requestPersistence();
refresh();
if (sessionStorage.getItem('cam')) startCamera();

// Für Tests/Debugging
window.__korb = { handleCode, db };
