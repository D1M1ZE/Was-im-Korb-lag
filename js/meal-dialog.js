// Dialog: Mahlzeit auswärts buchen oder bearbeiten, optional mit Gerichten.

import * as db from './db.js';
import * as refdb from './refdb.js';
import { kcalFor, makeMeal, mealProfiles, learnedKcal, LEARN_MIN } from './calc.js';
import { saveEntry, removeEntry } from './booking.js';
import { pickRef } from './ref-picker.js';
import { $, fmt, toast, refresh, toLocalInput, whenFrom, ask, complain } from './ui.js';

const mlDlg = $('#meal-dialog');
const mlForm = $('#meal-form');
let ml = null; // { product, entry, components: [{refId, name, grams, per100}], defaultKcal, kcalTouched }

// Geschätzte Portion in Gramm. Zuletzt verwendete Menge hat Vorrang.
const lastGrams = new Map();
function defaultGrams(ref) {
  if (lastGrams.has(ref.id)) return lastGrams.get(ref.id);
  const n = ref.name.toLowerCase();
  const head = n.split(/[\s,(]/)[0]; // Hauptwort, z. B. "currywurst" in "Currywurst mit Curryketchup"
  if (/sauce|soße|dressing|dip$|marinade|ketchup|mayonnaise|remoulade|senf/.test(head)) return 80;
  if (/salat$/.test(head) && !/kartoffelsalat|nudelsalat/.test(head)) return 120;
  if (/suppe|eintopf/.test(head)) return 350;
  if (ref.isDish && / mit /.test(n)) return 300;
  return 180;
}

// Öffnet den Dialog für eine neue Mahlzeit (entry = null) oder zum Bearbeiten.
export async function openMeal(product, entry = null) {
  const all = await db.allEntries();
  const profiles = mealProfiles(all);
  const lk = learnedKcal(profiles, product.id);
  const own = profiles.by.get(product.id);
  ml = {
    product, entry, components: [], kcalTouched: false,
    defaultKcal: lk != null ? lk : (product.portionKcal || 700),
  };
  if (entry && entry.components) {
    for (const c of entry.components) {
      const ref = await refdb.getRef(c.refId).catch(() => null);
      ml.components.push({ refId: c.refId, name: c.name, grams: c.grams, per100: ref ? ref.values : null, n: c.n });
    }
  }
  $('#ml-title').textContent = product.name;
  mlForm.elements.when.value = toLocalInput(entry ? entry.ts : new Date());
  $('#ml-delete').hidden = !entry;
  mlForm.elements.kcal.value = entry && !entry.components ? entry.kcal : ml.defaultKcal;
  ml.kcalTouched = !!(entry && !entry.components && !entry.auto);
  $('#ml-learn').textContent = lk != null
    ? `Durchschnitt deiner ${own.count} angegebenen Mahlzeiten hier. Ohne Angabe werden die Nährwerte daraus geschätzt.`
    : own
      ? `Noch ${LEARN_MIN - own.count} Mahlzeit(en) mit Angabe, dann lernt die App auch die kcal. Nährwerte werden schon aus ${own.count} Angabe(n) geschätzt.`
      : 'Wenn du öfter angibst, was es gab, schätzt die App daraus die Nährwerte für die Tage ohne Angabe.';
  $('#ml-ok').textContent = entry ? 'Speichern' : 'Buchen';
  renderMealRecent(all, product.id);
  renderMealComponents();
  mlDlg.showModal();
}

// Buchung aus dem Verlauf öffnen
export async function openMealForEntry(e) {
  const orig = (await db.allEntries()).find((x) => x.id === e.id) || e;
  const product = (await db.getProduct(orig.productId))
    || { id: orig.productId, kind: 'meal', name: orig.snap.name, portionKcal: orig.kcal, per100: {} };
  openMeal(product, orig);
}

function renderMealRecent(all, productId) {
  for (const e of all.filter((x) => x.components).sort((a, b) => a.ts.localeCompare(b.ts))) {
    for (const c of e.components) lastGrams.set(c.refId, c.grams);
  }
  const seen = new Set();
  const recent = [];
  const meals = all.filter((e) => e.type === 'meal' && e.components).sort((a, b) => b.ts.localeCompare(a.ts));
  // erst dieser Favorit, dann alle anderen
  for (const e of [...meals.filter((m) => m.productId === productId), ...meals]) {
    for (const c of e.components) {
      if (seen.has(c.refId)) continue;
      seen.add(c.refId);
      recent.push(c);
    }
  }
  const box = $('#ml-recent');
  box.replaceChildren();
  for (const c of recent.slice(0, 10)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = c.name.length > 40 ? c.name.slice(0, 38) + '…' : c.name;
    b.title = `${c.name} (${fmt(c.grams)} g)`;
    b.onclick = async () => {
      const ref = await refdb.getRef(c.refId).catch(() => null);
      if (!ref) { toast('Nährwertdatenbank nicht verfügbar'); return; }
      ml.components.push({ refId: ref.id, name: ref.name, grams: c.grams, per100: ref.values });
      renderMealComponents();
    };
    box.appendChild(b);
  }
  $('#ml-recent-box').hidden = !recent.length;
}

function compKcal(c) {
  if (c.per100) return kcalFor(Number(c.grams) || 0, 1, c.per100.kcal || 0);
  return c.n ? c.n.kcal || 0 : 0;
}

function renderMealComponents() {
  const ul = $('#ml-components');
  ul.replaceChildren();
  ml.components.forEach((c, i) => {
    const row = document.createElement('li');
    const main = document.createElement('div');
    main.className = 'main';
    main.innerHTML = '<div class="name"></div><div class="sub"></div>';
    main.children[0].textContent = c.name;
    main.children[1].textContent = `${fmt(compKcal(c))} kcal`;
    const input = document.createElement('input');
    input.type = 'number';
    input.inputMode = 'decimal';
    input.min = '0';
    input.value = c.grams;
    input.setAttribute('aria-label', 'Gramm');
    input.oninput = () => { c.grams = Number(input.value) || 0; main.children[1].textContent = `${fmt(compKcal(c))} kcal`; updateMealTotal(); };
    const unit = document.createElement('span');
    unit.className = 'unit';
    unit.textContent = 'g';
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'link';
    del.textContent = '✕';
    del.setAttribute('aria-label', 'Entfernen');
    del.onclick = () => { ml.components.splice(i, 1); renderMealComponents(); };
    row.append(main, input, unit, del);
    ul.appendChild(row);
  });
  $('#ml-kcal-box').hidden = ml.components.length > 0;
  updateMealTotal();
}

function updateMealTotal() {
  if (!ml.components.length) { $('#ml-total').textContent = ''; return; }
  const total = ml.components.reduce((s, c) => s + compKcal(c), 0);
  const grams = ml.components.reduce((s, c) => s + (Number(c.grams) || 0), 0);
  $('#ml-total').textContent = `Zusammen ≈ ${fmt(total)} kcal (${fmt(grams)} g). Portionsgrößen sind Schätzungen.`;
}

$('#ml-add').addEventListener('click', async () => {
  const ref = await pickRef('', 'dish');
  if (!ref) return;
  ml.components.push({ refId: ref.id, name: ref.name, grams: defaultGrams(ref), per100: ref.values });
  renderMealComponents();
});

mlForm.elements.kcal.addEventListener('input', () => { ml.kcalTouched = true; });

mlForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const comps = ml.components.filter((c) => Number(c.grams) > 0);
  if (comps.some((c) => !c.per100)) { toast('Nährwertdatenbank nicht verfügbar (offline?)'); return; }
  const kcal = Number(mlForm.elements.kcal.value);
  if (!comps.length && !(kcal > 0)) {
    if (ml.components.length) toast('Bitte bei den Gerichten Gramm eintragen.');
    else complain(mlForm.elements.kcal, 'Bitte geschätzte kcal eintragen.');
    return;
  }
  const when = whenFrom(mlForm.elements.when, ml.entry ? ml.entry.ts : new Date());
  if (!when) { mlForm.elements.when.reportValidity(); return; }
  const meal = makeMeal({ product: ml.product, kcal, components: comps, auto: !ml.kcalTouched, now: when });
  const { entry } = ml;
  mlDlg.close();
  ml = null;
  if (entry) {
    meal.id = entry.id;
    if (entry.demo) meal.demo = true;
    await db.putEntry(meal);
    toast('Gespeichert');
    refresh();
  } else {
    await saveEntry(meal);
  }
});

$('#ml-cancel').addEventListener('click', () => { mlDlg.close(); ml = null; });
$('#ml-delete').addEventListener('click', async () => {
  const e = ml && ml.entry;
  if (!e || !(await ask(`Buchung „${e.snap.name}" vom ${new Date(e.ts).toLocaleDateString('de-DE')} löschen?`, { ok: 'Löschen', danger: true }))) return;
  mlDlg.close();
  ml = null;
  await removeEntry(e.id);
});
mlDlg.addEventListener('cancel', () => { ml = null; });
