// Einstieg: Navigation zwischen den Tabs, Neuzeichnen nach Änderungen, Start.
// Die einzelnen Ansichten und Dialoge stehen in eigenen Dateien.

import * as db from './db.js';
import * as refdb from './refdb.js';
import { sign, localDate, withEstimates, effectiveGrams } from './calc.js';
import * as backup from './backup.js';
import { $, fmt, nav, hooks, toast } from './ui.js';
import { startCamera, stopCamera, handleCode } from './scan.js';
import { renderLoose, renderMeals, renderWaste, seedMeals } from './add-view.js';
import { renderHistory, renderRecent } from './history-view.js';
import { renderProducts } from './products-view.js';
import { renderStats } from './stats-view.js';
import { checkBackupReminder } from './data-dialog.js';

// ================================================================ Navigation

function showView(name) {
  nav.view = name;
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + name));
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
  if (name !== 'scan') stopCamera();
  renderCurrent();
}

document.querySelectorAll('.tabs button').forEach((b) => {
  b.addEventListener('click', () => showView(b.dataset.view));
});

// Bereiche in „Eintragen“ (data-seg) und „Verlauf“ (data-hseg)
function segments(attr, key, cls) {
  document.querySelectorAll(`[${attr}]`).forEach((b) => {
    b.addEventListener('click', () => {
      nav[key] = b.getAttribute(attr);
      document.querySelectorAll(`[${attr}]`).forEach((x) => x.classList.toggle('active', x === b));
      document.querySelectorAll('.' + cls).forEach((s) => s.classList.toggle('active', s.id === `${cls}-${nav[key]}`));
      renderCurrent();
    });
  });
}
segments('data-seg', 'seg', 'seg');
segments('data-hseg', 'hseg', 'hseg');

function renderCurrent() {
  if (nav.view === 'history') { if (nav.hseg === 'stats') renderStats(); else renderHistory(); }
  if (nav.view === 'products') renderProducts();
  if (nav.view === 'add') {
    if (nav.seg === 'loose') renderLoose();
    if (nav.seg === 'meal') renderMeals();
    if (nav.seg === 'waste') renderWaste();
  }
}

// ================================================================ Neuzeichnen

async function refresh() {
  const entries = withEstimates(await db.allEntries()).sort((a, b) => a.ts.localeCompare(b.ts));
  const today = localDate();
  const sum = entries.filter((e) => e.date === today).reduce((s, e) => s + sign(e) * e.kcal, 0);
  $('#today-sum').textContent = sum ? `heute ${fmt(sum)} kcal` : '';
  renderRecent(entries);
  renderCurrent();
}
hooks.refresh = refresh;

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
refdb.load().then(() => { if (nav.view === 'products') renderProducts(); }).catch((e) => console.warn(e));
if (sessionStorage.getItem('cam')) startCamera();

// Für Tests/Debugging
window.__korb = { handleCode, db, refdb, effectiveGrams, withEstimates, backup };
