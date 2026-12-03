// Export, Import und Backup. Reine Funktionen, keine Seiteneffekte.
//
// Zwei Formate:
//   - Backup (JSON): alles, was in der App gespeichert ist (Produkte, Buchungen,
//     Einstellungen). Damit lässt sich die App vollständig wiederherstellen.
//   - Für Claude (CSV): eine Zeile pro Buchung mit Datum, Produkt, Menge, kcal
//     und allen Nährwerten. Weggeworfenes hat negative kcal/Nährwerte, damit
//     man einfach aufsummieren kann.

import { NUTRIENTS } from './nutrients.js';
import { TYPES, sign, newUid } from './calc.js';

export const APP_ID = 'was-im-korb-lag';
export const FORMAT = 1;

// Diese Meta-Einträge gehören zum Gerät und werden nicht mitgesichert.
const LOCAL_META = new Set(['lastBackup', 'backupNag']);

// Nach so vielen Tagen ohne Backup erinnert die App.
export const BACKUP_DAYS = 7;

// ---------------------------------------------------------------- Backup (JSON)

export function makeBackup({ products, entries, meta, weights = [], now = new Date() }) {
  return {
    app: APP_ID,
    format: FORMAT,
    exportedAt: now.toISOString(),
    counts: { products: products.length, entries: entries.length, weights: weights.length },
    products,
    entries,
    weights,
    meta: (meta || []).filter((m) => !LOCAL_META.has(m.key)),
  };
}

// Prüft eine Backup-Datei. Gibt das Backup zurück oder wirft einen Fehler mit
// verständlicher Meldung.
export function parseBackup(text) {
  let data;
  try {
    data = JSON.parse(String(text).replace(/^﻿/, ''));
  } catch (_) {
    throw new Error('Die Datei ist kein gültiges Backup (kein JSON).');
  }
  if (!data || data.app !== APP_ID) throw new Error('Die Datei ist kein Backup dieser App.');
  if (!(data.format <= FORMAT)) throw new Error('Das Backup stammt aus einer neueren App-Version. Bitte App aktualisieren.');
  if (!Array.isArray(data.products) || !Array.isArray(data.entries)) throw new Error('Das Backup ist unvollständig.');
  for (const p of data.products) {
    if (!p || typeof p.id !== 'string' || !p.name) throw new Error('Das Backup enthält ein ungültiges Produkt.');
  }
  for (const e of data.entries) {
    if (!e || !TYPES[e.type] || typeof e.ts !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(e.date || '') || !e.snap) {
      throw new Error('Das Backup enthält eine ungültige Buchung.');
    }
  }
  // Ältere Backups (vor Dezember 2026) enthalten noch kein Gewicht
  data.weights = Array.isArray(data.weights) ? data.weights : [];
  for (const w of data.weights) {
    if (!w || !/^\d{4}-\d\d-\d\d$/.test(w.date || '') || !(Number(w.kg) > 0)) throw new Error('Das Backup enthält ein ungültiges Gewicht.');
  }
  data.meta = Array.isArray(data.meta) ? data.meta.filter((m) => m && typeof m.key === 'string' && !LOCAL_META.has(m.key)) : [];
  return data;
}

// Erkennungsmerkmal einer Buchung (unabhängig von der Nummer in der Datenbank).
// Ältere Buchungen ohne feste Kennung (uid) werden daran erkannt.
export function entryKey(e) {
  return `${e.ts}|${e.type}|${e.productId}`;
}

function deletedOf(meta) {
  const m = (meta || []).find((x) => x.key === 'deleted');
  return m && Array.isArray(m.value) ? m.value : [];
}

function untouchedDefault(p) {
  return !!p.seeded && p.createdAt === p.updatedAt;
}

// Plant das Einspielen eines Backups in die vorhandenen Daten (zusammenführen,
// nichts wird gelöscht):
//   - Buchungen, die es schon gibt, bleiben wie sie sind; fehlende kommen dazu.
//     Erkannt an der festen Kennung (uid), bei älteren an Zeitpunkt/Art/Produkt.
//     Auf diesem Gerät gelöschte Buchungen kommen nicht zurück.
//   - Produkte: das zuletzt geänderte gewinnt. Unveränderte Standard-Favoriten
//     (beim ersten Start angelegt) verlieren immer gegen das Backup.
//   - Einstellungen: nur fehlende kommen dazu.
//   - Gewicht: ein Wert pro Tag; fehlende Tage kommen dazu, sonst gewinnt der neuere.
export function planImport(backup, existing) {
  const have = new Set(existing.entries.map(entryKey));
  const haveUid = new Set(existing.entries.map((e) => e.uid).filter(Boolean));
  const deletedHere = deletedOf(existing.meta);
  const gone = new Set(deletedHere);
  const entries = [];
  let entriesDeleted = 0;
  for (const e of backup.entries) {
    if (e.uid && gone.has(e.uid)) { entriesDeleted++; continue; }
    const k = entryKey(e);
    if ((e.uid && haveUid.has(e.uid)) || have.has(k)) continue;
    have.add(k);
    const copy = { ...e };
    delete copy.id; // neue Nummer vergeben, sonst würden vorhandene überschrieben
    if (!copy.uid) copy.uid = newUid();
    haveUid.add(copy.uid);
    entries.push(copy);
  }
  const byId = new Map(existing.products.map((p) => [p.id, p]));
  const products = [];
  let productsUpdated = 0;
  for (const p of backup.products) {
    const old = byId.get(p.id);
    if (!old) products.push(p);
    else if ((untouchedDefault(old) && p.updatedAt !== old.updatedAt) || (p.updatedAt || '') > (old.updatedAt || '')) { products.push(p); productsUpdated++; }
  }
  const haveMeta = new Set((existing.meta || []).map((m) => m.key));
  const meta = backup.meta.filter((m) => m.key !== 'deleted' && !haveMeta.has(m.key));
  // Liste gelöschter Buchungen zusammenführen (für den nächsten Handywechsel)
  // (nur uids, die es hier nicht mehr gibt: Vorhandenes bleibt gültig)
  const existingUids = new Set(existing.entries.map((e) => e.uid).filter(Boolean));
  const deletedThere = deletedOf(backup.meta).filter((u) => !gone.has(u) && !existingUids.has(u));
  if (deletedThere.length) meta.push({ key: 'deleted', value: [...deletedHere, ...deletedThere] });
  const wByDate = new Map((existing.weights || []).map((w) => [w.date, w]));
  const weights = (backup.weights || []).filter((w) => {
    const old = wByDate.get(w.date);
    return !old || (old.kg !== w.kg && (w.ts || '') > (old.ts || ''));
  });
  return {
    entries, products, meta, weights,
    summary: {
      entriesNew: entries.length,
      entriesSkipped: backup.entries.length - entries.length - entriesDeleted,
      entriesDeleted,
      productsNew: products.length - productsUpdated,
      productsUpdated,
      weightsNew: weights.length,
    },
  };
}

// ---------------------------------------------------------------- CSV für Claude

function num(x, digits = 3) {
  if (x == null || !Number.isFinite(Number(x))) return '';
  const f = 10 ** digits;
  const v = Math.round(Number(x) * f) / f;
  return String(Object.is(v, -0) ? 0 : v);
}

function cell(v) {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function time(ts) {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export const CSV_BASE_COLUMNS = [
  'Datum', 'Uhrzeit', 'Art', 'Produkt', 'Marke', 'Gramm', 'Essbarer Anteil (%)', 'kcal',
  'Geschätzt', 'Alkoholisches Getränk', 'Bestandteile', 'Referenz-Lebensmittel (BLS)', 'Vorrat für Tage',
];

// Eine Zeile pro Buchung, sortiert nach Zeit. `entries` sollten bereits durch
// withEstimates() gelaufen sein, damit geschätzte Kantinen-Werte enthalten sind.
export function toCSV(entries) {
  const header = [...CSV_BASE_COLUMNS, ...NUTRIENTS.filter((n) => n.key !== 'kcal').map((n) => `${n.label} (${n.unit})`)];
  const rows = [header.map(cell).join(',')];
  const sorted = [...entries].sort((a, b) => a.ts.localeCompare(b.ts));
  for (const e of sorted) {
    const s = sign(e);
    const n = e.n || {};
    const meal = e.type === 'meal';
    const comps = meal && e.components && e.components.length
      ? e.components.map((c) => `${c.name} ${num(c.grams, 0)} g`).join('; ')
      : '';
    const row = [
      e.date,
      time(e.ts),
      TYPES[e.type] + (e.type === 'waste' ? ' (abgezogen)' : ''),
      e.snap.name,
      e.snap.brand || '',
      meal ? '' : num(e.grams, 1),
      meal ? '' : num((e.snap.edible == null ? 1 : e.snap.edible) * 100, 0),
      num(s * (n.kcal != null ? n.kcal : e.kcal), 1),
      e.estimated ? 'ja' : (meal && !comps ? 'Schätzung von Hand' : ''),
      e.snap.isAlcohol ? 'ja' : '',
      comps,
      e.snap.refName || '',
      e.snap.spreadDays > 1 ? e.snap.spreadDays : '',
    ];
    for (const nu of NUTRIENTS) {
      if (nu.key === 'kcal') continue;
      row.push(n[nu.key] != null ? num(s * n[nu.key]) : '');
    }
    rows.push(row.map(cell).join(','));
  }
  // BOM, damit Tabellenprogramme die Umlaute richtig anzeigen
  return '﻿' + rows.join('\r\n') + '\r\n';
}

// ---------------------------------------------------------------- Erinnerung

// Tage seit dem letzten Backup (bzw. seit der ersten Buchung, wenn es noch nie
// eins gab). null = keine Buchungen, also nichts zu sichern.
export function daysSinceBackup(lastBackup, firstEntryTs, now = new Date()) {
  const since = lastBackup || firstEntryTs;
  if (!since) return null;
  return Math.floor((now - new Date(since)) / 864e5);
}

export function backupDue(lastBackup, firstEntryTs, now = new Date()) {
  const d = daysSinceBackup(lastBackup, firstEntryTs, now);
  return d != null && d >= BACKUP_DAYS;
}

// Dateiname mit Datum, z. B. korb-backup-2026-11-29.json
export function fileName(kind, date, ext) {
  return `korb-${kind}-${date}.${ext || (kind === 'backup' ? 'json' : 'csv')}`;
}
