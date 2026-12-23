// Service Worker: hält die App offline verfügbar.
// Nach Änderungen an App-Dateien: node tools/sw-version.mjs --write
// (erhöht VERSION und trägt den Fingerabdruck HASH ein, sonst laden Handys kein Update).
const VERSION = 'v33';
const HASH = '7202b1a39cab';
const CACHE = 'korb-' + VERSION;
// Große Daten (Nährwertdatenbank, ~1,8 MB) in einem eigenen Speicher, benannt nach
// ihrem Fingerabdruck: Ein App-Update lädt sie nur neu, wenn sie sich geändert hat.
const DATA_HASH = '8efd54fabe7e';
const DATA_CACHE = 'korb-data-' + DATA_HASH;
const DATA_FILES = [
  'data/bls.json',
];
const FILES = [
  './',
  'index.html',
  'css/app.css',
  'js/app.js',
  'js/db.js',
  'js/calc.js',
  'js/off.js',
  'js/scanner.js',
  'js/nutrients.js',
  'js/refdb.js',
  'js/backup.js',
  'js/stats.js',
  'js/demo.js',
  'js/ui.js',
  'js/booking.js',
  'js/scan.js',
  'js/ref-picker.js',
  'js/amount.js',
  'js/product-form.js',
  'js/meal-dialog.js',
  'js/add-view.js',
  'js/help.js',
  'js/history-view.js',
  'js/products-view.js',
  'js/stats-view.js',
  'js/data-dialog.js',
  'js/weight.js',
  'js/summary.js',
  'js/recommend.js',
  'vendor/zxing.min.js',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
];

// Neue Version: Dateien laden, dann warten, bis die App „Aktualisieren“ meldet.
// (Sofort umschalten würde eine offene Seite mit alten und neuen Dateien mischen.)
self.addEventListener('install', (e) => {
  e.waitUntil(Promise.all([
    caches.open(CACHE).then((c) => c.addAll(FILES)),
    caches.open(DATA_CACHE).then(async (c) => {
      for (const f of DATA_FILES) if (!(await c.match(f))) await c.add(f);
    }),
  ]));
});

self.addEventListener('message', (e) => {
  if (e.data === 'skipWaiting') self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== DATA_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // Nur eigene Dateien aus dem Cache; Open Food Facts immer live.
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  // Die Android-App (download/korb.apk) immer frisch laden, nicht zwischenspeichern
  if (url.pathname.endsWith('.apk')) return;
  // Cache zuerst (nur der eigene, nicht der einer wartenden neuen Version);
  // was noch fehlt, beim ersten Abruf merken.
  const isData = DATA_FILES.some((f) => url.pathname.endsWith('/' + f));
  e.respondWith(
    caches.open(isData ? DATA_CACHE : CACHE).then((cache) => cache.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request).then((res) => {
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    }))),
  );
});
