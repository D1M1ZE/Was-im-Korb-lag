// Tab „Scannen“: Kamera, erkannte Barcodes verarbeiten, Barcode eintippen.

import * as db from './db.js';
import * as scanner from './scanner.js';
import { lookup } from './off.js';
import { bookPurchase } from './booking.js';
import { openProductForm } from './product-form.js';
import { $, nav, toast, hideToast, beep, anyDialogOpen } from './ui.js';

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
    const product = await db.getProduct(code);
    if (product) {
      if (product.ignored) {
        beep(true);
        toast(`Ignoriert: ${product.name}`, 'Bearbeiten', () => openProductForm(product, 'edit'));
        return;
      }
      await bookPurchase(product);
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
    if (!confirm('Die Prüfziffer passt nicht. Vertippt? Trotzdem fortfahren?')) return;
  }
  input.value = '';
  input.blur();
  handleCode(code);
});
