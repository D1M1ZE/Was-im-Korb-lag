// Barcode-Scan mit ZXing (reines JavaScript, keine Google-Dienste,
// kein BarcodeDetector). Läuft deshalb auch auf GrapheneOS.
//
// Kamera und Scan-Schleife sind hier selbst gebaut; von ZXing wird nur der
// Decoder genutzt. (ZXings eigene Video-Schleife bricht still ab, wenn der
// erste Frame noch keine Größe hat.)

/* global ZXing */

const INTERVAL_MS = 120;   // Pause zwischen zwei Decodier-Versuchen
const MAX_WIDTH = 1000;    // Ausschnitt wird auf diese Breite verkleinert

let reader = null;
let stream = null;
let video = null;
let timer = null;
let running = false;
let starting = false;
const canvas = document.createElement('canvas');
const ctx = canvas.getContext('2d', { willReadFrequently: true });

function makeReader() {
  const hints = new Map();
  hints.set(ZXing.DecodeHintType.POSSIBLE_FORMATS, [
    ZXing.BarcodeFormat.EAN_13,
    ZXing.BarcodeFormat.EAN_8,
    ZXing.BarcodeFormat.UPC_A,
    ZXing.BarcodeFormat.UPC_E,
  ]);
  hints.set(ZXing.DecodeHintType.TRY_HARDER, true);
  const r = new ZXing.MultiFormatReader();
  r.setHints(hints);
  return r;
}

// Startet die Kamera und ruft onCode(text) für jeden erkannten Code auf.
export async function start(videoEl, onCode) {
  if (running || starting) return;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    const e = new Error('Kamera-API nicht verfügbar');
    e.name = window.isSecureContext ? 'NotSupportedError' : 'InsecureContext';
    throw e;
  }
  if (!reader) reader = makeReader();
  video = videoEl;
  starting = true;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
    });
  } finally {
    starting = false;
  }
  running = true;
  video.srcObject = stream;
  video.setAttribute('playsinline', '');
  video.muted = true;
  try { await video.play(); } catch (_) { /* startet beim nächsten Frame */ }
  tryAutofocus();
  loop(onCode);
}

function tryAutofocus() {
  try {
    const track = stream.getVideoTracks()[0];
    const caps = track.getCapabilities ? track.getCapabilities() : {};
    if (caps.focusMode && caps.focusMode.includes('continuous')) {
      track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
    }
  } catch (_) { /* nicht unterstützt */ }
}

function loop(onCode) {
  if (!running) return;
  const code = decodeFrame();
  if (code) onCode(code);
  timer = setTimeout(() => loop(onCode), INTERVAL_MS);
}

// Decodiert einen mittigen Streifen des aktuellen Videobilds.
function decodeFrame() {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (video.readyState < 2 || !vw || !vh) return null;

  // Mittlerer Bereich: volle Breite, 60 % der Höhe (dort liegt der Zielrahmen)
  const sh = Math.round(vh * 0.6);
  const sy = Math.round((vh - sh) / 2);
  const scale = Math.min(1, MAX_WIDTH / vw);
  const cw = Math.round(vw * scale);
  const ch = Math.round(sh * scale);
  if (canvas.width !== cw || canvas.height !== ch) {
    canvas.width = cw;
    canvas.height = ch;
  }
  ctx.drawImage(video, 0, sy, vw, sh, 0, 0, cw, ch);

  try {
    const source = new ZXing.HTMLCanvasElementLuminanceSource(canvas);
    const bitmap = new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(source));
    const result = reader.decodeWithState(bitmap);
    return result.getText();
  } catch (e) {
    // NotFound/Checksum/Format = in diesem Bild kein lesbarer Code
    if (!(e instanceof ZXing.NotFoundException || e instanceof ZXing.ChecksumException ||
          e instanceof ZXing.FormatException)) {
      console.warn('Scan-Fehler', e);
    }
    return null;
  } finally {
    reader.reset();
  }
}

export function stop() {
  running = false;
  clearTimeout(timer);
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null;
  if (video) video.srcObject = null;
}

export function isRunning() {
  return running;
}

// Prüfziffer für EAN-8/EAN-13/UPC-A. Schützt vor Tippfehlern bei der
// manuellen Eingabe. (Der Scanner prüft selbst.)
export function validChecksum(code) {
  if (!/^\d{8}$|^\d{12,14}$/.test(code)) return false;
  const digits = code.split('').map(Number);
  const check = digits.pop();
  let sum = 0;
  digits.reverse().forEach((d, i) => { sum += d * (i % 2 === 0 ? 3 : 1); });
  return (10 - (sum % 10)) % 10 === check;
}
