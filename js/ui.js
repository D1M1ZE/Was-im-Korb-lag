// Gemeinsame Bausteine der Oberfläche: Formatierung, Toast, Listenzeilen,
// Rückfrage-Dialog. Hängt von keiner anderen Ansicht ab.

import { localDate } from './calc.js';

export const $ = (sel) => document.querySelector(sel);

export const fmt = (x, d = 0) => Number(x).toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d });
export const dShort = (s) => new Date(s + 'T12:00:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
export const dLong = (s) => new Date(s + 'T12:00:00').toLocaleDateString('de-DE');
export const pct = (x) => `${fmt(x * 100)} %`;

// Welche Ansicht gerade offen ist (wird von app.js gesetzt)
export const nav = { view: 'scan', seg: 'loose', hseg: 'days', updateWorker: null, updateRequested: false };

// Verlauf → Buchungen: Suche, Ansicht (nach Tag / nach Produkt), ein Produkt
export const hfilter = { q: '', mode: 'days', productId: null };

// Wartende neue Version aktivieren; die Seite lädt dann neu (siehe app.js)
export function applyUpdate() {
  if (!nav.updateWorker) return;
  nav.updateRequested = true;
  nav.updateWorker.postMessage('skipWaiting');
}

// app.js trägt hier ein, was nach einer Änderung neu gezeichnet wird.
export const hooks = { refresh: async () => {} };
export function refresh() {
  return hooks.refresh();
}

export function anyDialogOpen() {
  return !!document.querySelector('dialog[open]');
}

// Zum Verlauf mit allen Buchungen eines Produkts
export function goHistory(productId) {
  hfilter.productId = productId;
  hfilter.q = '';
  hfilter.mode = 'days';
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  document.querySelector('.tabs button[data-view=history]').click();
  document.querySelector('[data-hseg=days]').click();
}

// Zum Tab „Eintragen → Ohne Barcode“, optional mit Suchwort
export function goLoose(q = '') {
  document.querySelector('.tabs button[data-view=add]').click();
  document.querySelector('[data-seg=loose]').click();
  const input = $('#loose-search');
  if (q) {
    input.value = q;
    input.dispatchEvent(new Event('input'));
  }
  setTimeout(() => input.focus(), 50);
}

// ---------------------------------------------------------------- Datum/Uhrzeit

// Wert für <input type="datetime-local"> (lokale Zeit)
export function toLocalInput(d) {
  const t = new Date(d);
  return `${localDate(t)}T${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
}

// Zeitpunkt aus einem datetime-local-Feld. Unverändert → genauer Ausgangszeitpunkt;
// geändert → Sekunden/Millisekunden vom Ausgangszeitpunkt übernehmen, damit zwei
// Buchungen in derselben Minute unterscheidbar bleiben. null = ungültig.
export function whenFrom(input, base) {
  const b = new Date(base);
  if (!input.value || input.value === toLocalInput(b)) return b;
  const d = new Date(input.value);
  if (Number.isNaN(d.getTime())) return null;
  d.setSeconds(b.getSeconds(), b.getMilliseconds());
  return d;
}

// Fehlermeldung direkt am Feld (auch wenn das Feld formal gültig ist, z. B. 0).
// Verschwindet bei der nächsten Eingabe.
export function complain(input, msg) {
  input.setCustomValidity(msg);
  input.addEventListener('input', () => input.setCustomValidity(''), { once: true });
  input.reportValidity();
  input.focus();
}

// ---------------------------------------------------------------- Toast & Feedback

let toastTimer = null;

export function toast(text, actionLabel, action, ms = 5000) {
  // Bei offenem Dialog wäre der Hinweis dahinter und nicht antippbar,
  // deshalb in den obersten offenen Dialog verschieben.
  const box = $('#toast');
  const host = [...document.querySelectorAll('dialog[open]')].pop() || document.body;
  if (box.parentNode !== host) host.appendChild(box);
  $('#toast-text').textContent = text;
  const btn = $('#toast-action');
  btn.textContent = actionLabel || '';
  btn.onclick = action ? () => { hideToast(); action(); } : null;
  $('#toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, ms);
}

export function hideToast() {
  $('#toast').hidden = true;
}

let audioCtx = null;
export function beep(ok = true) {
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

// ---------------------------------------------------------------- Elemente & Listen

export function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

export function headLi(text) {
  const e = el('li', 'list-head', text);
  e.style.cssText = 'background:none;border:0;padding:0;margin:12px 0 6px';
  return e;
}

export function emptyLi(text) {
  const e = el('li', 'empty', text);
  e.style.cssText = 'background:none;border:0;justify-content:center';
  return e;
}

export function li({ name, sub, right, rightClass, badge, badgeClass, onClick, onDelete, onEdit }) {
  const row = document.createElement('li');
  const main = el('div', 'main');
  main.appendChild(el('div', 'name', name));
  if (sub) main.appendChild(el('div', 'sub', sub));
  row.appendChild(main);
  if (badge) row.appendChild(el('span', 'badge' + (badgeClass ? ' ' + badgeClass : ''), badge));
  if (right != null) row.appendChild(el('span', 'kcal' + (rightClass ? ' ' + rightClass : ''), right));
  if (onEdit) {
    const d = el('button', 'link', '✎');
    d.setAttribute('aria-label', 'Bearbeiten');
    d.addEventListener('click', (e) => { e.stopPropagation(); onEdit(); });
    row.appendChild(d);
  }
  if (onDelete) {
    const d = el('button', 'link', '✕');
    d.setAttribute('aria-label', 'Buchung löschen');
    d.addEventListener('click', (e) => { e.stopPropagation(); onDelete(); });
    row.appendChild(d);
  }
  if (onClick) {
    row.classList.add('clickable');
    row.addEventListener('click', onClick);
  }
  return row;
}

// ---------------------------------------------------------------- Rückfrage

// Eigener Dialog statt confirm(): passt zum Aussehen der App.
// ask('Wirklich löschen?', { ok: 'Löschen', danger: true }) → Promise<boolean>
export function ask(text, { ok = 'OK', cancel = 'Abbrechen', danger = false, title = '' } = {}) {
  const dlg = $('#ask-dialog');
  $('#ask-title').textContent = title;
  $('#ask-title').hidden = !title;
  $('#ask-text').textContent = text;
  const okBtn = $('#ask-ok');
  const cancelBtn = $('#ask-cancel');
  okBtn.textContent = ok;
  okBtn.className = danger ? 'danger-fill' : '';
  cancelBtn.textContent = cancel || '';
  cancelBtn.hidden = !cancel;
  return new Promise((resolve) => {
    const done = (v) => {
      okBtn.onclick = null;
      cancelBtn.onclick = null;
      dlg.oncancel = null;
      if (dlg.open) dlg.close();
      resolve(v);
    };
    okBtn.onclick = () => done(true);
    cancelBtn.onclick = () => done(false);
    dlg.oncancel = (e) => { e.preventDefault(); done(null); }; // Zurück-Taste: weder ja noch nein
    dlg.showModal();
  });
}
