// Einstieg: Navigation zwischen den Tabs, Neuzeichnen nach Änderungen, Start.
// Die einzelnen Ansichten und Dialoge stehen in eigenen Dateien.

import * as db from './db.js';
import * as refdb from './refdb.js';
import { localDate, withEstimates, effectiveGrams } from './calc.js';
import * as stats from './stats.js';
import * as backup from './backup.js';
import { $, fmt, nav, hooks, toast, applyUpdate } from './ui.js';
import { startCamera, stopCamera, handleCode, renderPending } from './scan.js';
import { renderLoose, renderMeals, renderWaste, seedMeals } from './add-view.js';
import { renderHistory, renderRecent } from './history-view.js';
import { renderProducts } from './products-view.js';
import { renderStats } from './stats-view.js';
import { checkBackupReminder } from './data-dialog.js';
import './help.js';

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
  showAverage(entries);
  renderRecent(entries);
  renderPending();
  renderCurrent();
}
hooks.refresh = refresh;

// Oben rechts: Ø kcal pro Tag der letzten 28 Tage (wie die Auswertung).
// Ein einzelner Tag sagt wenig, weil der Einkauf für mehrere Tage reicht.
const AVG_DAYS = 28;
function showAverage(entries) {
  const btn = $('#today-sum');
  btn.hidden = !entries.length;
  if (!entries.length) return;
  const today = localDate();
  const first = entries[0].date;
  const { from, to } = stats.rangeFor(AVG_DAYS, first, today);
  const s = stats.periodStats(stats.spreadEntries(entries), from, to);
  const ramp = stats.inRampUp(from, first);
  btn.textContent = `Ø ${fmt(s.avg)} kcal/Tag${ramp ? '*' : ''}`;
  btn.title = `Durchschnitt pro Tag, ${s.nDays === 1 ? 'heute' : `letzte ${s.nDays} Tage`}` +
    (ramp ? '. * Anlaufphase: noch zu niedrig, weil Vorräte von vor dem ersten Scan fehlen.' : '');
  btn.setAttribute('aria-label', btn.title);
}

$('#today-sum').addEventListener('click', () => {
  showView('history');
  document.querySelector('[data-hseg=stats]').click();
});

// ================================================================ Start

// Service Worker: offline nutzbar. Eine neue Version wird im Hintergrund geladen
// und erst nach Antippen von „Aktualisieren“ aktiv (dann lädt die Seite neu).
// Für den Browser-Test auch unter http://localhost/?sw=1.
const swAllowed = location.protocol === 'https:' || (location.hostname === 'localhost' && /[?&]sw=1/.test(location.search));
if ('serviceWorker' in navigator && swAllowed) {
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (nav.updateRequested && !reloading) { reloading = true; location.reload(); }
  });
  const offerUpdate = (worker) => {
    nav.updateWorker = worker;
    toast('Neue Version der App verfügbar.', 'Aktualisieren', applyUpdate, 30000);
  };
  navigator.serviceWorker.register('sw.js').then((reg) => {
    if (reg.waiting && navigator.serviceWorker.controller) offerUpdate(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      if (!w) return;
      w.addEventListener('statechange', () => {
        if (w.state === 'installed' && navigator.serviceWorker.controller) offerUpdate(w);
      });
    });
    // Eine App, die tagelang offen bleibt, sucht beim Zurückkehren nach Updates
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch((e) => console.warn('SW', e));
}
db.requestPersistence();
seedMeals().then(refresh).then(checkBackupReminder);
// Nährwertdatenbank im Hintergrund laden (danach zeigt die Produktliste kcal aus Referenzen)
refdb.load().then(() => { if (nav.view === 'products') renderProducts(); }).catch((e) => console.warn(e));
if (sessionStorage.getItem('cam')) startCamera();

// Für Tests/Debugging
window.__korb = { handleCode, db, refdb, effectiveGrams, withEstimates, backup };
