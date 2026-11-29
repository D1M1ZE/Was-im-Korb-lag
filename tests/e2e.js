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
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
}).listen(8765);
const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) process.exitCode = 1; };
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

  // 6) Nährwerte
  await page.click('[data-nutr="7"]');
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
    p2.once('dialog', (d) => { dialogMsg = d.message(); d.accept(); });
    const [chooser] = await Promise.all([p2.waitForEvent('filechooser'), p2.click('#dd-import')]);
    await chooser.setFiles(bkPath);
    await p2.waitForSelector('#toast:not([hidden])');
    const t = await p2.textContent('#toast-text');
    if (round === 1) ok(dialogMsg.includes('6 neue Buchungen') && (await n2()) === 6 && t.includes(`${bk.products.length} Produkte`), `eingespielt: ${t}`);
    else ok(t.includes('Nichts Neues') && (await n2()) === 6, `zweites Mal: ${t}`);
    await p2.evaluate(() => { document.querySelector('#toast').hidden = true; });
  }
  await p2.click('#dd-close');
  await p2.click('[data-view=history]');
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

  ok((await n()) === 6, 'Buchungen gesamt: ' + await n());
  ok(errors.length === 0, 'keine JS-Fehler ' + JSON.stringify(errors));
  await browser.close();
  server.close();
  if (errors.length) process.exitCode = 1;
})();
