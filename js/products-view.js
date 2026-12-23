// Tab „Produkte“: eigene Produktliste, gruppiert.

import * as db from './db.js';
import * as refdb from './refdb.js';
import { openProductForm } from './product-form.js';
import { productChecks } from './calc.js';
import { $, fmt, li, headLi, emptyLi, goLoose } from './ui.js';
import { showHelp } from './help.js';

// Unter „Produkte“ stehen nur eigene Produkte. Wer hier z. B. „Gurke“ sucht, will
// meist etwas ohne Barcode eintragen: dafür einen Knopf anbieten.
function looseOffer(text) {
  return li({
    name: `„${text}“ ohne Barcode eintragen`,
    sub: 'Obst, Gemüse, Bäcker, Theke: Suche in allen Lebensmitteln (BLS) unter „Eintragen“',
    right: '→',
    onClick: () => { $('#product-search').value = ''; goLoose(text); },
  });
}

export async function renderProducts() {
  const ul = $('#products');
  const raw = $('#product-search').value.trim();
  const q = raw.toLowerCase();
  const products = (await db.allProducts())
    .filter((p) => !q || `${p.name} ${p.brand || ''} ${p.barcode || ''}`.toLowerCase().includes(q))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
  // Wie oft und wann zuletzt gebucht
  const used = new Map();
  const entries = await db.allEntries();
  const checks = productChecks(products, entries);
  for (const e of entries) {
    if (e.type === 'waste') continue;
    const u = used.get(e.productId) || { count: 0, last: '' };
    u.count++;
    if (e.ts > u.last) u.last = e.ts;
    used.set(e.productId, u);
  }
  ul.replaceChildren();
  if (!products.length) {
    ul.appendChild(emptyLi(q ? 'Nicht in deinen Produkten.' : 'Noch keine Produkte. Gescannte Produkte landen hier.'));
    if (q) ul.appendChild(looseOffer(raw));
    return;
  }
  if (checks.size && !q) {
    ul.appendChild(li({
      name: `${checks.size} ${checks.size === 1 ? 'Produkt' : 'Produkte'} zum Prüfen`,
      sub: 'Markiert mit „prüfen“. Produkt antippen, Werte mit der Packung vergleichen oder den Vorschlag für die Nährwerte übernehmen, speichern, „Neu berechnen“. Hier antippen: was die Gründe bedeuten.',
      badge: 'prüfen', badgeClass: 'check', onClick: () => showHelp('checks'),
    }));
  }
  const groups = [
    ['Mit Barcode', (p) => !p.ignored && p.kind === 'barcode'],
    ['Ohne Barcode', (p) => !p.ignored && p.kind === 'loose'],
    ['Auswärts (Favoriten)', (p) => !p.ignored && p.kind === 'meal'],
    ['Ignoriert (zählen nicht)', (p) => p.ignored],
  ];
  for (const [title, test] of groups) {
    const list = products.filter(test);
    if (!list.length) continue;
    ul.appendChild(headLi(title));
    for (const p of list) {
      let sub;
      let badge = null;
      if (p.ignored) sub = 'wird ignoriert';
      else if (p.kind === 'meal') sub = `geschätzt ${fmt(p.portionKcal || 0)} kcal`;
      else {
        const ref = refdb.getRefSync(p.refId);
        const kcal = p.per100.kcal != null ? p.per100.kcal : (ref ? ref.values.kcal : null);
        sub = [
          p.kind === 'barcode' ? `${fmt(p.grams || 0)} g` : null,
          kcal != null ? `${fmt(kcal)} kcal/100 g` : null,
          p.edible < 1 ? `${fmt(p.edible * 100)} % essbar` : null,
        ].filter(Boolean).join(' · ');
        if (p.isAlcohol) badge = 'Alkohol';
      }
      const u = used.get(p.id);
      sub += u ? ` · ${u.count}× gebucht, zuletzt ${new Date(u.last).toLocaleDateString('de-DE')}` : ' · noch nicht gebucht';
      const check = checks.get(p.id);
      if (check) { sub = check.join(' · ') + ' — ' + sub; badge = 'prüfen'; }
      ul.appendChild(li({
        name: p.name + (p.brand ? ` · ${p.brand}` : ''),
        sub,
        badge,
        badgeClass: check ? 'check' : undefined,
        onClick: () => openProductForm(p, 'edit', null, () => renderProducts()),
      }));
    }
  }
  if (q) ul.appendChild(looseOffer(raw));
}

$('#product-search').addEventListener('input', renderProducts);
