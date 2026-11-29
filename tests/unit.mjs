// Unit-Tests ohne Browser: Berechnung, BLS-Referenzen, Kantinen-Schätzung.
// Aufruf: node tests/unit.mjs
import fs from 'fs';
globalThis.fetch = async (p) => ({ ok: true, json: async () => JSON.parse(fs.readFileSync(new URL('../' + p, import.meta.url))) });
const refdb = await import('../js/refdb.js');
const C = await import('../js/calc.js');
const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) process.exitCode = 1; };

// Metzger: Kotelett aus dem BLS
const kot = await refdb.getRef('bls:U622100');
const pk = { id: 'loose:x', kind: 'loose', name: kot.name, refId: kot.id, edible: kot.edible, per100: {} };
const ek = C.makeEntry({ type: 'loose', product: pk, per100: C.profileFor(pk, kot), grams: 500, edible: kot.edible });
ok(Math.abs(ek.kcal - 500 * 0.8 * 175 / 100) < 0.1, `Kotelett 500 g (80 % essbar) → ${ek.kcal} kcal, B1 ${ek.n.vitB1} mg, Jod ${ek.n.iodine} µg`);

// Salami verpackt: Packung + BLS-Referenz über OFF-Kategorie
const sal = await refdb.refForCategories(['en:meats', 'en:salamis']);
ok(sal && sal.code === 'W140000', 'OFF en:salamis → ' + (sal && sal.name));
const ps = { id: '1', kind: 'barcode', name: 'Gutsalami', grams: 200, per100: { kcal: 380, salt: 4.5 }, refId: sal.id };
const pr = C.profileFor(ps, sal);
ok(pr.kcal === 380 && pr.vitB12 > 0 && pr.iodine != null, `Packung kcal 380, B12 ${pr.vitB12} µg, Jod ${pr.iodine} µg aus BLS`);

// Kantine: 3 Tage mit Gericht, 2 ohne
const kantine = { id: 'meal:k', kind: 'meal', name: 'Kantine Mittag', portionKcal: 700 };
const schnitzel = await refdb.getRef((await refdb.search('Wiener Schnitzel', { mode: 'dish', limit: 1 }))[0].id);
const pommes = (await refdb.search('Pommes frites', { mode: 'dish', limit: 1 }))[0];
const gulasch = (await refdb.search('Gulasch', { mode: 'dish', limit: 1 }))[0];
const salat = (await refdb.search('Gurkensalat', { mode: 'dish', limit: 1 }))[0];
const comp = (r, g) => ({ refId: r.id, name: r.name, grams: g, per100: r.values });
const e1 = C.makeMeal({ product: kantine, components: [comp(schnitzel, 180), comp(pommes, 200)] });
const e2 = C.makeMeal({ product: kantine, components: [comp(gulasch, 350), comp(salat, 100)] });
const e3 = C.makeMeal({ product: kantine, components: [comp(schnitzel, 150), comp(salat, 150)] });
const g1 = C.makeMeal({ product: kantine, kcal: 700, auto: true });
const g2 = C.makeMeal({ product: kantine, kcal: 900, auto: false }); // von Hand geändert
ok(e1.kcal > 600 && e1.n.protein > 20, `Schnitzel+Pommes → ${e1.kcal} kcal, ${e1.n.protein.toFixed(0)} g Eiweiß`);
const est = C.withEstimates([e1, e2, e3, g1, g2]);
const avg = (e1.kcal + e2.kcal + e3.kcal) / 3;
ok(Math.abs(est[3].kcal - Math.round(avg * 10) / 10) < 0.1 && est[3].estimated, `ohne Angabe (auto): kcal gelernt ${est[3].kcal} (Ø der 3 Angaben)`);
ok(est[4].kcal === 900 && est[4].n.vitC > 0, `von Hand 900 kcal bleibt, Vitamin C geschätzt ${est[4].n.vitC.toFixed(1)} mg`);
const ratio = (e1.n.salt + e2.n.salt + e3.n.salt) / (e1.kcal + e2.kcal + e3.kcal);
ok(Math.abs(est[4].n.salt - ratio * 900) < 0.01, 'Salz pro kcal wie bei den angegebenen Gerichten');
// Nur 1 Angabe: Nährwerte geschätzt, kcal nicht gelernt
const est2 = C.withEstimates([e1, g1]);
ok(est2[1].kcal === 700 && est2[1].estimated, 'mit 1 Angabe: kcal bleibt 700, Nährwerte geschätzt');
const t = C.totals(est);
ok(t.coverage.vitC > 0.99, `Abdeckung Vitamin C mit Schätzung: ${(t.coverage.vitC * 100).toFixed(0)} %`);

// Backup & Export
const B = await import('../js/backup.js');
const waste = { ...ek, type: 'waste', ts: '2026-11-02T18:00:00.000Z', date: '2026-11-02', snap: { ...ek.snap, name: 'Brot, "hell"' } };
const all = [{ ...ek, id: 1 }, { ...e1, id: 2, ts: '2026-11-01T11:30:00.000Z' }, { ...g1, id: 3, ts: '2026-11-02T11:30:00.000Z' }, { ...waste, id: 4 }];
// nachträglich ergänzte Mahlzeit (andere kcal) gilt beim Einspielen als dieselbe Buchung
const edited = { ...all[2], kcal: 999, components: e1.components };
const csv = B.toCSV(C.withEstimates(all));
const lines = csv.replace(/^﻿/, '').trim().split('\r\n');
ok(lines.length === 5 && lines[0].startsWith('Datum,Uhrzeit,Art,Produkt'), `CSV: Kopfzeile + 4 Buchungen`);
ok(lines[0].includes('Jod (µg)') && lines[0].includes('Vitamin B12 (µg)'), 'CSV-Kopf mit Einheiten');
const wl = lines.find((l) => l.includes('Weggeworfen'));
ok(wl.includes('"Brot, ""hell"""') && wl.includes(`,-${ek.kcal},`), 'Weggeworfen negativ, Komma/Anführungszeichen maskiert');
ok(lines.some((l) => l.includes('Auswärts') && l.includes(',ja,')), 'Kantine ohne Angabe als „geschätzt“ markiert');
ok(lines.some((l) => l.includes('Pommes frites') && l.includes(' g;')), 'Bestandteile der Mahlzeit stehen drin');

const prods = [{ id: '1', name: 'Gutsalami', kind: 'barcode', updatedAt: '2026-11-01T00:00:00Z' }, { id: 'meal:k', name: 'Kantine Mittag', kind: 'meal', updatedAt: '2026-11-01T00:00:00Z' }];
const bk = B.makeBackup({ products: prods, entries: all, meta: [{ key: 'mealsSeeded', value: true }, { key: 'lastBackup', value: 'x' }] });
const parsed = B.parseBackup(JSON.stringify(bk));
ok(parsed.entries.length === 4 && parsed.meta.length === 1, 'Backup lesen (lastBackup wird nicht mitgesichert)');
let err = '';
try { B.parseBackup('{"foo":1}'); } catch (x) { err = x.message; }
ok(err.includes('kein Backup'), 'fremde Datei abgelehnt: ' + err);
// Einspielen auf leeres Gerät
const p1 = B.planImport(parsed, { entries: [], products: [], meta: [] });
ok(p1.entries.length === 4 && p1.entries.every((e) => e.id == null) && p1.products.length === 2, 'leeres Gerät: alles kommt dazu, neue Nummern');
// Einspielen in vorhandene Daten: doppelte Buchungen übersprungen, neueres Produkt gewinnt
const newer = { ...prods[0], name: 'Gutsalami neu', updatedAt: '2026-11-05T00:00:00Z' };
const older = { ...prods[1], name: 'Kantine alt', updatedAt: '2026-10-01T00:00:00Z' };
const p2 = B.planImport(parsed, { entries: [...all.slice(0, 2), edited], products: [newer, older], meta: [{ key: 'mealsSeeded', value: true }] });
ok(p2.summary.entriesNew === 1 && p2.summary.entriesSkipped === 3, 'zusammenführen: 1 neu, 3 schon da (auch die nachträglich geänderte)');
ok(p2.products.length === 1 && p2.products[0].id === 'meal:k' && p2.summary.productsUpdated === 1, 'Produkte: das zuletzt geänderte gewinnt');
ok(p2.meta.length === 0, 'vorhandene Einstellungen bleiben');
const fresh = { id: 'meal:k', name: 'Kantine Mittag', kind: 'meal', seeded: true, createdAt: '2026-11-29T00:00:00Z', updatedAt: '2026-11-29T00:00:00Z' };
const p3 = B.planImport(parsed, { entries: [], products: [fresh], meta: [] });
ok(p3.products.some((p) => p.id === 'meal:k' && p.updatedAt === '2026-11-01T00:00:00Z'), 'neues Handy: Standard-Favorit wird durch den aus dem Backup ersetzt');
const p4 = B.planImport(parsed, { entries: [], products: [{ ...fresh, updatedAt: '2026-11-29T01:00:00Z' }], meta: [] });
ok(!p4.products.some((p) => p.id === 'meal:k'), 'geänderter Standard-Favorit (neuer) bleibt');
// Erinnerung
const now = new Date('2026-11-29T12:00:00Z');
ok(!B.backupDue(null, null, now), 'ohne Buchungen keine Erinnerung');
ok(!B.backupDue(null, '2026-11-25T10:00:00Z', now), 'erste Buchung vor 4 Tagen: noch keine Erinnerung');
ok(B.backupDue(null, '2026-11-20T10:00:00Z', now), 'erste Buchung vor 9 Tagen, nie gesichert: Erinnerung');
ok(B.backupDue('2026-11-22T11:00:00Z', '2026-10-01T10:00:00Z', now) && !B.backupDue('2026-11-23T13:00:00Z', '2026-10-01T10:00:00Z', now), 'Backup vor 7 Tagen: Erinnerung, vor 6 Tagen: nicht');
