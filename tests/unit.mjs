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
