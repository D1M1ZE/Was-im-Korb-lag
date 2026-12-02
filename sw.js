// Service Worker: hält die App offline verfügbar.
// Nach Änderungen an App-Dateien: node tools/sw-version.mjs --write
// (erhöht VERSION und trägt den Fingerabdruck HASH ein, sonst laden Handys kein Update).
const VERSION = 'v7';
const HASH = '997943036714';
const CACHE = 'korb-' + VERSION;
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
  'js/history-view.js',
  'js/products-view.js',
  'js/stats-view.js',
  'js/data-dialog.js',
  'data/bls.json',
  'vendor/zxing.min.js',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // Nur eigene Dateien aus dem Cache; Open Food Facts immer live.
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  // Cache zuerst; was noch fehlt, beim ersten Abruf merken.
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request).then((res) => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
      }
      return res;
    })),
  );
});
