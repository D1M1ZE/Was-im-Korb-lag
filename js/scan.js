// Tab „Scannen“: Kamera, erkannte Barcodes verarbeiten, Barcode eintippen.

import * as db from './db.js';
import * as scanner from './scanner.js';
import { lookup } from './off.js';
import { localDate } from './calc.js';
import { bookScanned } from './booking.js';
import { openProductForm } from './product-form.js';
import { $, fmt, nav, toast, hideToast, beep, anyDialogOpen, ask, refresh, goLoose } from './ui.js';

// ================================================================ Kamera

const video = $('#video');
const camBox = document.querySelector('.camera');
const camBtn = $('#cam-toggle');
const camMsg = $('#cam-msg');

export async function startCamera() {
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

export function stopCamera() {
  if (!scanner.isRunning()) return;
  scanner.stop();
  camBox.classList.remove('on');
  camBtn.textContent = 'Kamera starten';
  camMsg.textContent = '';
}

function cameraError(err) {
  const n = err && err.name;
  if (n === 'NotAllowedError') {
    return window.KorbAndroid
      ? 'Kamera-Zugriff verweigert. Bitte in den Android-Einstellungen erlauben: Apps → Korb → Berechtigungen → Kamera.'
      : 'Kamera-Zugriff verweigert. Bitte in den Browser-Einstellungen erlauben.';
  }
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
  else if (nav.view === 'scan' && sessionStorage.getItem('cam') && !anyDialogOpen()) startCamera();
});

// ================================================================ Scan-Logik

// Derselbe Code wird kurz nach einem Scan ignoriert, damit ein Produkt, das
// noch vor der Kamera liegt, nicht mehrfach gebucht wird. Für eine weitere
// Packung: Produkt kurz wegnehmen und neu scannen.
const COOLDOWN_MS = 2500;
let lastCode = null;
let lastCodeAt = 0;
let busy = false;

// Nach dem Schließen eines Dialogs nicht sofort denselben Code erneut erkennen
export function scanCooldown() {
  lastCodeAt = Date.now();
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

export async function handleCode(code) {
  busy = true;
  try {
    // Frischetheke / Waage: Code ändert sich mit Preis/Gewicht, die Sorte steckt vorne
    const product = (await db.getProduct(code)) || (isInStoreCode(code) ? await findStoreProduct(code) : null);
    if (product) {
      if (product.ignored) {
        beep(false);
        toast(`Ignoriert: ${product.name}`, 'Bearbeiten', () => openProductForm(product, 'edit'));
        return;
      }
      await bookScanned(product);
      return;
    }

    if (isInStoreCode(code)) {
      beep(true);
      const choice = await ask('Dieser Barcode kommt von der Frischetheke oder Waage im Laden (beginnt mit 2). ' +
        'Darin stecken Preis oder Gewicht, deshalb ist er bei jeder Packung etwas anders.\n\n' +
        '„Als Thekenprodukt speichern“: Name und Nährwerte einmal eintragen. Beim nächsten Scan erkennt die App ' +
        'die Sorte wieder (an den ersten Ziffern) und fragt nur noch nach dem Gewicht vom Etikett.\n\n' +
        '„Ohne Barcode“: im Lebensmittel-Verzeichnis suchen (z. B. „Schweinenacken“).',
      { ok: 'Als Thekenprodukt speichern', cancel: 'Ohne Barcode', title: 'Frischetheke' });
      if (choice === false) goLoose();
      if (choice) {
        openProductForm({ id: code, barcode: code, kind: 'barcode', source: 'manual', edible: 1, ignored: false,
          per100: {}, variableWeight: true },
        'new', { text: 'Thekenprodukt: Name (mit Sorte, z. B. „Schweinenackensteak Kräuter“), Gewicht dieser Packung ' +
          'und kcal pro 100 g vom Etikett. Vitamine & Co. ergänzt die App über „Referenz wählen“ (z. B. „Schwein Kammsteak“).', warn: false });
      }
      return;
    }

    // Unbekannt: bei Open Food Facts nachsehen
    beep(true);
    toast('Suche bei Open Food Facts …', null, null, 15000);
    const res = await lookup(code);
    hideToast();
    const { data, note } = formDataFor(code, res);
    openProductForm(data, 'new', note);
  } catch (err) {
    console.error(err);
    toast('Fehler: ' + err.message);
  } finally {
    busy = false;
  }
}

// Sorte eines Theken-Codes: bei EAN-13 die ersten 7 Ziffern (2 + Sortennummer),
// danach kommen Preis oder Gewicht. EAN-8: der ganze Code.
export function storeKey(code) {
  return code.length === 13 ? code.slice(0, 7) : code;
}

async function findStoreProduct(code) {
  const key = storeKey(code);
  return (await db.allProducts()).find((p) => p.kind === 'barcode' && isInStoreCode(String(p.barcode || p.id))
    && storeKey(String(p.barcode || p.id)) === key) || null;
}

// Ladeninterne Codes (GS1-Präfix 20–29): EAN-13 und EAN-8, die mit 2 beginnen.
// Waage, Frischetheke, Bäcker im Laden. Bei Open Food Facts nicht sinnvoll.
export function isInStoreCode(code) {
  return /^2\d{12}$/.test(code) || /^2\d{7}$/.test(code);
}

// Daten und Hinweis fürs Produktformular aus der Antwort von Open Food Facts
export function formDataFor(code, res) {
  if (res.status === 'found') {
    const missing = missingFields(res.data);
    return {
      data: res.data,
      note: missing.length
        ? { text: `Gefunden, aber es fehlt: ${missing.join(', ')}. Bitte ergänzen (steht auf der Packung).`, warn: true }
        : { text: 'Neu aus Open Food Facts. Bitte kurz prüfen, die Daten können Fehler enthalten.', warn: false },
    };
  }
  return {
    data: { id: code, barcode: code, kind: 'barcode', source: 'manual', edible: 1, ignored: false, per100: {} },
    note: res.status === 'offline'
      ? { text: 'Keine Verbindung zu Open Food Facts. Bitte Name, Gramm und kcal von der Packung eintragen.', warn: true, offline: true }
      : { text: 'Produkt bei Open Food Facts unbekannt. Bitte Name, Gramm und kcal von der Packung eintragen.', warn: true },
  };
}

function missingFields(p) {
  const m = [];
  if (!p.name) m.push('Name');
  if (!(p.grams > 0)) m.push('Packungsgröße');
  if (p.per100.kcal == null) m.push('kcal');
  return m;
}

// ================================================================ Eintippen

$('#manual-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $('#manual-code');
  const code = input.value.replace(/\s+/g, '');
  if (!code) return;
  if (!/^\d+$/.test(code)) { toast('Barcode besteht nur aus Ziffern.'); return; }
  if (!scanner.validChecksum(code) && !(await db.getProduct(code))) {
    if (!(await ask('Die Prüfziffer passt nicht. Vertippt? Trotzdem fortfahren?', { ok: 'Trotzdem', cancel: 'Korrigieren' }))) return;
  }
  input.value = '';
  input.blur();
  handleCode(code);
});

// ================================================================ Später nachsehen

// Barcodes, die ohne Verbindung gescannt wurden: [{ code, ts }] in meta 'pending'.
// Gebucht wird später mit dem ursprünglichen Zeitpunkt.
async function pendingList() {
  return (await db.getMeta('pending')) || [];
}

export async function rememberLater(code) {
  const list = await pendingList();
  list.push({ code, ts: new Date().toISOString() });
  await db.setMeta('pending', list);
  refresh();
}

async function dropPending(item) {
  const list = (await pendingList()).filter((x) => !(x.code === item.code && x.ts === item.ts));
  await db.setMeta('pending', list);
}

export async function renderPending() {
  const list = await pendingList();
  $('#pending-box').hidden = !list.length;
  if (list.length) {
    $('#pending-text').textContent = list.length === 1
      ? `1 Barcode vom ${new Date(list[0].ts).toLocaleDateString('de-DE')} wartet aufs Nachsehen.`
      : `${fmt(list.length)} Barcodes warten aufs Nachsehen.`;
  }
  return list;
}

// Arbeitet die Liste der Reihe nach ab. Bekannte Produkte werden direkt gebucht,
// unbekannte im Produktformular geprüft. Abbrechen hält an, der Rest bleibt gemerkt.
async function processPending() {
  const list = await pendingList();
  if (!list.length) return;
  const item = list[0];
  const known = await db.getProduct(item.code);
  if (known) {
    await dropPending(item);
    if (!known.ignored) await bookScanned(known, new Date(item.ts));
    return processPending();
  }
  toast('Suche bei Open Food Facts …', null, null, 15000);
  const res = await lookup(item.code);
  hideToast();
  if (res.status === 'offline') { toast('Immer noch keine Verbindung. Später nochmal versuchen.'); return; }
  const { data, note } = formDataFor(item.code, res);
  note.text = `Gescannt am ${new Date(item.ts).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}` +
    (localDate(new Date(item.ts)) === localDate() ? '' : ', wird für diesen Tag gebucht') + '. ' + note.text;
  openProductForm(data, 'new', note, async () => {
    await dropPending(item);
    refresh();
    processPending();
  }, { bookAt: new Date(item.ts) });
}

$('#pending-btn').addEventListener('click', processPending);
$('#scan-loose').addEventListener('click', () => goLoose());

window.addEventListener('online', async () => {
  const list = await pendingList();
  if (list.length) toast(`Wieder online: ${list.length} vorgemerkte(r) Barcode(s).`, 'Nachsehen', processPending, 15000);
});
