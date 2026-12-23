// Browser-Test (Playwright, Chromium): Scan mit simulierter Kamera, ohne Barcode,
// Kantine mit Gerichten + Lernen, Nährwert-Übersicht. Open Food Facts wird simuliert.
// Vorher einmal: python3 tests/make_fake_camera.py
// Aufruf: node tests/e2e.js   (Screenshots landen in tests/.cache/)
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const S = path.join(__dirname, '.cache');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
let swExtra = ''; // simuliert eine neue Version von sw.js
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  if (f.endsWith('sw.js')) { res.end(fs.readFileSync(f, 'utf8') + swExtra); return; }
  fs.createReadStream(f).pipe(res);
}).listen(8765);
const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) process.exitCode = 1; };
// Eigener Rückfrage-Dialog der App: Text lesen und bestätigen
const askOk = async (pg) => {
  await pg.waitForSelector('#ask-dialog[open]');
  const t = await pg.textContent('#ask-text');
  await pg.click('#ask-ok');
  return t;
};
(async () => {
  const browser = await chromium.launch({ channel: 'chromium', args: [
    '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${S}/ean.y4m`] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['camera'], acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push(m.text()); });
  await ctx.route(/openfoodfacts/, (route) => route.fulfill({ json: { status: 1, product: {
    product_name: 'Ritter Sport Vollmilch', brands: 'Ritter Sport', quantity: '100 g',
    product_quantity: '100', product_quantity_unit: 'g', categories_tags: ['en:snacks', 'en:chocolates', 'en:milk-chocolates'],
    nutriments: { 'energy-kcal_100g': 533, fat_100g: 31, sugars_100g: 49, proteins_100g: 7, salt_100g: 0.2 } } } }));
  const n = () => page.evaluate(async () => (await window.__korb.db.allEntries()).length);
  await page.goto('http://localhost:8765/');

  // 1) Scan → Referenz aus BLS per Kategorie
  await page.click('#cam-toggle');
  await page.waitForSelector('#product-dialog[open]', { timeout: 30000 });
  await page.waitForFunction(() => document.querySelector('#pf-ref-name').textContent !== 'keine Referenz' && document.querySelector('#pf-ref-name').textContent !== '–', null, { timeout: 10000 });
  ok((await page.textContent('#pf-ref-name')) === 'Vollmilchschokolade', 'Referenz vorbelegt: ' + await page.textContent('#pf-ref-name'));
  await page.click('summary:has-text("Alle weiteren Werte")');
  ok((await page.getAttribute('[name=n_iodine]', 'placeholder')) !== '', 'Jod-Platzhalter aus BLS: ' + await page.getAttribute('[name=n_iodine]', 'placeholder'));
  await page.click('#pf-save');
  await page.waitForTimeout(400);
  await page.click('#cam-toggle');

  // 2) Ohne Barcode: Kotelett
  await page.click('[data-view=add]');
  await page.fill('#loose-search', 'kotelett');
  await page.waitForSelector('#loose-list li:has-text("Schwein Kotelett")');
  const first = await page.locator('#loose-list li.clickable').first().textContent();
  ok(first.includes('Schwein Kotelett'), 'erster Treffer: ' + first.slice(0, 50));
  await page.screenshot({ path: `${S}/s3-loose.png` });
  await page.locator('#loose-list li.clickable').first().click();
  await page.waitForSelector('#amount-dialog[open]');
  ok((await page.inputValue('#amount-form [name=ediblePct]')) === '80', 'Essbarer Anteil 80 % vorbelegt');
  await page.fill('#amount-form [name=value]', '500');
  await page.click('#am-ok');
  await page.waitForTimeout(300);
  ok((await n()) === 2, 'Kotelett gebucht');

  // 3) Kantine mit Gerichten, 3× → lernt
  await page.click('[data-seg=meal]');
  const dishes = [['Wiener Schnitzel', 'Pommes frites'], ['Gulasch', 'Salzkartoffeln'], ['Currywurst', null]];
  for (const [a, b] of dishes) {
    await page.click('#meal-list li:has-text("Kantine Mittag")');
    await page.waitForSelector('#meal-dialog[open]');
    for (const q of [a, b].filter(Boolean)) {
      await page.click('#ml-add');
      await page.waitForSelector('#ref-dialog[open]');
      await page.fill('#ref-search', q);
      await page.waitForSelector('#ref-list li.clickable');
      await page.locator('#ref-list li.clickable').first().click();
      await page.waitForTimeout(100);
    }
    if (a === 'Wiener Schnitzel') await page.screenshot({ path: `${S}/s3-meal.png` });
    ok(await page.isHidden('#ml-kcal-box'), `${a}: kcal aus Gerichten (${(await page.textContent('#ml-total')).slice(0, 40)})`);
    await page.click('#ml-ok');
    await page.waitForTimeout(300);
  }
  // 4) Kantine ohne Angabe → gelernte kcal
  await page.click('#meal-list li:has-text("Kantine Mittag")');
  await page.waitForSelector('#meal-dialog[open]');
  const learnTxt = await page.textContent('#ml-learn');
  const kcalVal = await page.inputValue('#meal-form [name=kcal]');
  ok(learnTxt.includes('Durchschnitt deiner 3') && kcalVal !== '700', `gelernt: ${kcalVal} kcal – ${learnTxt.slice(0, 50)}`);
  // Chips „zuletzt gegessen“
  ok((await page.locator('#ml-recent button').count()) >= 4, 'zuletzt gegessen: ' + (await page.locator('#ml-recent button').count()) + ' Gerichte');
  await page.screenshot({ path: `${S}/s3-meal-learn.png` });
  await page.click('#ml-ok');
  await page.waitForTimeout(300);

  // 5) Verlauf: geschätzte Mahlzeit, nachträglich Gericht angeben
  await page.click('[data-view=history]');
  await page.click('[data-hseg=days]');
  await page.waitForTimeout(300);
  const estRow = page.locator('#history li:has-text("geschätzt aus 3")');
  ok((await estRow.count()) === 1, 'Verlauf zeigt „geschätzt aus 3 Angabe(n)“');
  await page.screenshot({ path: `${S}/s3-history.png` });
  await estRow.click();
  await page.waitForSelector('#meal-dialog[open]');
  await page.locator('#ml-recent button').first().click();
  await page.click('#ml-ok');
  await page.waitForTimeout(300);
  ok((await page.locator('#history li:has-text("geschätzt")').count()) === 0, 'nachträglich Gericht angegeben → keine Schätzung mehr');

  // 6) Auswertung (Standard 28 Tage) und Nährwerte
  await page.click('[data-hseg=stats]');
  await page.waitForSelector('#stats .tile');
  const st = await page.textContent('#stats');
  ok(st.includes('Ø pro Tag') && st.includes('Top-Produkte') && st.includes('Hinweis: Du erfasst erst seit'), 'Auswertung mit Kennzahlen, Top-Produkten, Anlauf-Hinweis');
  await page.click('.st-all');
  await page.waitForSelector('#nutr-dialog[open]');
  const txt = await page.textContent('#nutr-body');
  ok(txt.includes('Jod') && txt.includes('Omega-3') && txt.includes('Biotin'), 'Übersicht mit Jod, Omega-3, Biotin');
  await page.screenshot({ path: `${S}/s3-nutr.png` });
  await page.click('#nutr-close');

  // 7) Daten: Backup speichern, CSV für Claude
  await page.click('#data-btn');
  await page.waitForSelector('#data-dialog[open]');
  ok((await page.textContent('#dd-status')).includes('Noch kein Backup'), 'Status: ' + await page.textContent('#dd-status'));
  await page.screenshot({ path: `${S}/s4-data.png` });
  let [dl] = await Promise.all([page.waitForEvent('download'), page.click('#dd-backup')]);
  const bkPath = `${S}/backup.json`;
  await dl.saveAs(bkPath);
  const bk = JSON.parse(fs.readFileSync(bkPath, 'utf8'));
  ok(/^korb-backup-\d{4}-\d\d-\d\d\.json$/.test(dl.suggestedFilename()) && bk.entries.length === 6 && bk.products.length >= 3,
    `Backup ${dl.suggestedFilename()}: ${bk.entries.length} Buchungen, ${bk.products.length} Produkte`);
  await page.waitForFunction(() => document.querySelector('#dd-status').textContent.includes('heute'));
  ok(!(await page.getAttribute('#data-btn', 'class')).includes('due'), 'nach Backup: Status „heute“, kein roter Punkt');
  [dl] = await Promise.all([page.waitForEvent('download'), page.click('#dd-csv')]);
  const csv = fs.readFileSync(await dl.path(), 'utf8').replace(/^﻿/, '').trim().split('\r\n');
  ok(csv.length === 7 && csv[0].startsWith('Datum,Uhrzeit,Art,Produkt') && csv.some((l) => l.includes('Ritter Sport Vollmilch')),
    `CSV ${dl.suggestedFilename()}: ${csv.length - 1} Zeilen`);
  await page.click('#dd-close');

  // 8) Erinnerung: Backup 8 Tage alt → Hinweis beim Start, einmal am Tag
  await page.evaluate(async () => {
    await window.__korb.db.setMeta('lastBackup', new Date(Date.now() - 8 * 864e5).toISOString());
    await window.__korb.db.setMeta('backupNag', '');
  });
  await page.reload();
  await page.waitForSelector('#toast:not([hidden])');
  ok((await page.textContent('#toast-text')).includes('vor 8 Tagen'), 'Erinnerung: ' + await page.textContent('#toast-text'));
  ok((await page.getAttribute('#data-btn', 'class')).includes('due'), 'roter Punkt am Daten-Knopf');
  await page.screenshot({ path: `${S}/s4-reminder.png` });
  await page.click('#toast-action');
  await page.waitForSelector('#data-dialog[open]');
  await page.click('#dd-close');
  await page.reload();
  await page.waitForTimeout(800);
  ok(await page.isHidden('#toast'), 'am selben Tag keine zweite Erinnerung');

  // 9) Einspielen auf „neuem Handy“ (frischer Browser-Speicher), danach nochmal → nichts doppelt
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const p2 = await ctx2.newPage();
  p2.on('pageerror', (e) => errors.push(e.message));
  await p2.goto('http://localhost:8765/');
  await p2.click('#data-btn');
  const n2 = () => p2.evaluate(async () => (await window.__korb.db.allEntries()).length);
  for (const round of [1, 2]) {
    let dialogMsg = '';
    const [chooser] = await Promise.all([p2.waitForEvent('filechooser'), p2.click('#dd-import')]);
    await chooser.setFiles(bkPath);
    if (round === 1) dialogMsg = await askOk(p2);
    await p2.waitForSelector('#toast:not([hidden])');
    const t = await p2.textContent('#toast-text');
    if (round === 1) ok(dialogMsg.includes('6 neue Buchungen') && (await n2()) === 6 && t.includes(`${bk.products.length} Produkte`), `eingespielt: ${t}`);
    else ok(t.includes('Nichts Neues') && (await n2()) === 6, `zweites Mal: ${t}`);
    await p2.evaluate(() => { document.querySelector('#toast').hidden = true; });
  }
  await p2.click('#dd-close');
  await p2.click('[data-view=history]');
  await p2.click('[data-hseg=days]');
  await p2.waitForTimeout(300);
  ok((await p2.locator('#history li').count()) === 6, 'Verlauf auf dem neuen Gerät zeigt 6 Buchungen');
  // fremde Datei
  fs.writeFileSync(`${S}/fremd.json`, '{"hallo":1}');
  await p2.click('#data-btn');
  const [ch2] = await Promise.all([p2.waitForEvent('filechooser'), p2.click('#dd-import')]);
  await ch2.setFiles(`${S}/fremd.json`);
  await p2.waitForSelector('#toast:not([hidden])');
  ok((await p2.textContent('#toast-text')).includes('kein Backup'), 'fremde Datei: ' + await p2.textContent('#toast-text'));
  await ctx2.close();

  // 10) Auswertung mit 6 Wochen Beispieldaten
  const ctx3 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const p3 = await ctx3.newPage();
  p3.on('pageerror', (e) => errors.push(e.message));
  await p3.goto('http://localhost:8765/');
  await p3.evaluate(async () => {
    const { db } = window.__korb;
    const day = (n) => { const d = new Date(); d.setDate(d.getDate() - n); d.setHours(18, 0, 0, 0); return d; };
    const loc = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const add = (n, type, name, kcal, extra = {}) => db.addEntry({ type, productId: 'p:' + name, ts: day(n).toISOString(), date: loc(day(n)),
      grams: 500, kcal, n: { kcal, protein: kcal / 20, alcohol: extra.alc || 0 }, snap: { name, edible: 1, isAlcohol: !!extra.alc } });
    for (let w = 0; w < 6; w++) {
      const b = w * 7;
      await add(b + 1, 'purchase', 'Vollkornbrot', 1250);
      await add(b + 1, 'purchase', 'Gouda jung', 1800 - w * 100);
      await add(b + 2, 'purchase', 'Kartoffelchips', 2700);
      await add(b + 2, 'purchase', 'Pils 6 × 0,5 l', 1290, { alc: 120 });
      await add(b + 3, 'meal', 'Kantine Mittag', 700);
      await add(b + 4, 'meal', 'Kantine Mittag', 700);
      await add(b + 4, 'purchase', 'Haferflocken', 1870);
      await add(b + 5, 'purchase', 'Nudeln', 1790);
      await add(b + 5, 'purchase', 'Äpfel', 400);
      await add(b + 6, 'waste', 'Vollkornbrot', 300);
    }
  });
  await p3.click('[data-view=history]');
  await p3.click('[data-hseg=stats]');
  await p3.waitForSelector('#stats .tile');
  const s28 = await p3.textContent('#stats');
  ok(!s28.includes('Hinweis: Du erfasst') && s28.includes('Kartoffelchips') && s28.includes('Alkohol'), '28 Tage: kein Anlauf-Hinweis, Top + Alkohol');
  const firstTop = await p3.locator('#stats .st-card:has(h3:has-text("Top-Produkte")) .hbar-label').first().textContent();
  ok(firstTop.startsWith('1. Kartoffelchips'), 'Platz 1: ' + firstTop);
  ok((await p3.locator('#stats .st-card:has(h3:has-text("kcal pro Woche")) .hbar').count()) >= 4, 'kcal pro Woche: mind. 4 Wochen');
  ok((await p3.locator('.daybar').count()) === 28, '28 Säulen im Tagesdiagramm');
  await p3.locator('.daybar').nth(20).click();
  ok(/: [\d.]+ kcal/.test(await p3.textContent('.daychart-cap')), 'Säule antippen: ' + await p3.textContent('.daychart-cap'));
  await p3.screenshot({ path: `${S}/s4-stats.png`, fullPage: true });
  // Gewicht: ohne Messungen nur Hinweis, dann über den Dialog und als Verlauf
  ok((await p3.textContent('#stats')).includes('Trag ab und zu dein Gewicht ein'), 'Gewicht: Hinweis ohne Messungen');
  await p3.evaluate(async () => {
    const { db } = window.__korb;
    const loc = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    for (const n of [35, 28, 21, 14, 7]) await db.putWeight({ date: loc(n), kg: 92 - (35 - n) * 0.07, ts: new Date().toISOString() });
  });
  await p3.click('#wt-add');
  await p3.waitForSelector('#weight-dialog[open]');
  ok(await p3.waitForFunction(() => document.activeElement.name === 'kg', null, { timeout: 2000 }).then(() => true, () => false), 'Gewicht-Dialog: Fokus im kg-Feld');
  await p3.fill('#weight-form [name=kg]', '89.5');
  await p3.click('#wt-ok');
  await p3.waitForSelector('#stats .wchart');
  const wtxt = await p3.textContent('#stats');
  ok(wtxt.includes('89,5') && /−0,\d kg\/Woche/.test(wtxt), 'Gewicht: zuletzt 89,5 kg, Trend kg/Woche');
  ok(wtxt.includes('Geschätzter Verbrauch: ≈'), 'Verbrauch geschätzt: ' + (wtxt.match(/Geschätzter Verbrauch: ≈ [\d.]+ kcal/) || [''])[0]);
  await p3.locator('#stats .st-card:has(h3:has-text("Gewicht"))').screenshot({ path: `${S}/s6-weight.png` });
  await p3.click('#stats summary:has-text("Alle Messungen (6)")');
  await p3.click('#stats .wlist li:has-text("89,5 kg")');
  await p3.waitForSelector('#weight-dialog[open]');
  await p3.click('#wt-delete');
  await askOk(p3);
  await p3.waitForTimeout(300);
  ok((await p3.evaluate(async () => (await window.__korb.db.allWeights()).length)) === 5, 'Messung gelöscht');
  await p3.click('[data-days="0"]');
  await p3.waitForTimeout(300);
  ok((await p3.textContent('#stats')).includes('Hinweis: Du erfasst'), 'Gesamt: Anlauf-Hinweis');
  await p3.click('[data-days="custom"]');
  await p3.fill('#st-from', await p3.evaluate(() => { const d = new Date(); d.setDate(d.getDate() - 13); return d.toISOString().slice(0, 10); }));
  await p3.dispatchEvent('#st-from', 'change');
  await p3.waitForTimeout(300);
  ok((await p3.textContent('.st-period')).includes('14 Tage'), 'Eigener Zeitraum: ' + await p3.textContent('.st-period'));
  await p3.selectOption('#stats select.nutr-select', 'protein');
  await p3.waitForTimeout(200);
  ok((await p3.textContent('#stats')).includes('g/Tag'), 'Nährwert pro Woche wählbar');
  await p3.screenshot({ path: `${S}/s4-stats-custom.png`, fullPage: true });
  await ctx3.close();

  // 11) Bearbeiten, Tastatur, Testwerkzeuge
  const ctx4 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const p4 = await ctx4.newPage();
  p4.on('pageerror', (e) => errors.push(e.message));
  await ctx4.route(/openfoodfacts/, (route) => route.fulfill({ json: { status: 1, product: {
    product_name: 'Steinofen-Pizza Salami', brands: 'Testmarke', product_quantity: '350', product_quantity_unit: 'g',
    nutriments: { 'energy-kcal_100g': 250, fat_100g: 10, proteins_100g: 10, carbohydrates_100g: 28, salt_100g: 1.3 } } } }));
  await p4.goto('http://localhost:8765/');
  await p4.fill('#manual-code', '4006381333931');
  await p4.click('#manual-form button');
  await p4.waitForSelector('#product-dialog[open]');
  await p4.click('#pf-save');
  await p4.waitForTimeout(300);
  const n4 = () => p4.evaluate(async () => (await window.__korb.db.allEntries()).length);
  // Produkt antippen: keine Tastatur (kein Eingabefeld im Fokus)
  await p4.click('[data-view=products]');
  await p4.waitForSelector('#products li:has-text("Steinofen-Pizza")');
  await p4.screenshot({ path: `${S}/s5-products.png` });
  ok((await p4.textContent('#products')).includes('Mit Barcode') && (await p4.textContent('#products')).includes('1× gebucht'), 'Produkte gruppiert, „1× gebucht“');
  ok((await p4.textContent('#products')).includes('zum Prüfen'), 'Produkte: Hinweis „zum Prüfen“ (Pizza ohne Verknüpfung)');
  await p4.click('#products li:has-text("Steinofen-Pizza")');
  await p4.waitForSelector('#product-dialog[open]');
  ok(await p4.evaluate(() => !['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName)), 'Produkt öffnen: kein Eingabefeld im Fokus (keine Tastatur)');
  await p4.click('#pf-cancel');
  // Kantine für gestern buchen
  await p4.click('[data-view=add]');
  await p4.click('[data-seg=meal]');
  await p4.click('#meal-list li:has-text("Kantine Mittag")');
  await p4.waitForSelector('#meal-dialog[open]');
  ok(await p4.evaluate(() => document.activeElement.tagName !== 'INPUT'), 'Kantine öffnen: keine Tastatur');
  const yesterday = await p4.evaluate(() => { const d = new Date(); d.setDate(d.getDate() - 1); d.setHours(12, 30, 0, 0);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T12:30`; });
  await p4.fill('#meal-form [name=when]', yesterday);
  await p4.click('#ml-ok');
  await p4.waitForTimeout(300);
  // Verlauf zeigt zuerst die Buchungen
  await p4.click('[data-view=history]');
  await p4.waitForTimeout(300);
  ok(await p4.isVisible('#history') && (await p4.locator('#history .day-head').count()) === 2, 'Verlauf → Buchungen sofort sichtbar, 2 Tage (heute + gestern)');
  // Suche, „Nach Produkt“, Nochmal buchen, Filter
  {
    const before = await n4();
    await p4.fill('#history-search', 'steinofen');
    await p4.waitForTimeout(400);
    ok((await p4.locator('#history li').count()) === 1 && (await p4.textContent('#history-filter-text')).includes('1 Buchung'),
      'Verlauf-Suche „steinofen“: 1 Buchung, ' + await p4.textContent('#history-filter-text'));
    await p4.click('#history-filter-clear');
    await p4.click('[data-hmode=products]');
    await p4.waitForTimeout(300);
    const pzRow = p4.locator('#history li:has-text("Steinofen-Pizza")');
    ok((await pzRow.textContent()).includes('1× gekauft') && (await p4.locator('#history li:has-text("Kantine Mittag")').count()) === 1,
      'Nach Produkt: Pizza „1× gekauft“, Kantine dabei');
    await pzRow.click();
    await p4.waitForTimeout(300);
    ok(!(await p4.isHidden('#history-filter')) && await p4.isVisible('#history-filter-edit') && (await p4.locator('#history li').count()) === 1,
      'Produkt antippen → nur seine Buchungen, „Produkt bearbeiten“ sichtbar');
    await p4.click('#history li:has-text("Steinofen-Pizza")');
    await p4.waitForSelector('#entry-dialog[open]');
    await p4.click('#ed-again');
    await p4.waitForTimeout(400);
    const pizzas = await p4.evaluate(async () => (await window.__korb.db.allEntries()).filter((e) => e.snap.name.includes('Pizza')));
    ok((await n4()) === before + 1 && pizzas.length === 2 && pizzas[0].uid !== pizzas[1].uid && pizzas[0].ts !== pizzas[1].ts &&
      (await p4.locator('#history li').count()) === 2, 'Nochmal buchen: zweite Pizza mit eigener Kennung');
    await p4.click('#toast-action');
    await p4.waitForTimeout(400);
    ok((await n4()) === before, 'Nochmal buchen → Rückgängig');
    await p4.click('#history-filter-edit');
    await p4.waitForSelector('#product-dialog[open]');
    ok((await p4.textContent('#pf-history')).includes('1 Buchung anzeigen'), 'Produkt bearbeiten aus dem Verlauf, Knopf „1 Buchung anzeigen“');
    await p4.click('#pf-history');
    await p4.waitForTimeout(300);
    ok(!(await p4.isVisible('#product-dialog')) && (await p4.textContent('#history-filter-text')).includes('Steinofen-Pizza'),
      '„Buchungen anzeigen“ springt in den gefilterten Verlauf');
    await p4.click('#history-filter-clear');
    await p4.waitForTimeout(300);
  }
  // Pizza bearbeiten: halbe Menge, auf gestern verschieben
  await p4.click('#history li:has-text("Steinofen-Pizza")');
  await p4.waitForSelector('#entry-dialog[open]');
  ok(await p4.evaluate(() => document.activeElement.tagName !== 'INPUT'), 'Buchung öffnen: keine Tastatur');
  await p4.fill('#entry-form [name=grams]', '175');
  ok((await p4.textContent('#ed-preview')).startsWith('438 kcal (vorher 875 kcal)'), 'Vorschau: ' + await p4.textContent('#ed-preview'));
  await p4.fill('#entry-form [name=when]', yesterday.replace('12:30', '19:00'));
  await p4.screenshot({ path: `${S}/s5-edit.png` });
  await p4.click('#ed-ok');
  await p4.waitForTimeout(300);
  ok((await p4.locator('#history .day-head').count()) === 1, 'Pizza auf gestern verschoben → nur noch 1 Tag');
  const pz = await p4.evaluate(async () => (await window.__korb.db.allEntries()).find((e) => e.snap.name.includes('Pizza')));
  ok(pz.grams === 175 && Math.abs(pz.kcal - 437.5) < 0.1 && Math.abs(pz.n.protein - 17.5) < 0.01, `gespeichert: ${pz.grams} g, ${pz.kcal} kcal, ${pz.n.protein} g Eiweiß`);
  // Kantine im Verlauf öffnen und löschen
  await p4.click('#history li:has-text("Kantine Mittag")');
  await p4.waitForSelector('#meal-dialog[open]');
  ok((await p4.inputValue('#meal-form [name=when]')) === yesterday, 'Kantine: Datum/Uhrzeit vorbelegt');
  await p4.click('#ml-delete');
  await askOk(p4);
  await p4.waitForTimeout(300);
  ok((await n4()) === 1, 'Kantine gelöscht');
  // Testwerkzeuge
  await p4.click('#data-btn');
  await p4.click('#dd-dev summary');
  await p4.click('#dd-demo-add');
  await p4.waitForTimeout(400);
  const withDemo = await n4();
  ok(withDemo > 40, `Beispieldaten: ${withDemo - 1} Buchungen`);
  await p4.screenshot({ path: `${S}/s5-dev.png` });
  // Zusammenfassung für Claude mit Beispieldaten
  await p4.selectOption('#dd-sex', 'm');
  await p4.selectOption('#dd-range', '28');
  const [sumDl] = await Promise.all([p4.waitForEvent('download'), p4.click('#dd-sum-save')]);
  await sumDl.saveAs(`${S}/zusammenfassung.md`);
  const sumTxt = fs.readFileSync(`${S}/zusammenfassung.md`, 'utf8');
  ok(/^korb-zusammenfassung-.*\.md$/.test(sumDl.suggestedFilename()) && sumTxt.includes('Ich möchte abnehmen') &&
    sumTxt.includes('Top-Produkte') && sumTxt.includes('| Ballaststoffe |'), `Zusammenfassung ${sumDl.suggestedFilename()}: ${sumTxt.length} Zeichen`);
  await p4.click('#dd-sum-copy');
  await p4.waitForFunction(() => /^Kop/.test(document.querySelector('#toast-text').textContent), null, { timeout: 5000 }).catch(() => {});
  ok((await p4.textContent('#toast-text')).startsWith('Kop'), 'Kopieren: ' + await p4.textContent('#toast-text'));
  await p4.click('#dd-close');
  await p4.click('[data-view=history]');
  await p4.click('[data-hseg=stats]');
  await p4.waitForSelector('#stats .tile');
  const rTxt = await p4.textContent('#stats');
  ok(rTxt.includes('Im Vergleich zu Empfehlungen') && rTxt.includes('Ballaststoffe') && rTxt.includes('höchstens 6 g'), 'Auswertung: Vergleich mit Richtwerten (Männer)');
  await p4.locator('#stats .st-card:has(h3:has-text("Empfehlungen"))').screenshot({ path: `${S}/s6-recommend.png` });
  await p4.click('.st-all');
  await p4.waitForSelector('#nutr-dialog[open]');
  ok((await p4.textContent('#nutr-body')).includes('≥ 30'), 'Nährwert-Übersicht mit Richtwert-Spalte');
  await p4.click('#nutr-close');
  await p4.click('#data-btn');
  await p4.evaluate(() => { document.querySelector('#dd-dev').open = true; });
  await p4.click('#dd-demo-del');
  await p4.waitForTimeout(300);
  ok((await n4()) === 1, 'Beispieldaten entfernt, eigene Buchung bleibt');
  await p4.click('#dd-clear-entries');
  await askOk(p4);
  await p4.waitForTimeout(300);
  ok((await n4()) === 0 && (await p4.evaluate(async () => (await window.__korb.db.allProducts()).length)) >= 4, 'Alle Buchungen gelöscht, Produkte bleiben');
  await p4.click('#dd-clear-all');
  await Promise.all([p4.waitForEvent('load'), askOk(p4)]);
  await p4.waitForTimeout(500);
  const prods = await p4.evaluate(async () => (await window.__korb.db.allProducts()).map((p) => p.name));
  ok(prods.length === 3 && !prods.some((x) => x.includes('Pizza')), 'Alles zurückgesetzt, Standard-Favoriten neu angelegt');
  await ctx4.close();

  // 12) Ohne Netz: „Später nachsehen“, Wegwerfen mit Warnung, Ø oben, Backup zurücknehmen
  const ctx5 = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
  const p5 = await ctx5.newPage();
  p5.on('pageerror', (e) => errors.push(e.message));
  p5.on('console', (m) => { if (m.type() === 'error' && !/404|ERR_FAILED|ERR_INTERNET/.test(m.text())) errors.push(m.text()); });
  await ctx5.route(/openfoodfacts/, (route) => route.abort('internetdisconnected'));
  await p5.goto('http://localhost:8765/');
  const n5 = () => p5.evaluate(async () => (await window.__korb.db.allEntries()).length);
  ok(await p5.isHidden('#today-sum'), 'ohne Buchungen kein Ø oben');
  await p5.fill('#manual-code', '4006381333931');
  await p5.click('#manual-form button');
  await p5.waitForSelector('#product-dialog[open]');
  ok((await p5.textContent('#pf-note')).includes('Keine Verbindung') && await p5.isVisible('#pf-later'), 'offline: Knopf „Später nachsehen“');
  await p5.click('#pf-later');
  await p5.waitForSelector('#pending-box:not([hidden])');
  ok((await p5.textContent('#pending-text')).includes('1 Barcode') && (await n5()) === 0, 'vorgemerkt, noch nicht gebucht');
  // Scan-Zeitpunkt auf gestern setzen, dann wieder online
  const pendTs = await p5.evaluate(async () => {
    const { db } = window.__korb;
    const list = await db.getMeta('pending');
    list[0].ts = new Date(Date.now() - 864e5).toISOString();
    await db.setMeta('pending', list);
    return list[0].ts;
  });
  await ctx5.unroute(/openfoodfacts/);
  await ctx5.route(/openfoodfacts/, (route) => route.fulfill({ json: { status: 1, product: {
    product_name: 'Steinofen-Pizza Salami', brands: 'Testmarke', product_quantity: '350', product_quantity_unit: 'g',
    nutriments: { 'energy-kcal_100g': 250, fat_100g: 10, proteins_100g: 10, carbohydrates_100g: 28, salt_100g: 1.3 } } } }));
  await p5.click('#pending-btn');
  await p5.waitForSelector('#product-dialog[open]');
  ok((await p5.textContent('#pf-note')).includes('wird für diesen Tag gebucht'), 'Nachsehen: ' + (await p5.textContent('#pf-note')).slice(0, 60));
  await p5.click('#pf-save');
  await p5.waitForSelector('#pending-box[hidden]', { state: 'attached' });
  const booked = await p5.evaluate(async () => (await window.__korb.db.allEntries())[0]);
  ok(booked && booked.ts === pendTs && booked.kcal === 875, `mit Scan-Zeitpunkt gebucht: ${booked && booked.snap.name}, ${booked && booked.kcal} kcal`);
  const avgTxt = await p5.textContent('#today-sum');
  ok(/^Ø [\d.]+ kcal\/Tag\*$/.test(avgTxt), 'oben Ø statt „heute“: ' + avgTxt);
  // Wegwerfen: mehr als gekauft → Rückfrage
  await p5.click('[data-view=add]');
  await p5.click('[data-seg=waste]');
  await p5.click('#waste-list li:has-text("Steinofen-Pizza")');
  await p5.waitForSelector('#amount-dialog[open]');
  await p5.fill('#amount-form [name=value]', '3500');
  ok((await p5.textContent('#am-preview')).includes('mehr als gekauft (350 g)'), 'Vorschau warnt: ' + await p5.textContent('#am-preview'));
  await p5.click('#am-ok');
  await p5.waitForSelector('#ask-dialog[open]');
  ok((await p5.textContent('#ask-text')).includes('Vertippt'), 'Rückfrage: ' + await p5.textContent('#ask-text'));
  await p5.click('#ask-cancel');
  ok(await p5.isVisible('#amount-dialog') && (await n5()) === 1, '„Ändern“: Mengen-Dialog bleibt offen, nichts gebucht');
  await p5.fill('#amount-form [name=value]', '100');
  await p5.click('#am-ok');
  await p5.waitForTimeout(300);
  ok((await n5()) === 2 && await p5.isHidden('#ask-dialog'), '100 g weggeworfen ohne Rückfrage');
  // Ø oben antippen → Auswertung
  await p5.click('#today-sum');
  await p5.waitForSelector('#stats .tile');
  ok(await p5.isVisible('#hseg-stats'), 'Ø antippen öffnet die Auswertung');
  // Vorrat: im Produkt merken, an einer Buchung nachträglich setzen
  await p5.click('[data-view=products]');
  await p5.click('#products li:has-text("Steinofen-Pizza")');
  await p5.waitForSelector('#product-dialog[open]');
  await p5.fill('#product-form [name=spreadDays]', '14');
  await p5.click('#pf-save');
  await p5.waitForSelector('#ask-dialog[open]');
  ok((await p5.textContent('#ask-text')).includes('Die bisherige Buchung von „Steinofen-Pizza'), 'Vorrat geändert: Rückfrage, ob die bisherige Buchung neu berechnet wird');
  await p5.click('#ask-cancel');
  await p5.waitForTimeout(200);
  const sdProd = await p5.evaluate(async () => (await window.__korb.db.getProduct('4006381333931')).spreadDays);
  ok(sdProd === 14, 'Produkt: Vorrat reicht 14 Tage');
  const avgBefore = await p5.textContent('#today-sum');
  await p5.click('[data-view=history]');
  await p5.click('[data-hseg=days]');
  await p5.click('#history li:has-text("Steinofen-Pizza"):not(:has-text("weggeworfen"))');
  await p5.waitForSelector('#entry-dialog[open]');
  await p5.fill('#entry-form [name=spreadDays]', '2');
  await p5.click('#ed-ok');
  await p5.waitForTimeout(300);
  ok((await p5.textContent('#history')).includes('Vorrat für 2 Tage'), 'Buchung zeigt „Vorrat für 2 Tage“');
  ok((await p5.textContent('#today-sum')) === avgBefore, `Ø oben bleibt (beide Tage im Zeitraum): ${avgBefore}`);
  // Backup: „Hat nicht geklappt“ nimmt es zurück
  await p5.click('#data-btn');
  await Promise.all([p5.waitForEvent('download'), p5.click('#dd-backup')]);
  await p5.waitForFunction(() => document.querySelector('#dd-status').textContent.includes('heute'));
  ok((await p5.textContent('#toast-action')) === 'Hat nicht geklappt', 'Toast bietet „Hat nicht geklappt“');
  await p5.click('#toast-action');
  await p5.waitForFunction(() => document.querySelector('#dd-status').textContent.includes('Noch kein Backup'));
  ok(true, 'Backup zurückgenommen: Status wieder „Noch kein Backup“');
  await p5.click('#dd-close');
  // Löschen über ✕ in der Liste: mit „Rückgängig“
  const cnt5 = () => p5.evaluate(async () => (await window.__korb.db.allEntries()).length);
  const before5 = await cnt5();
  await p5.click('[data-view=history]');
  await p5.click('[data-hseg=days]');
  await p5.click('#history li button[aria-label="Buchung löschen"]');
  await askOk(p5);
  await p5.waitForTimeout(200);
  const afterDel = await cnt5();
  ok((await p5.textContent('#toast-action')) === 'Rückgängig', '✕ löscht mit „Rückgängig“');
  await p5.click('#toast-action');
  await p5.waitForTimeout(200);
  ok(afterDel === before5 - 1 && (await cnt5()) === before5, 'Rückgängig stellt die Buchung wieder her');
  // Auswärts ohne kcal: Meldung statt stillem Abbruch
  await p5.click('[data-view=add]');
  await p5.click('[data-seg=meal]');
  await p5.click('#meal-list li:has-text("Kantine Mittag")');
  await p5.waitForSelector('#meal-dialog[open]');
  await p5.fill('#meal-form [name=kcal]', '');
  await p5.click('#ml-ok');
  await p5.waitForTimeout(200);
  const vmsg = await p5.$eval('#meal-form [name=kcal]', (x) => x.validationMessage);
  ok(vmsg.includes('kcal') && await p5.isVisible('#meal-dialog') && (await cnt5()) === before5, 'Auswärts ohne kcal: Meldung, nichts gebucht');
  await p5.click('#ml-cancel');
  // Barcode von der Frischetheke (beginnt mit 2) → ohne Barcode eintragen
  await p5.click('[data-view=scan]');
  await p5.fill('#manual-code', '2000000000008');
  await p5.click('#manual-form button');
  await p5.waitForSelector('#ask-dialog[open]');
  const storeMsg = await p5.textContent('#ask-text');
  await p5.click('#ask-cancel');
  await p5.waitForTimeout(200);
  ok(storeMsg.includes('Frischetheke') && await p5.isVisible('#seg-loose') && await p5.isVisible('#view-add'),
    'Frischetheken-Barcode: Hinweis, „Ohne Barcode“ wechselt zum Tab');
  // Als Thekenprodukt speichern: beim nächsten Scan (anderes Gewicht im Code) nur noch Gewicht fragen
  await p5.click('[data-view=scan]');
  await p5.fill('#manual-code', '2858364005760');
  await p5.click('#manual-form button');
  await askOk(p5);
  await p5.waitForSelector('#product-dialog[open]');
  ok(await p5.isChecked('#product-form [name=variableWeight]'), 'Thekenprodukt: „Gewicht jedes Mal anders“ angehakt');
  await p5.fill('#product-form [name=name]', 'Schweinenackensteak Kräuter');
  await p5.fill('#product-form [name=grams]', '576');
  await p5.fill('#product-form [name=n_kcal]', '180');
  await p5.click('#pf-save');
  await p5.waitForTimeout(400);
  await p5.fill('#manual-code', '2858364007122');
  await p5.click('#manual-form button');
  await p5.waitForSelector('#amount-dialog[open]');
  ok((await p5.inputValue('#amount-form [name=value]')) === '576' && (await p5.textContent('#am-info')).includes('576 g'),
    'Theke, zweite Packung (anderer Code): fragt Gewicht, vorbelegt mit dem letzten Mal');
  await p5.fill('#amount-form [name=value]', '712');
  await p5.click('#am-ok');
  await p5.waitForTimeout(400);
  const steaks = await p5.evaluate(async () => (await window.__korb.db.allEntries()).filter((e) => e.productId === '2858364005760')
    .map((e) => [e.grams, e.kcal]).sort((a, b) => a[0] - b[0]));
  ok(JSON.stringify(steaks) === '[[576,1036.8],[712,1281.6]]', 'Theke: zwei Buchungen mit eigenem Gewicht ' + JSON.stringify(steaks));
  // Erklärung hinter „?“
  await p5.click('[data-view=history]');
  await p5.click('[data-hseg=stats]');
  await p5.waitForTimeout(400);
  await p5.click('#stats [data-help=avg]');
  await p5.waitForSelector('#help-dialog[open]');
  ok((await p5.textContent('#help-title')) === 'Ø pro Tag' && (await p5.textContent('#help-text')).includes('geteilt durch'),
    'Erklär-Knopf „?“ öffnet die Erklärung');
  await p5.click('#help-ok');
  ok(!(await p5.isVisible('#help-dialog')), 'Erklärung schließt');
  await ctx5.close();

  // Eier: Packung nennt Stück statt Gramm und keine Nährwerte
  const ctxE = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const pE = await ctxE.newPage();
  pE.on('pageerror', (e) => errors.push(e.message));
  await ctxE.route(/openfoodfacts/, (route) => (route.request().url().includes('4000000000112')
    ? route.fulfill({ json: { status: 1, product: {
      product_name: 'Frische Eier aus Freilandhaltung', quantity: '10 Stück', product_quantity: '10', product_quantity_unit: '',
      categories_tags: ['en:farming-products', 'en:eggs', 'en:chicken-eggs'], nutriments: {} } } })
    : route.fulfill({ status: 404, json: { status: 0 } })));
  await pE.goto('http://localhost:8765/');
  await pE.fill('#manual-code', '4000000000112');
  await pE.click('#manual-form button');
  await pE.waitForSelector('#product-dialog[open]');
  await pE.waitForFunction(() => document.querySelector('#pf-ref-name').textContent === 'Hühnerei roh');
  const eg = () => pE.evaluate(() => {
    const f = document.querySelector('#product-form');
    return { box: !document.querySelector('#pf-eggs').hidden, count: f.eggCount.value, grams: f.grams.value, pct: f.ediblePct.value };
  });
  const e1v = await eg();
  ok(e1v.box && e1v.count === '10' && e1v.grams === '580' && e1v.pct === '88',
    `Eier aus Open Food Facts: 10 Stück × M = 580 g, 88 % essbar, Hühnerei roh (${JSON.stringify(e1v)})`);
  await pE.selectOption('#product-form [name=eggSize]', 'L');
  ok((await eg()).grams === '680', 'Größe L: 680 g');
  await pE.click('#pf-save');
  await pE.waitForTimeout(400);
  const eggEntry = await pE.evaluate(async () => (await window.__korb.db.allEntries())[0]);
  const eggProd = await pE.evaluate(async () => window.__korb.db.getProduct('4000000000112'));
  ok(eggEntry && Math.round(eggEntry.kcal) === Math.round(680 * 0.88 * 135 / 100) && eggProd.eggCount === 10 && eggProd.eggSize === 'L',
    `Eier gebucht: ${eggEntry && eggEntry.kcal} kcal, Produkt merkt 10 × L`);
  // Unbekannte Eier: Name eintippen genügt
  await pE.fill('#manual-code', '4000000000228');
  await pE.click('#manual-form button');
  await pE.waitForSelector('#product-dialog[open]');
  await pE.waitForTimeout(300);
  ok(await pE.isHidden('#pf-eggs'), 'unbekanntes Produkt: keine Eier-Hilfe, solange kein Name');
  await pE.fill('#product-form [name=name]', 'Eier Bodenhaltung');
  await pE.waitForFunction(() => !document.querySelector('#pf-eggs').hidden && document.querySelector('#pf-ref-name').textContent === 'Hühnerei roh');
  const e2v = await eg();
  ok(e2v.grams === '580' && e2v.pct === '88', `Unbekannte Eier: Name „Eier …“ füllt 580 g, 88 %, Hühnerei roh (${JSON.stringify(e2v)})`);
  await pE.click('#pf-cancel');
  // Produkt korrigieren (L → M): bisherige Buchung neu berechnen
  await pE.click('[data-view=products]');
  await pE.click('#products li:has-text("Frische Eier")');
  await pE.waitForSelector('#product-dialog[open]');
  await pE.selectOption('#product-form [name=eggSize]', 'M');
  await pE.click('#pf-save');
  const recalcMsg = await askOk(pE);
  await pE.waitForTimeout(300);
  const eggAfter = await pE.evaluate(async () => (await window.__korb.db.allEntries()).filter((x) => x.productId === '4000000000112'));
  ok(recalcMsg.includes('neu berechnen') && eggAfter.length === 1 && Math.round(eggAfter[0].kcal) === 689 && eggAfter[0].uid === eggEntry.uid,
    `Produkt korrigiert: bisherige Buchung neu berechnet (${eggAfter.map((x) => x.kcal)} kcal), keine zweite Buchung`);
  // Unmögliche Werte: Hinweis und Rückfrage beim Speichern
  await pE.click('#products li:has-text("Frische Eier")');
  await pE.waitForSelector('#product-dialog[open]');
  ok(await pE.isHidden('#pf-plaus'), 'plausible Werte: kein Hinweis');
  await pE.click('summary:has-text("Nährwerte pro 100 g")');
  await pE.fill('#product-form [name=n_fat]', '10');
  await pE.fill('#product-form [name=n_carbs]', '134.5');
  await pE.fill('#product-form [name=n_protein]', '25');
  await pE.waitForSelector('#pf-plaus:not([hidden])');
  ok((await pE.textContent('#pf-plaus')).includes('höchstens 100 g'), 'unmögliche Werte: Hinweis im Formular');
  await pE.click('#pf-save');
  await pE.waitForSelector('#ask-dialog[open]');
  ok((await pE.textContent('#ask-text')).includes('Trotzdem speichern'), 'Speichern mit unmöglichen Werten: Rückfrage');
  await pE.click('#ask-cancel');
  ok(await pE.isVisible('#product-dialog'), '„Korrigieren“: Formular bleibt offen');
  await pE.click('#pf-cancel');
  // Unter „Produkte“ etwas ohne Barcode suchen → Knopf führt zu „Ohne Barcode“
  await pE.click('[data-view=products]');
  await pE.fill('#product-search', 'Salatgurke');
  await pE.click('#products li:has-text("ohne Barcode eintragen")');
  await pE.waitForSelector('#loose-list li:has-text("Gurke roh")');
  ok(await pE.isVisible('#seg-loose') && (await pE.inputValue('#loose-search')) === 'Salatgurke',
    'Produkte: „Salatgurke“ → Knopf → Ohne Barcode findet „Gurke roh“');
  await ctxE.close();

  // Sicherheitsnetz für echte Daten: Handy mit altem Datenbank-Stand (Version 2, vor der festen
  // Buchungs-Kennung) bekommt das Update. Nichts darf verloren gehen.
  const ctxM = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const pM = await ctxM.newPage();
  pM.on('pageerror', (e) => errors.push(e.message));
  await pM.goto('http://localhost:8765/manifest.webmanifest');
  await pM.evaluate(() => new Promise((res, rej) => {
    const r = indexedDB.open('korb', 2);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('products', { keyPath: 'id' }).createIndex('kind', 'kind');
      const es = d.createObjectStore('entries', { keyPath: 'id', autoIncrement: true });
      es.createIndex('date', 'date');
      es.createIndex('productId', 'productId');
      d.createObjectStore('meta', { keyPath: 'key' });
      d.createObjectStore('weights', { keyPath: 'date' });
      r.transaction.objectStore('products').put({ id: '4000000000001', kind: 'barcode', name: 'Altes Müsli', grams: 750, edible: 1, per100: { kcal: 380 } });
      r.transaction.objectStore('meta').put({ key: 'mealsSeeded', value: true });
      r.transaction.objectStore('weights').put({ date: '2026-12-01', kg: 92.4, ts: '2026-12-01T07:00:00.000Z' });
      for (const [i, ts] of ['2026-12-01T10:00:00.000Z', '2026-12-02T10:00:00.000Z'].entries()) {
        es.add({ type: 'purchase', productId: '4000000000001', ts, date: ts.slice(0, 10), grams: 750,
          snap: { name: 'Altes Müsli', edible: 1, per100: { kcal: 380 } }, n: { kcal: 2850 }, kcal: 2850 + i });
      }
    };
    r.onsuccess = () => { r.result.close(); res(); };
    r.onerror = () => rej(r.error);
  }));
  await pM.goto('http://localhost:8765/');
  await pM.waitForSelector('#recent li:has-text("Altes Müsli")');
  const mig = await pM.evaluate(async () => ({
    entries: await window.__korb.db.allEntries(),
    products: await window.__korb.db.allProducts(),
    weights: await window.__korb.db.allWeights(),
  }));
  ok(mig.entries.length === 2 && mig.entries.every((x) => x.uid) && new Set(mig.entries.map((x) => x.uid)).size === 2 &&
    mig.products.some((x) => x.name === 'Altes Müsli') && mig.weights.length === 1,
  'Update von alter Datenbank: Buchungen, Produkte und Gewicht bleiben, Buchungen bekommen eine Kennung');
  await ctxM.close();

  // 13) Update des Service Workers: wartet, bis „Aktualisieren“ angetippt wird
  const ctx6 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const p6 = await ctx6.newPage();
  p6.on('pageerror', (e) => errors.push(e.message));
  await p6.goto('http://localhost:8765/?sw=1');
  await p6.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20000 });
  ok(true, 'Service Worker aktiv (offline-fähig)');
  swExtra = '\n// neue Version';
  await p6.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
  await p6.waitForFunction(() => document.querySelector('#toast-text').textContent.includes('Neue Version'), null, { timeout: 20000 });
  const waiting = await p6.evaluate(async () => !!(await navigator.serviceWorker.getRegistration()).waiting);
  ok(waiting, 'neue Version geladen, wartet (Seite läuft ungestört weiter)');
  await Promise.all([p6.waitForEvent('load'), p6.click('#toast-action')]);
  await p6.waitForFunction(async () => { const r = await navigator.serviceWorker.getRegistration(); return r && r.active && !r.waiting; });
  ok(true, '„Aktualisieren“: neue Version aktiv, Seite neu geladen');
  swExtra = '';
  await ctx6.close();

  // 14) In der Android-App (window.KorbAndroid): Speichern/Teilen über die App
  const ctxA = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctxA.addInitScript(() => {
    window.__calls = [];
    window.__saveAnswer = true;
    window.KorbAndroid = {
      saveFile(name, mime, b64) {
        window.__calls.push({ fn: 'save', name, mime, text: decodeURIComponent(escape(atob(b64))) });
        setTimeout(() => window.korbAndroidSaved(window.__saveAnswer), 50);
      },
      shareFile(name, mime, b64) { window.__calls.push({ fn: 'shareFile', name, mime, len: b64.length }); return true; },
      shareText(title, text) { window.__calls.push({ fn: 'shareText', title, len: text.length }); },
      copyText(text) { window.__calls.push({ fn: 'copy', len: text.length }); return true; },
      version() { return '1.0'; },
    };
  });
  const pA = await ctxA.newPage();
  pA.on('pageerror', (e) => errors.push(e.message));
  await pA.goto('http://localhost:8765/');
  await pA.click('#data-btn');
  await pA.click('#dd-dev summary');
  await pA.click('#dd-demo-add');
  await pA.waitForTimeout(400);
  ok(await pA.isVisible('#dd-backup-share') && await pA.isVisible('#dd-sum-share') &&
    (await pA.textContent('#dd-version')).includes('Android-App 1.0') && !(await pA.isVisible('#dd-apk')),
  'Android-App: Teilen-Knöpfe und Version sichtbar, kein Download-Hinweis');
  // Abbrechen beim Speicherort: kein Backup vermerkt
  await pA.evaluate(() => { window.__saveAnswer = false; });
  await pA.click('#dd-backup');
  await pA.waitForTimeout(300);
  ok((await pA.textContent('#dd-status')).includes('Noch kein Backup'), 'Android-App: Speichern abgebrochen → kein Backup vermerkt');
  await pA.evaluate(() => { window.__saveAnswer = true; });
  await pA.click('#dd-backup');
  await pA.waitForFunction(() => document.querySelector('#dd-status').textContent.includes('Letztes Backup'));
  let calls = await pA.evaluate(() => window.__calls);
  const saved = calls.filter((c) => c.fn === 'save').pop();
  ok(saved && saved.name.endsWith('.json') && JSON.parse(saved.text).entries.length > 40, 'Android-App: Backup als Datei übergeben (vollständig, mit Umlauten lesbar)');
  await pA.click('#dd-backup-share');
  await pA.click('#dd-sum-share');
  await pA.click('#dd-sum-copy');
  await pA.click('#dd-csv');
  await pA.waitForTimeout(400);
  calls = await pA.evaluate(() => window.__calls);
  ok(['shareFile', 'shareText', 'copy'].every((f) => calls.some((c) => c.fn === f)) &&
    calls.some((c) => c.fn === 'save' && c.name.endsWith('.csv')), 'Android-App: Teilen, Kopieren, CSV laufen über die App');
  await ctxA.close();
  // Im Android-Browser: Hinweis mit Download-Link zur App
  const ctxB = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile' });
  const pB = await ctxB.newPage();
  pB.on('pageerror', (e) => errors.push(e.message));
  await pB.goto('http://localhost:8765/');
  await pB.click('#data-btn');
  const apkRes = await pB.request.get('http://localhost:8765/' + await pB.getAttribute('#dd-apk a', 'href'));
  ok(await pB.isVisible('#dd-apk') && apkRes.ok() && (await apkRes.body()).subarray(0, 2).toString() === 'PK',
    'Android-Browser: Link „Android-App herunterladen“ führt zur APK');
  await ctxB.close();

  ok((await n()) === 6, 'Buchungen gesamt: ' + await n());
  ok(errors.length === 0, 'keine JS-Fehler ' + JSON.stringify(errors));
  await browser.close();
  server.close();
  if (errors.length) process.exitCode = 1;
})();
