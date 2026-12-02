// Lokale Speicherung in IndexedDB. Keine Daten verlassen das Gerät.
//
// Stores:
//   products  – eigene Produktliste (key: id; bei Barcode-Produkten = Barcode)
//   entries   – Buchungen (autoIncrement). Jede Buchung enthält einen Snapshot
//               der Produktwerte zum Zeitpunkt der Buchung.
//   meta      – Schlüssel/Wert (z. B. Datum des letzten Backups)
//   weights   – Körpergewicht { date (JJJJ-MM-TT, key), kg, ts }, ein Wert pro Tag

import { normalizeProduct } from './calc.js';

const DB_NAME = 'korb';
const DB_VERSION = 2;

let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('products')) {
        const p = db.createObjectStore('products', { keyPath: 'id' });
        p.createIndex('kind', 'kind');
      }
      if (!db.objectStoreNames.contains('entries')) {
        const e = db.createObjectStore('entries', { keyPath: 'id', autoIncrement: true });
        e.createIndex('date', 'date');
        e.createIndex('productId', 'productId');
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('weights')) {
        db.createObjectStore('weights', { keyPath: 'date' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function wrap(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function store(name, mode = 'readonly') {
  const db = await open();
  return db.transaction(name, mode).objectStore(name);
}

export async function getProduct(id) {
  return normalizeProduct(await wrap((await store('products')).get(id)));
}

export async function putProduct(product) {
  product.updatedAt = new Date().toISOString();
  if (!product.createdAt) product.createdAt = product.updatedAt;
  await wrap((await store('products', 'readwrite')).put(product));
  return product;
}

export async function deleteProduct(id) {
  return wrap((await store('products', 'readwrite')).delete(id));
}

export async function allProducts() {
  return (await wrap((await store('products')).getAll())).map(normalizeProduct);
}

export async function addEntry(entry) {
  const id = await wrap((await store('entries', 'readwrite')).add(entry));
  entry.id = id;
  return entry;
}

export async function putEntry(entry) {
  return wrap((await store('entries', 'readwrite')).put(entry));
}

export async function deleteEntry(id) {
  return wrap((await store('entries', 'readwrite')).delete(id));
}

export async function allEntries() {
  return wrap((await store('entries')).getAll());
}

export async function getMeta(key) {
  const row = await wrap((await store('meta')).get(key));
  return row ? row.value : undefined;
}

export async function setMeta(key, value) {
  return wrap((await store('meta', 'readwrite')).put({ key, value }));
}

export async function allMeta() {
  return wrap((await store('meta')).getAll());
}

export async function allWeights() {
  return wrap((await store('weights')).getAll());
}

export async function putWeight(w) {
  return wrap((await store('weights', 'readwrite')).put(w));
}

export async function deleteWeight(date) {
  return wrap((await store('weights', 'readwrite')).delete(date));
}

// Spielt geplante Daten (aus planImport) in einem Schritt ein: entweder alles
// oder bei einem Fehler gar nichts.
export async function importData({ products, entries, meta, weights = [] }) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['products', 'entries', 'meta', 'weights'], 'readwrite');
    const ps = tx.objectStore('products');
    const es = tx.objectStore('entries');
    const ms = tx.objectStore('meta');
    const ws = tx.objectStore('weights');
    for (const p of products) ps.put(p);
    for (const e of entries) es.add(e);
    for (const m of meta) ms.put(m);
    for (const w of weights) ws.put(w);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Abgebrochen'));
  });
}

// Mehrere Buchungen auf einmal löschen
export async function deleteEntries(ids) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('entries', 'readwrite');
    const es = tx.objectStore('entries');
    for (const id of ids) es.delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// Stores leeren (zum Testen: alles zurücksetzen)
export async function clearStores(names) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(names, 'readwrite');
    for (const n of names) tx.objectStore(n).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// Bittet den Browser, die Daten nicht automatisch zu löschen.
export async function requestPersistence() {
  try {
    if (navigator.storage && navigator.storage.persist) {
      return await navigator.storage.persist();
    }
  } catch (_) { /* egal */ }
  return false;
}
