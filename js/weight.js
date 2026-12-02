// Dialog: Körpergewicht eintragen, ändern oder löschen (ein Wert pro Tag).

import * as db from './db.js';
import { localDate } from './calc.js';
import { $, fmt, toast, refresh, ask } from './ui.js';

const wtDlg = $('#weight-dialog');
const wtForm = $('#weight-form');
let wtEntry = null; // bestehender Eintrag beim Ändern

// w: { date, kg } zum Ändern, sonst neu (heute)
export async function openWeight(w = null) {
  wtEntry = w;
  const all = await db.allWeights();
  const last = all.sort((a, b) => a.date.localeCompare(b.date)).pop();
  $('#wt-title').textContent = w ? 'Gewicht ändern' : 'Gewicht eintragen';
  wtForm.elements.date.value = w ? w.date : localDate();
  wtForm.elements.date.max = localDate();
  wtForm.elements.kg.value = w ? w.kg : '';
  wtForm.elements.kg.placeholder = last ? `zuletzt ${fmt(last.kg, 1)}` : 'z. B. 85,5';
  $('#wt-delete').hidden = !w;
  wtDlg.showModal();
  if (!w) setTimeout(() => wtForm.elements.kg.focus(), 50);
}

wtForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const date = wtForm.elements.date.value;
  const kg = Math.round(Number(wtForm.elements.kg.value) * 10) / 10;
  if (!date) { wtForm.elements.date.reportValidity(); return; }
  if (!(kg >= 20 && kg <= 400)) { wtForm.elements.kg.reportValidity(); return; }
  const old = wtEntry;
  const existing = (await db.allWeights()).find((x) => x.date === date);
  if (existing && (!old || old.date !== date) &&
      !(await ask(`Für den ${new Date(date + 'T12:00:00').toLocaleDateString('de-DE')} gibt es schon ${fmt(existing.kg, 1)} kg. Ersetzen?`, { ok: 'Ersetzen' }))) return;
  wtDlg.close();
  wtEntry = null;
  if (old && old.date !== date) await db.deleteWeight(old.date);
  await db.putWeight({ date, kg, ts: new Date().toISOString() });
  toast(`Gewicht ${fmt(kg, 1)} kg gespeichert`);
  refresh();
});

$('#wt-cancel').addEventListener('click', () => { wtDlg.close(); wtEntry = null; });
$('#wt-delete').addEventListener('click', async () => {
  const w = wtEntry;
  if (!w || !(await ask(`Gewicht vom ${new Date(w.date + 'T12:00:00').toLocaleDateString('de-DE')} löschen?`, { ok: 'Löschen', danger: true }))) return;
  wtDlg.close();
  wtEntry = null;
  await db.deleteWeight(w.date);
  toast('Gelöscht', 'Rückgängig', async () => { await db.putWeight(w); refresh(); });
  refresh();
});
wtDlg.addEventListener('cancel', () => { wtEntry = null; });
