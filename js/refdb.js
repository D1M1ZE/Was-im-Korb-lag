// Zugriff auf die Referenz-Lebensmittel.
//   ref:<slug> – deutsche Liste (js/foods.js), immer verfügbar
//   sr:<NDB>   – komplette USDA-Datenbank (data/sr28.json, englisch), wird bei
//                Bedarf nachgeladen und danach vom Service Worker gecacht

import { FOODS, VALUE_KEYS } from './foods.js';

const byId = new Map(FOODS.map((f) => [f.id, f]));
let full = null;
let fullPromise = null;

function toValues(keys, arr) {
  const o = {};
  keys.forEach((k, i) => { if (arr[i] != null) o[k] = arr[i]; });
  return o;
}

function fromLocal(f) {
  const values = toValues(VALUE_KEYS, f.v);
  if (f.alcohol) values.alcohol = Math.round(f.alcohol * 0.789 * 100) / 100;
  return {
    id: f.id, name: f.name, group: f.group, ndb: f.ndb, edible: f.edible,
    note: f.note || '', alcoholVol: f.alcohol || null, values,
  };
}

export function loadFull() {
  if (full) return Promise.resolve(full);
  if (!fullPromise) {
    fullPromise = fetch('data/sr28.json')
      .then((r) => { if (!r.ok) throw new Error('Datenbank nicht ladbar'); return r.json(); })
      .then((j) => {
        full = new Map(j.foods.map(([ndb, name, edible, v]) => [ndb, { ndb, name, edible, v }]));
        full.keys_ = j.keys;
        return full;
      })
      .catch((e) => { fullPromise = null; throw e; });
  }
  return fullPromise;
}

// Liefert { id, name, edible, values, ... } oder null.
export async function getRef(id) {
  if (!id) return null;
  if (id.startsWith('ref:')) {
    const f = byId.get(id);
    return f ? fromLocal(f) : null;
  }
  if (id.startsWith('sr:')) {
    const db = await loadFull();
    const f = db.get(id.slice(3));
    if (!f) return null;
    return {
      id, name: f.name + ' (USDA)', group: 'USDA', ndb: f.ndb, edible: f.edible,
      note: '', values: toValues(db.keys_, f.v),
    };
  }
  return null;
}

export function getRefSync(id) {
  const f = byId.get(id);
  return f ? fromLocal(f) : null;
}

function norm(s) {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

// Suche in der deutschen Liste. Leere Suche = alles.
export function search(q) {
  const words = norm(q).split(/\s+/).filter(Boolean);
  return FOODS
    .filter((f) => { const n = norm(f.name + ' ' + f.group); return words.every((w) => n.includes(w)); })
    .map(fromLocal);
}

// Suche in der kompletten USDA-Datenbank (englische Begriffe).
export async function searchFull(q, limit = 50) {
  const db = await loadFull();
  const words = norm(q).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const out = [];
  for (const f of db.values()) {
    const n = norm(f.name);
    if (words.every((w) => n.includes(w))) {
      out.push({ id: 'sr:' + f.ndb, name: f.name, group: 'USDA', edible: f.edible, kcal: f.v[0] });
      if (out.length >= limit) break;
    }
  }
  return out;
}

export { FOODS };

// Open-Food-Facts-Kategorien → Referenz-Lebensmittel (für den Vorschlag im
// Produktformular). OFF liefert die Kategorien von allgemein nach speziell;
// der speziellste Treffer gewinnt.
const OFF_CATEGORIES = {
  'en:milk-chocolates': 'ref:milchschokolade',
  'en:dark-chocolates': 'ref:zartbitterschokolade-70-85',
  'en:salamis': 'ref:salami',
  'en:cooked-hams': 'ref:kochschinken',
  'en:white-hams': 'ref:kochschinken',
  'en:frankfurter-sausages': 'ref:wiener-frankfurter-wuerstchen',
  'en:wiener-sausages': 'ref:wiener-frankfurter-wuerstchen',
  'en:bratwursts': 'ref:bratwurst',
  'en:liver-sausages': 'ref:leberwurst',
  'en:mortadella': 'ref:mortadella',
  'en:bacons': 'ref:speck-bacon',
  'en:chorizos': 'ref:chorizo',
  'en:whole-milks': 'ref:vollmilch-3-5',
  'en:semi-skimmed-milks': 'ref:milch-fettarm-1-5-2',
  'en:plain-yogurts': 'ref:joghurt-natur-3-5',
  'en:greek-style-yogurts': 'ref:griechischer-joghurt',
  'en:creams': 'ref:sahne-schlagsahne',
  'en:whipping-creams': 'ref:sahne-schlagsahne',
  'en:sour-creams': 'ref:saure-sahne-schmand',
  'en:butters': 'ref:butter',
  'en:goudas': 'ref:gouda',
  'en:edams': 'ref:edamer',
  'en:emmentaler': 'ref:emmentaler-bergkaese',
  'en:mozzarella': 'ref:mozzarella',
  'en:fetas': 'ref:feta',
  'en:parmigiano-reggiano': 'ref:parmesan',
  'en:camemberts': 'ref:camembert',
  'en:bries': 'ref:brie',
  'en:cream-cheeses': 'ref:frischkaese',
  'en:cottage-cheeses': 'ref:huettenkaese',
  'en:ricotta': 'ref:ricotta',
  'en:eggs': 'ref:eier',
  'en:chicken-eggs': 'ref:eier',
  'en:smoked-salmons': 'ref:raeucherlachs',
  'en:salmons': 'ref:lachs',
  'en:canned-tunas': 'ref:thunfisch-in-wasser-abgetropft',
  'en:tunas-in-oil': 'ref:thunfisch-in-oel-abgetropft',
  'en:fish-sticks': 'ref:fischstaebchen',
  'en:fish-fingers': 'ref:fischstaebchen',
  'en:shrimps': 'ref:garnelen',
  'en:chicken-breasts': 'ref:haehnchenbrustfilet',
  'en:minced-beef': 'ref:rinderhack-ca-20-fett',
  'en:minced-pork': 'ref:schweinehack',
  'en:rolled-oats': 'ref:haferflocken',
  'en:oat-flakes': 'ref:haferflocken',
  'en:pastas': 'ref:nudeln-roh',
  'en:dry-pastas': 'ref:nudeln-roh',
  'en:whole-wheat-pastas': 'ref:vollkornnudeln-roh',
  'en:rices': 'ref:reis-weiss-roh',
  'en:long-grain-rices': 'ref:reis-weiss-roh',
  'en:brown-rices': 'ref:reis-vollkorn-roh',
  'en:wheat-flours': 'ref:weizenmehl',
  'en:white-breads': 'ref:weissbrot-toast',
  'en:sandwich-breads': 'ref:weissbrot-toast',
  'en:rye-breads': 'ref:roggenbrot',
  'en:wholemeal-breads': 'ref:vollkornbrot',
  'en:multigrain-breads': 'ref:mehrkornbrot',
  'en:pumpernickel': 'ref:pumpernickel',
  'en:croissants': 'ref:croissant',
  'en:pretzels': 'ref:brezel',
  'en:walnuts': 'ref:walnuesse-ohne-schale',
  'en:almonds': 'ref:mandeln-ohne-schale',
  'en:hazelnuts': 'ref:haselnuesse-ohne-schale',
  'en:peanuts': 'ref:erdnuesse',
  'en:cashew-nuts': 'ref:cashewkerne',
  'en:sunflower-seeds': 'ref:sonnenblumenkerne',
  'en:pumpkin-seeds': 'ref:kuerbiskerne',
  'en:lentils': 'ref:linsen-roh',
  'en:chickpeas': 'ref:kichererbsen-dose-abgetropft',
  'en:kidney-beans': 'ref:kidneybohnen-dose-abgetropft',
  'en:tofu': 'ref:tofu',
  'en:extra-virgin-olive-oils': 'ref:olivenoel',
  'en:olive-oils': 'ref:olivenoel',
  'en:rapeseed-oils': 'ref:rapsoel',
  'en:margarines': 'ref:margarine',
  'en:mayonnaises': 'ref:mayonnaise',
  'en:ketchup': 'ref:ketchup',
  'en:honeys': 'ref:honig',
  'en:white-sugars': 'ref:zucker',
  'en:sauerkraut': 'ref:sauerkraut',
  'en:pickled-gherkins': 'ref:gewuerzgurken',
  'en:green-olives': 'ref:oliven-gruen',
  'en:black-olives': 'ref:oliven-schwarz',
  'en:frozen-peas': 'ref:erbsen-tk',
  'en:french-fries': 'ref:pommes-frites-frittiert',
  'en:margherita-pizzas': 'ref:pizza-margherita-tk-gebacken',
  'en:salami-pizzas': 'ref:pizza-salami-tk-gebacken',
  'en:beers': 'ref:bier',
  'en:lagers': 'ref:bier',
  'en:red-wines': 'ref:rotwein',
  'en:white-wines': 'ref:weisswein',
  'en:raisins': 'ref:rosinen',
  'en:dates': 'ref:datteln-getrocknet',
};

export function refForCategories(tags) {
  if (!tags || !tags.length) return null;
  for (let i = tags.length - 1; i >= 0; i--) {
    const id = OFF_CATEGORIES[tags[i]];
    if (id && byId.has(id)) return getRefSync(id);
  }
  return null;
}

// Prüft, ob alle IDs der Zuordnung existieren (für Tests).
export function checkCategoryMap() {
  return Object.values(OFF_CATEGORIES).filter((id) => !byId.has(id));
}
