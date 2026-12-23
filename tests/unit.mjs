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
const waste = { ...ek, uid: 'waste-1', type: 'waste', ts: '2026-11-02T18:00:00.000Z', date: '2026-11-02', snap: { ...ek.snap, name: 'Brot, "hell"' } };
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

// Auswertung
const St = await import('../js/stats.js');
ok(St.isoWeek('2026-11-29') === 48 && St.isoWeek('2027-01-01') === 53 && St.isoWeek('2026-01-01') === 1, 'Kalenderwochen (ISO)');
ok(St.weekStart('2026-11-29') === '2026-11-23' && St.weekStart('2026-11-23') === '2026-11-23', 'Wochenanfang Montag');
ok(St.dateRange('2026-10-24', '2026-10-27').length === 4, 'Zeitraum über Zeitumstellung: 4 Tage');
const r = St.rangeFor(28, '2026-11-20', '2026-11-29');
ok(r.from === '2026-11-20' && St.inRampUp(r.from, '2026-11-20'), '28 Tage, aber erst seit 20.11. gebucht → ab 20.11., Anlaufphase');
ok(St.rangeFor(7, '2026-01-01', '2026-11-29').from === '2026-11-23' && !St.inRampUp('2026-11-23', '2026-01-01'), '7 Tage → ab 23.11., keine Anlaufphase');
const mk = (date, type, name, kcal, extra = {}) => ({ type, productId: name, date, ts: date + 'T10:00:00.000Z', kcal, n: { kcal, ...(extra.n || {}) }, snap: { name, isAlcohol: !!extra.alc } });
const es = [
  mk('2026-11-23', 'purchase', 'Chips', 1000),
  mk('2026-11-24', 'purchase', 'Chips', 1000),
  mk('2026-11-24', 'purchase', 'Bier', 430, { alc: true, n: { alcohol: 40 } }),
  mk('2026-11-25', 'meal', 'Kantine', 700),
  mk('2026-11-30', 'purchase', 'Brot', 2000),
  mk('2026-11-30', 'waste', 'Brot', 500),
  mk('2026-12-10', 'purchase', 'außerhalb', 9999),
];
const s = St.periodStats(es, '2026-11-23', '2026-12-02');
ok(s.nDays === 10 && s.total === 4630 && s.avg === 463, `10 Tage, 4630 kcal, Ø ${s.avg}/Tag`);
ok(s.byType.waste === 500 && s.byType.meal === 700, 'Aufteilung nach Art');
ok(s.weeks.length === 2 && s.weeks[0].week === 48 && s.weeks[0].days === 7 && s.weeks[1].days === 3 && s.weeks[1].kcal === 1500,
  'Wochen: KW 48 (7 Tage), KW 49 (3 Tage, 1500 kcal)');
ok(Math.abs(s.weeks[1].avg - 500) < 1e-9, 'Teilwoche: Ø pro Tag über 3 Tage');
ok(s.top[0].name === 'Chips' && s.top[0].count === 2 && s.top[1].name === 'Brot' && s.top[1].kcal === 1500 && s.top[1].wasteKcal === 500,
  'Top: Chips 2000 (2×), Brot 1500 (500 weggeworfen)');
ok(s.alcohol.kcal === 430 && s.alcohol.grams === 40 && Math.abs(s.alcohol.gramsPerWeek - 28) < 1e-9 && s.avgWithoutAlcohol === 420,
  'Alkohol getrennt: 430 kcal, 28 g pro Woche, Ø ohne Alkohol 420');
ok(s.perDay.length === 10 && s.perDay.find((d) => d.date === '2026-11-30').kcal === 1500, 'kcal pro Tag (mit Abzug)');

// Service Worker: alle App-Dateien in der Offline-Liste, Version zum Inhalt passend
const SWV = await import('../tools/sw-version.mjs');
const swProblems = SWV.check();
ok(!swProblems.length, 'sw.js aktuell' + (swProblems.length ? ': ' + swProblems.join('; ') : ''));

// Vorrat: Einkauf über mehrere Tage verteilen
const reis = mk('2026-11-28', 'purchase', 'Reis', 3500, { n: { protein: 70 } });
reis.snap.spreadDays = 10;
const sp = St.spreadEntries([reis, mk('2026-11-28', 'purchase', 'Brot', 1000)]);
ok(sp.length === 11 && sp.filter((e) => e.productId === 'Reis').every((e) => e.kcal === 350 && e.n.protein === 7), 'Reis 3500 kcal auf 10 Tage: 350 kcal/Tag');
const sv = St.periodStats(sp, '2026-11-28', '2026-12-02');
ok(sv.total === 1000 + 5 * 350 && sv.count === 2, `5 Tage im Zeitraum: ${sv.total} kcal, ${sv.count} Buchungen (Rest ist noch nicht gegessen)`);
ok(sv.top.find((p) => p.name === 'Reis').count === 1, 'Top-Produkte: Vorrat zählt als 1× gekauft');
const sv2 = St.periodStats(sp, '2026-12-01', '2026-12-02');
ok(sv2.total === 700 && sv2.count === 0, 'späterer Zeitraum: nur die Tagesanteile, keine neue Buchung');
const pv = { id: 'r', kind: 'barcode', name: 'Reis', grams: 1000, spreadDays: 30, per100: { kcal: 350 } };
ok(C.makeEntry({ type: 'purchase', product: pv, per100: pv.per100 }).snap.spreadDays === 30 &&
  C.makeEntry({ type: 'waste', product: pv, per100: pv.per100, grams: 100 }).snap.spreadDays == null, 'Buchung merkt sich den Vorrat (nicht beim Wegwerfen)');

// Gewicht: Trend und geschätzter Verbrauch
const wts = [];
for (let i = 0; i <= 28; i += 7) wts.push({ date: St.addDays('2026-10-15', i), kg: 90 - i * (0.5 / 7) + (i === 14 ? 0.4 : 0) });
const tr = St.weightTrend(wts, '2026-10-01', '2026-11-30');
ok(Math.abs(tr.perWeek + 0.5) < 0.05 && tr.spanDays === 28, `Trend: ${tr.perWeek.toFixed(2)} kg/Woche über ${tr.spanDays} Tage (Ausreißer geglättet)`);
const eat = [];
for (let d = '2026-10-01'; d <= '2026-11-12'; d = St.addDays(d, 1)) eat.push(mk(d, 'purchase', 'Essen', 2000));
const est3 = St.energyEstimate(eat, wts, '2026-10-01', '2026-11-30', '2026-10-01');
ok(est3.tdee && Math.abs(est3.intake - 2000) < 1e-9 && Math.abs(est3.tdee - (2000 + 0.5 / 7 * 7700)) < 60,
  `Verbrauch ≈ ${Math.round(est3.tdee)} kcal/Tag bei 2000 gegessen und −0,5 kg/Woche`);
ok(St.energyEstimate(eat, wts.slice(0, 2), '2026-10-01', '2026-11-30', '2026-10-01').reason === 'fewWeights' ||
  St.energyEstimate(eat, wts.slice(0, 3), '2026-10-01', '2026-11-30', '2026-10-01').reason === 'shortSpan', 'zu wenig Messungen: keine Schätzung');
const er = St.energyEstimate(eat, wts, '2026-10-01', '2026-11-30', '2026-10-20');
ok(er.reason === 'shortSpan' && er.spanDays === 7, 'Messungen in der Anlaufphase zählen nicht (nur noch 7 Tage übrig)');
const bkW = B.parseBackup(JSON.stringify(B.makeBackup({ products: [], entries: [], meta: [], weights: [{ date: '2026-11-01', kg: 88, ts: '2026-11-01T07:00:00Z' }] })));
const pw = B.planImport(bkW, { entries: [], products: [], meta: [], weights: [{ date: '2026-11-01', kg: 88.5, ts: '2026-11-02T07:00:00Z' }] });
ok(bkW.weights.length === 1 && pw.weights.length === 0 && B.planImport(bkW, { entries: [], products: [], meta: [] }).summary.weightsNew === 1,
  'Gewicht im Backup; beim Einspielen gewinnt der neuere Wert');
ok(B.parseBackup(JSON.stringify({ ...bk, weights: undefined })).weights.length === 0, 'altes Backup ohne Gewicht geht');

// Richtwerte und Zusammenfassung für Claude
const R = await import('../js/recommend.js');
ok(R.compare('fiber', 18, 'm', 2000).status === 'low' && R.compare('salt', 8, 'f', 2000).status === 'high' && R.compare('protein', 60, 'm', 2000).status === 'ok',
  'Richtwerte: 18 g Ballaststoffe zu wenig, 8 g Salz zu viel, 60 g Eiweiß passt');
ok(Math.abs(R.target('satFat', 'm', 2700) - 30) < 1e-9 && R.target('iron', 'f') === 16 && R.compare('protein', 60, undefined, 2000) === null &&
  R.compare('salt', 8, undefined, 2000).status === 'high' && R.compare('fiber', 18, undefined, 2000).status === 'low',
  'gesättigte Fette 10 % von 2700 kcal = 30 g; Eisen Frauen 16 mg; ohne Geschlecht: Eiweiß offen, Salz und Ballaststoffe gleich für alle');
const Su = await import('../js/summary.js');
const sumEntries = St.spreadEntries(C.withEstimates([...es, { ...e1, date: '2026-11-26', ts: '2026-11-26T11:00:00.000Z' }]));
const txt = Su.buildSummary({ entries: sumEntries, weights: wts, from: '2026-11-23', to: '2026-12-02', firstDate: '2026-11-23', sex: 'm' });
ok(txt.startsWith('# Meine Ernährungsdaten') && txt.includes('Ich möchte abnehmen') && txt.includes('**'), 'Zusammenfassung beginnt mit der Bitte');
ok(/1\. Chips: 200 kcal pro Tag/.test(txt) && txt.includes('Alkohol') && txt.includes('Achtung: Ich erfasse erst seit'), 'Top-Produkte (kcal pro Tag), Alkohol, Anlauf-Hinweis');
ok(/\| Salz \| [\d,]+ g \| höchstens 6 g \|/.test(txt) && txt.includes('für Männer'), 'Nährstoff-Tabelle mit Richtwerten');
ok(txt.includes('## Gewicht') && txt.includes('Auswärts essen'), 'Gewicht und Auswärts-Abschnitt');
{
  const t1 = Su.buildSummary({ entries: sumEntries, weights: [], from: '2026-11-26', to: '2026-11-26', firstDate: '2026-11-23' });
  ok(t1.includes('kürzer als eine Woche') && !/pro Woche\n/.test(t1) && /\| Salz \| [^|]+\| höchstens 6 g \|/.test(t1),
    'kurzer Zeitraum: Warnung, Alkohol nicht pro Woche hochgerechnet, Salz auch ohne Geschlecht bewertet');
}
ok(R.compare('zinc', 1.4, 'm', 2000, 0.07).status === 'unsure' && R.compare('protein', 50, 'm', 2000, 0.8).status === 'ok' &&
  Math.abs(R.compare('protein', 50, 'm', 2000, 0.8).projected - 62.5) < 1e-9, 'wenig erfasst: keine Bewertung; 80 % erfasst: hochgerechnet');

// Vorrat und Wegwerfen: Weggeworfenes verteilt sich auf die restlichen Vorratstage
const vReis = { type: 'purchase', productId: 'reis', date: '2026-11-01', ts: '2026-11-01T10:00:00Z', kcal: 4000, n: { kcal: 4000 }, snap: { name: 'Reis', spreadDays: 40 } };
const vReisWeg = { type: 'waste', productId: 'reis', date: '2026-11-10', ts: '2026-11-10T10:00:00Z', kcal: 2000, n: { kcal: 2000 }, snap: { name: 'Reis' } };
const rs = St.spreadEntries([vReis, vReisWeg]);
const rsDay = (d) => St.periodStats(rs, d, d).total;
ok(Math.abs(rsDay('2026-11-09') - 100) < 1e-9 && Math.abs(rsDay('2026-11-11') - (100 - 2000 / 31)) < 1e-9 && rsDay('2026-11-10') > 0,
  'Wegwerfen vom Vorrat: auf 31 Resttage verteilt, kein negativer Tag');
ok(Math.abs(St.periodStats(rs, '2026-11-01', '2026-12-10').total - 2000) < 1e-6, 'über den ganzen Vorrat: 4000 − 2000 kcal');
const rTop = St.periodStats(rs, '2026-11-06', '2026-12-03').top[0];
ok(rTop.count === 0 && St.howBought(rTop) === 'Vorrat vom 01.11.', 'Vorrat vor dem Zeitraum: „Vorrat vom 01.11.“ statt „0× gekauft“');
ok(St.periodStats(St.spreadEntries([{ ...vReisWeg, date: '2026-12-20' }, vReis]), '2026-12-20', '2026-12-20').total === -2000,
  'Wegwerfen nach Ende des Vorrats: normal abgezogen');

// Backup mit fester Kennung (uid) und gelöschten Buchungen
ok(typeof C.makeEntry({ type: 'purchase', product: pv, per100: pv.per100 }).uid === 'string', 'neue Buchung hat eine feste Kennung');
const u1 = { uid: 'u1', type: 'purchase', productId: 'x', ts: '2026-11-01T10:00:00.000Z', date: '2026-11-01', snap: { name: 'X' }, kcal: 100, n: { kcal: 100 } };
const u2 = { ...u1, uid: 'u2', ts: '2026-11-02T10:00:00.000Z', date: '2026-11-02' };
const bkU = B.parseBackup(JSON.stringify(B.makeBackup({ products: [], entries: [u1, u2], meta: [{ key: 'deleted', value: ['u9'] }] })));
const u1moved = { ...u1, ts: '2026-11-01T18:00:00.000Z' };
const pU = B.planImport(bkU, { entries: [u1moved], products: [], meta: [{ key: 'deleted', value: ['u2'] }] });
ok(pU.entries.length === 0 && pU.summary.entriesDeleted === 1 && pU.summary.entriesSkipped === 1,
  'geänderte Uhrzeit: keine Doppelbuchung; hier gelöschte kommt nicht zurück');
ok(pU.meta.some((m) => m.key === 'deleted' && m.value.includes('u2') && m.value.includes('u9')), 'Liste gelöschter Buchungen wird zusammengeführt');
const pOld = B.planImport(B.parseBackup(JSON.stringify(B.makeBackup({ products: [], entries: [{ ...u1, uid: undefined }], meta: [] }))), { entries: [], products: [], meta: [] });
ok(pOld.entries.length === 1 && typeof pOld.entries[0].uid === 'string', 'altes Backup ohne Kennung: bekommt beim Einspielen eine');

// Sicherheitsnetz für echte Daten: Ein Backup im Format vom 04.12.2026 (Beginn der echten Nutzung)
// muss sich mit jeder künftigen Version vollständig einspielen, auswerten und exportieren lassen.
// Diese Datei NIE anpassen, damit sie zum Code passt – sondern den Code so ändern, dass sie weiter geht.
{
  const fx = fs.readFileSync(new URL('./fixtures/backup-2026-12-04.json', import.meta.url), 'utf8');
  const bkF = B.parseBackup(fx);
  const plF = B.planImport(bkF, { entries: [], products: [], meta: [], weights: [] });
  ok(plF.entries.length === 7 && plF.products.length === 5 && plF.weights.length === 2 && plF.entries.every((x) => x.uid && x.id == null),
    'Backup vom 04.12.2026: alle 7 Buchungen, 5 Produkte, 2 Gewichte kommen an (auch ohne Kennung)');
  ok(['sex', 'pending', 'mealsSeeded', 'deleted'].every((k) => plF.meta.some((m) => m.key === k)), 'Backup vom 04.12.2026: Einstellungen und Vorgemerktes kommen an');
  const allF = St.spreadEntries(C.withEstimates(plF.entries));
  const sF = St.periodStats(allF, '2026-12-01', '2026-12-04');
  ok(Number.isFinite(sF.total) && sF.total > 0 && sF.byType.meal > 0 && sF.byType.waste > 0 && sF.alcohol.grams > 0,
    `Backup vom 04.12.2026: Auswertung rechnet (Ø ${Math.round(sF.avg)} kcal/Tag)`);
  const csvF = B.toCSV(C.withEstimates(plF.entries));
  ok(csvF.split('\r\n').filter(Boolean).length === 8 && !/NaN|undefined/.test(csvF), 'Backup vom 04.12.2026: CSV mit 7 Zeilen, ohne Fehlwerte');
  const twice = B.planImport(bkF, { entries: plF.entries, products: plF.products, meta: plF.meta, weights: plF.weights });
  ok(twice.summary.entriesNew === 0 && twice.products.length === 0 && twice.weights.length === 0, 'Backup vom 04.12.2026: zweimal einspielen doppelt nichts');
}

// Plausibilität (erste echte Daten: Milchbrötchen mit 134,5 g Kohlenhydraten, kcal aus kJ)
ok(C.plausibility({ kcal: 350, fat: 3.5, carbs: 134.5, protein: 25.25, fiber: 3.5 }).some((t) => t.includes('höchstens 100 g')),
  'Plausibilität: mehr als 100 g Nährstoffe pro 100 g');
ok(C.plausibility({ kcal: 1150, fat: 3.5, carbs: 56, protein: 9 }).some((t) => t.includes('kJ statt kcal')), 'Plausibilität: kJ statt kcal erkannt');
ok(!C.plausibility({ kcal: 40, fat: 0, carbs: 2.9, protein: 0.63, fiber: 0.17 }, 4.8).length &&
  !C.plausibility({ kcal: 262, fat: 13, satFat: 4.1, carbs: 26, sugar: 3, fiber: 1.9, protein: 10, salt: 1.28 }).length &&
  !C.plausibility({ kcal: 533, fat: 31, sugar: 49, protein: 7 }).length, 'Plausibilität: Bier (mit Alkohol), Pizza, Schokolade ohne KH-Angabe: kein Hinweis');

// Produkte zum Prüfen (aus dem Backup vom 17.12.2026)
{
  const prods = [
    { id: 'mb', kind: 'barcode', name: 'Milch Brötchen', per100: { kcal: 350, fat: 3.5, carbs: 134.5, protein: 25.25 } },
    { id: 'pz', kind: 'barcode', name: 'Pizza', refId: 'bls:X912033', per100: { kcal: 262, fat: 13, carbs: 26, protein: 10 } },
    { id: 'gu', kind: 'loose', name: 'Gurke', refId: 'bls:G520100', per100: {} },
    { id: 'ig', kind: 'barcode', name: 'Ignoriert', ignored: true, per100: { kcal: 1, carbs: 500 } },
    { id: 'meal:x', kind: 'meal', name: 'Kantine', per100: {} },
  ];
  const ents = [
    { type: 'purchase', productId: 'mb', date: '2026-12-04', kcal: 2696 },
    { type: 'purchase', productId: 'mb', date: '2026-12-04', kcal: 1680 },
    { type: 'purchase', productId: 'pz', date: '2026-12-04', kcal: 838.4 },
    { type: 'purchase', productId: 'pz', date: '2026-12-04', kcal: 838.4 },
  ];
  const chk = C.productChecks(prods, ents);
  ok(chk.get('mb').length === 3 && chk.get('mb').some((t) => t.includes('04.12. 2× gekauft')) && !chk.has('pz') &&
    !chk.has('gu') && !chk.has('ig') && !chk.has('meal:x'),
  'Prüfen: Milchbrötchen (Werte, ohne Verknüpfung, doppelt), 3 gleiche Pizzen nicht');
}
{
  const first = async (q) => ((await refdb.search(q, { mode: 'all', limit: 1 }))[0] || {}).id;
  ok(await first('Snackster Rote Mini Pflaumen-Tomaten') === 'bls:G561100' &&
    (await refdb.refForCategories(['en:sauces', 'en:soy-sauces'])).id === 'bls:R143000' &&
    (await refdb.refForCategories(['en:sauces', 'en:plant-based-mayonnaises'])).id === 'bls:Q991000' &&
    (await first('vegane Chipotle-Mayo')).startsWith('bls:') && !(await first('vegane Chipotle-Mayo')).includes('Schnitzel'),
  'Vorschläge: Pflaumen-Tomaten → Tomate, Sojasauce, vegane Mayo');
  ok(await first('Schweinenackensteaks in Knoblauch Kräutermarinade') === 'bls:U532100' &&
    (await refdb.categoryMatch(['en:breads'])).generic && !(await refdb.categoryMatch(['en:pizzas'])).generic &&
    await first('Kernige Dinkel Krüstchen') === 'bls:B710500' && await first('Knusper Griller Geflügelbratwurst') === 'bls:W223100',
  'Vorschläge: Füllwörter zählen nicht (Schwein Kammsteak statt Knoblauch), Brot/Wurst genauer über den Namen');
{
  const steak = { id: '2858364005760', barcode: '2858364005760', kind: 'barcode', name: 'Steak', grams: 576, edible: 1, per100: { kcal: 180 } };
  const e1 = C.makeEntry({ type: 'purchase', product: steak, per100: steak.per100, grams: 712 });
  const e0 = C.makeEntry({ type: 'purchase', product: { ...steak, id: '4000000000001', barcode: '4000000000001' }, per100: steak.per100 });
  const re = C.recalcEntry(e1, { ...steak, per100: { kcal: 200 } }, { kcal: 200 });
  ok(C.isVariableWeight(steak) && !C.isVariableWeight(e0) && C.isVariableWeight({ kind: 'barcode', id: 'x', variableWeight: true }) &&
    !C.isVariableWeight({ kind: 'loose', id: '2000000000008' }) &&
    e1.grams === 712 && e1.kcal === 1281.6 && e0.grams === 576 && re.grams === 712 && re.kcal === 1424,
  'Theke: eigenes Gewicht je Buchung, Neu berechnen behält es');
}
}

// Produkt korrigiert → Buchung neu berechnen
{
  const mb = { id: 'mb', kind: 'barcode', name: 'Milch Brötchen', grams: 480, edible: 1, per100: { kcal: 561.663, carbs: 134.5 } };
  const old = { ...C.makeEntry({ type: 'purchase', product: mb, per100: C.profileFor(mb), now: new Date('2026-12-04T15:56:48Z') }), id: 17 };
  const fixed = { ...mb, per100: { kcal: 350, carbs: 58 }, spreadDays: 3 };
  const re = C.recalcEntry(old, fixed, C.profileFor(fixed));
  ok(re && re.kcal === 1680 && re.uid === old.uid && re.id === 17 && re.ts === old.ts && re.snap.spreadDays === 3,
    'Buchung neu berechnet: 1680 kcal, Kennung, Zeitpunkt und Nummer bleiben, Vorrat übernommen');
  ok(C.recalcEntry(re, fixed, { ...C.profileFor(fixed) }) === null, 'unverändert: keine Neuberechnung');
  const w = { ...C.makeEntry({ type: 'waste', product: mb, per100: C.profileFor(mb), grams: 100 }), id: 18 };
  const rw = C.recalcEntry(w, fixed, C.profileFor(fixed));
  ok(rw.grams === 100 && rw.kcal === 350 && rw.snap.spreadDays == null, 'Weggeworfenes: Gramm bleiben, neue Werte, kein Vorrat');
}
