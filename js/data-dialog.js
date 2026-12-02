// Dialog „Daten & Backup“: Backup, Export für Claude, Einspielen, Testwerkzeuge.

import * as db from './db.js';
import { localDate, withEstimates } from './calc.js';
import { demoEntries } from './demo.js';
import * as backup from './backup.js';
import { $, fmt, nav, toast, refresh, ask, applyUpdate } from './ui.js';

const dataDlg = $('#data-dialog');

export async function updateDataStatus() {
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

export async function openDataDialog() {
  await updateDataStatus();
  // „Teilen“ nur zeigen, wenn der Browser Dateien teilen kann
  const canShare = !!(navigator.canShare && navigator.canShare({ files: [new File(['x'], 'x.csv', { type: 'text/csv' })] }));
  $('#dd-backup-share').hidden = !canShare;
  $('#dd-csv-share').hidden = !canShare;
  $('#dd-version').textContent = `App-Version: ${await appVersion()}`;
  $('#dd-update-box').hidden = !nav.updateWorker;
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
  const [products, entries, meta, weights] = await Promise.all([db.allProducts(), db.allEntries(), db.allMeta(), db.allWeights()]);
  const data = backup.makeBackup({ products, entries, meta, weights });
  return new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
}

async function saveBackup(viaShare) {
  try {
    const blob = await backupBlob();
    const name = backup.fileName('backup', localDate());
    if (viaShare) { if (!(await share(blob, name))) return; }
    else download(blob, name);
    // Ob ein Download wirklich angekommen ist, erfährt die App nicht. Deshalb lässt
    // sich das Backup im Hinweis zurücknehmen; dann kommt die Erinnerung wieder.
    const before = await db.getMeta('lastBackup');
    await db.setMeta('lastBackup', new Date().toISOString());
    await updateDataStatus();
    if (viaShare) toast('Backup geteilt.');
    else {
      toast(`Backup gespeichert: ${name}`, 'Hat nicht geklappt', async () => {
        await db.setMeta('lastBackup', before || null);
        await updateDataStatus();
        toast('Okay, die App erinnert weiter ans Backup.');
      }, 10000);
    }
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
    const [entries, products, meta, weights] = await Promise.all([db.allEntries(), db.allProducts(), db.allMeta(), db.allWeights()]);
    const plan = backup.planImport(data, { entries, products, meta, weights });
    const s = plan.summary;
    if (!s.entriesNew && !plan.products.length && !plan.meta.length && !s.weightsNew) {
      toast('Nichts Neues: alles aus dem Backup ist schon vorhanden.');
      return;
    }
    const when = new Date(data.exportedAt).toLocaleDateString('de-DE');
    const msg = `Backup vom ${when} einspielen?\n\n` +
      `• ${s.entriesNew} neue Buchungen` + (s.entriesSkipped ? ` (${s.entriesSkipped} schon vorhanden)` : '') + '\n' +
      `• ${s.productsNew} neue Produkte` + (s.productsUpdated ? `, ${s.productsUpdated} aktualisiert` : '') + '\n' +
      (s.weightsNew ? `• ${s.weightsNew} Gewichtsangaben\n` : '') + '\n' +
      'Vorhandenes bleibt erhalten.';
    if (!(await ask(msg, { ok: 'Einspielen' }))) return;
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
export async function checkBackupReminder() {
  const { due, last } = await updateDataStatus();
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

// ================================================================ Zum Testen

$('#dd-demo-add').addEventListener('click', async () => {
  const all = await db.allEntries();
  if (all.some((e) => e.demo) && !(await ask('Es gibt schon Beispieldaten. Trotzdem nochmal hinzufügen?', { ok: 'Hinzufügen' }))) return;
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
  if (!(await ask(`Wirklich alle ${n} Buchungen löschen? Produkte und Favoriten bleiben.`, { ok: 'Alle löschen', danger: true }))) return;
  await db.clearStores(['entries']);
  await refresh();
  await updateDataStatus();
  toast('Alle Buchungen gelöscht.');
});
$('#dd-clear-all').addEventListener('click', async () => {
  if (!(await ask('Wirklich ALLES löschen (Buchungen, Produkte, Favoriten, Gewicht, Einstellungen)? Das lässt sich nicht rückgängig machen.', { ok: 'Alles löschen', danger: true }))) return;
  await db.clearStores(['entries', 'products', 'meta', 'weights']);
  location.reload();
});

$('#data-btn').addEventListener('click', openDataDialog);
$('#dd-update').addEventListener('click', applyUpdate);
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
