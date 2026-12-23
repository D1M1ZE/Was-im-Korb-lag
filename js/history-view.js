// Tab „Verlauf“, Bereich „Buchungen“; Buchung bearbeiten; „Zuletzt gebucht“.

import * as db from './db.js';
import { sign, localDate, amountsFor, round1, withEstimates, newUid } from './calc.js';
import { openMealForEntry } from './meal-dialog.js';
import { removeEntry, saveEntry } from './booking.js';
import { openProductForm } from './product-form.js';
import { $, fmt, el, li, emptyLi, toast, refresh, toLocalInput, whenFrom, ask, complain, hfilter } from './ui.js';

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
  if (e.snap.spreadDays > 1) parts.push(`Vorrat für ${e.snap.spreadDays} Tage`);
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
  if (!(await ask(`Buchung „${e.snap.name}" vom ${new Date(e.ts).toLocaleDateString('de-DE')} löschen?`, { ok: 'Löschen', danger: true }))) return;
  await removeEntry(e.id);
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
  edEntry = (await db.getEntry(e.id)) || e;
  const labels = { purchase: 'Einkauf', loose: 'Ohne Barcode', waste: 'Weggeworfen' };
  $('#ed-title').textContent = edEntry.snap.name;
  $('#ed-info').textContent = [labels[edEntry.type], edEntry.snap.brand, edEntry.demo ? 'Beispieldaten' : null].filter(Boolean).join(' · ');
  edForm.elements.when.value = toLocalInput(edEntry.ts);
  edForm.elements.grams.value = edEntry.grams || '';
  edForm.elements.ediblePct.value = Math.round((edEntry.snap.edible == null ? 1 : edEntry.snap.edible) * 1000) / 10;
  $('#ed-spread-label').hidden = edEntry.type === 'waste';
  edForm.elements.spreadDays.value = edEntry.snap.spreadDays || '';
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
  if (!(grams > 0)) { complain(edForm.elements.grams, 'Bitte Gramm über 0 eintragen.'); return; }
  const when = whenFrom(edForm.elements.when, edEntry.ts);
  if (!when) { edForm.elements.when.reportValidity(); return; }
  const e = { ...edEntry, snap: { ...edEntry.snap, edible } };
  const sd = Math.round(Number(edForm.elements.spreadDays.value) || 0);
  if (sd > 1 && e.type !== 'waste') e.snap.spreadDays = Math.min(sd, 365);
  else delete e.snap.spreadDays;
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
  if (!e || !(await ask(`Buchung „${e.snap.name}" vom ${new Date(e.ts).toLocaleDateString('de-DE')} löschen?`, { ok: 'Löschen', danger: true }))) return;
  edDlg.close();
  edEntry = null;
  await removeEntry(e.id);
});
edDlg.addEventListener('cancel', () => { edEntry = null; });

// Produkt der Buchung bearbeiten (danach bietet das Formular „Neu berechnen“ an)
export async function editProductOf(productId) {
  const p = await db.getProduct(productId);
  if (!p) { toast('Das Produkt gibt es nicht mehr (gelöscht). Die Buchung bleibt.'); return false; }
  await openProductForm(p, 'edit', null, () => refresh());
  return true;
}
$('#ed-product').addEventListener('click', async () => {
  if (!edEntry) return;
  const id = edEntry.productId;
  edDlg.close();
  edEntry = null;
  await editProductOf(id);
});

// Noch ein Stück davon (z. B. zweite Packung vergessen zu scannen): gleiche Werte,
// eigene Kennung, eine Sekunde später (sonst gälte sie beim Einspielen als dieselbe)
$('#ed-again').addEventListener('click', async () => {
  const stored = edEntry && (await db.getEntry(edEntry.id));
  if (!stored) return;
  const when = new Date(Date.parse(stored.ts) + 1000);
  const copy = { ...stored, uid: newUid(), ts: when.toISOString(), date: localDate(when) };
  delete copy.id;
  delete copy.demo;
  edDlg.close();
  edEntry = null;
  await saveEntry(copy);
});

$('#ed-all').addEventListener('click', () => {
  if (!edEntry) return;
  hfilter.productId = edEntry.productId;
  hfilter.q = '';
  hfilter.mode = 'days';
  edDlg.close();
  edEntry = null;
  renderHistory();
});

// ================================================================ Listen

// „Zuletzt gebucht“ im Tab Scannen. entries: sortiert, mit Schätzungen
export function renderRecent(entries) {
  const ul = $('#recent');
  ul.replaceChildren();
  const recent = entries.slice(-8).reverse();
  if (!recent.length) {
    ul.appendChild(emptyLi('Noch nichts gebucht. Einfach den ersten Barcode scannen.'));
    return;
  }
  for (const e of recent) ul.appendChild(entryLi(e, true));
}

// Erst die letzten 30 Tage zeigen, sonst wird die Liste mit der Zeit sehr lang
// und das Handy träge. „Ältere anzeigen“ holt jeweils 30 Tage dazu.
const HISTORY_STEP = 30;
let historyDays = HISTORY_STEP;
let historySeq = 0;

const fold = (s) => String(s || '').toLowerCase().replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ß/g, 'ss');

// Buchungen je Produkt: wie oft, wie viel, wann zuletzt. entries: neueste zuerst
export function groupByProduct(entries) {
  const map = new Map();
  for (const e of entries) {
    if (!map.has(e.productId)) {
      map.set(e.productId, { productId: e.productId, name: e.snap.name, brand: e.snap.brand || '', type: e.type, count: 0, wasted: 0, kcal: 0, last: e.ts });
    }
    const g = map.get(e.productId);
    if (e.type === 'waste') g.wasted++;
    else g.count++;
    g.kcal += sign(e) * (e.kcal || 0);
  }
  return [...map.values()].sort((a, b) => b.count - a.count || b.kcal - a.kcal);
}

function setMode(mode) {
  hfilter.mode = mode;
  document.querySelectorAll('[data-hmode]').forEach((b) => b.classList.toggle('active', b.dataset.hmode === mode));
}
document.querySelectorAll('[data-hmode]').forEach((b) => b.addEventListener('click', () => {
  setMode(b.dataset.hmode);
  hfilter.productId = null;
  renderHistory();
}));
let searchTimer = null;
$('#history-search').addEventListener('input', (ev) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { hfilter.q = ev.target.value.trim(); hfilter.productId = null; renderHistory(); }, 200);
});
$('#history-filter-clear').addEventListener('click', () => {
  hfilter.productId = null;
  hfilter.q = '';
  $('#history-search').value = '';
  renderHistory();
});
$('#history-filter-edit').addEventListener('click', () => { if (hfilter.productId) editProductOf(hfilter.productId); });

function renderByProduct(box, entries) {
  const ul = document.createElement('ul');
  ul.className = 'list';
  for (const g of groupByProduct(entries)) {
    const how = g.type === 'meal' ? 'auswärts' : g.type === 'loose' ? 'eingetragen' : 'gekauft';
    const sub = [
      g.count ? `${g.count}× ${how}` : null,
      g.wasted ? `${g.wasted}× weggeworfen` : null,
      `zuletzt ${new Date(g.last).toLocaleDateString('de-DE')}`,
    ].filter(Boolean).join(' · ');
    ul.appendChild(li({
      name: g.name + (g.brand ? ` · ${g.brand}` : ''),
      sub,
      right: `${fmt(g.kcal)} kcal`,
      onClick: () => { hfilter.productId = g.productId; setMode('days'); renderHistory(); },
    }));
  }
  box.appendChild(ul);
}

export async function renderHistory() {
  const box = $('#history');
  const seq = ++historySeq;
  const all = withEstimates(await db.allEntries()).sort((a, b) => b.ts.localeCompare(a.ts));
  const product = hfilter.productId ? await db.getProduct(hfilter.productId) : null;
  if (seq !== historySeq) return;
  box.replaceChildren();
  setMode(hfilter.mode);
  if ($('#history-search').value.trim() !== hfilter.q) $('#history-search').value = hfilter.q;
  if (!all.length) {
    $('#history-filter').hidden = true;
    box.innerHTML = '<p class="empty">Noch keine Buchungen.</p>';
    return;
  }
  // Gefiltert (Produkt oder Suche): alle Zeiträume; sonst die letzten Tage
  let list = all;
  const q = fold(hfilter.q);
  if (hfilter.productId) list = all.filter((e) => e.productId === hfilter.productId);
  else if (q) list = all.filter((e) => fold(`${e.snap.name} ${e.snap.brand || ''}`).includes(q));
  const filtered = !!(hfilter.productId || q);
  const fbox = $('#history-filter');
  fbox.hidden = !filtered;
  if (filtered) {
    const kcal = list.reduce((s, e) => s + sign(e) * (e.kcal || 0), 0);
    const bought = list.filter((e) => e.type !== 'waste').length;
    const name = hfilter.productId ? (list[0] ? list[0].snap.name : (product ? product.name : 'Produkt')) : `„${hfilter.q}“`;
    $('#history-filter-text').textContent = `${name}: ${fmt(bought)} ${bought === 1 ? 'Buchung' : 'Buchungen'}`
      + `${list.length > bought ? ` (+ ${list.length - bought}× weggeworfen)` : ''}, zusammen ${fmt(kcal)} kcal`;
    $('#history-filter-edit').hidden = !product;
  }
  if (!list.length) {
    box.appendChild(el('p', 'empty', 'Keine Buchungen gefunden.'));
    return;
  }
  if (hfilter.mode === 'products' && !hfilter.productId) {
    renderByProduct(box, list);
    return;
  }
  let entries = list;
  let older = 0;
  if (!filtered) {
    const d0 = new Date();
    d0.setDate(d0.getDate() - (historyDays - 1));
    const since = localDate(d0);
    entries = list.filter((e) => e.date >= since);
    older = list.length - entries.length;
  }
  if (!entries.length) box.appendChild(el('p', 'empty', `Keine Buchungen in den letzten ${historyDays} Tagen.`));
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
  if (older) {
    const b = el('button', 'secondary', `Ältere anzeigen (${fmt(older)} weitere Buchungen)`);
    b.type = 'button';
    b.id = 'history-more';
    b.addEventListener('click', () => { historyDays += HISTORY_STEP; renderHistory(); });
    box.appendChild(b);
  }
}
