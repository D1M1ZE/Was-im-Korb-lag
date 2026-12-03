// Dialog: Menge eingeben (ohne Barcode, weggeworfen).

import { $, ask, complain } from './ui.js';

const amDlg = $('#amount-dialog');
const amForm = $('#amount-form');
let amHandler = null;

// opts: { title, info, valueLabel, value, edible (0–1 oder null = ausblenden), okLabel,
//         preview(value, edible) → Text, check(value) → Rückfrage-Text oder null,
//         ok: async (value, edible) }
export function askAmount(opts) {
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
  if (!(v > 0)) { complain(amForm.elements.value, 'Bitte eine Menge über 0 eintragen.'); return; }
  const ed = $('#am-edible-label').hidden ? null
    : Math.min(Math.max(Number(amForm.elements.ediblePct.value) || 100, 1), 100) / 100;
  const h = amHandler;
  // Rückfrage bei auffälligen Werten; „Abbrechen“ lässt den Dialog offen
  const warn = h && h.check ? h.check(v) : null;
  if (warn && !(await ask(warn, { ok: 'Trotzdem buchen', cancel: 'Ändern' }))) return;
  amDlg.close();
  amHandler = null;
  if (h) await h.ok(v, ed);
});
$('#am-cancel').addEventListener('click', () => { amDlg.close(); amHandler = null; });
