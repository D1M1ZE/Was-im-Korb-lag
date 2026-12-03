// Tab „Verlauf“, Bereich „Buchungen“; Buchung bearbeiten; „Zuletzt gebucht“.

import * as db from './db.js';
import { sign, localDate, amountsFor, round1, withEstimates } from './calc.js';
import { openMealForEntry } from './meal-dialog.js';
import { removeEntry } from './booking.js';
import { $, fmt, el, li, emptyLi, toast, refresh, toLocalInput, whenFrom, ask, complain } from './ui.js';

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
  edEntry = (await db.allEntries()).find((x) => x.id === e.id) || e;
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

export async function renderHistory() {
  const box = $('#history');
  const seq = ++historySeq;
  const all = withEstimates(await db.allEntries()).sort((a, b) => b.ts.localeCompare(a.ts));
  if (seq !== historySeq) return;
  box.replaceChildren();
  if (!all.length) {
    box.innerHTML = '<p class="empty">Noch keine Buchungen.</p>';
    return;
  }
  const d0 = new Date();
  d0.setDate(d0.getDate() - (historyDays - 1));
  const since = localDate(d0);
  const entries = all.filter((e) => e.date >= since);
  const older = all.length - entries.length;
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
