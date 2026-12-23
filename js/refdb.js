// Zugriff auf die Referenz-Lebensmittel aus dem Bundeslebensmittelschlüssel.
//
// Quelle: Max Rubner-Institut (2025): Bundeslebensmittelschlüssel (BLS),
// Version 4.0. Karlsruhe. Lizenz CC BY 4.0.
//
// Die Datei data/bls.json (erzeugt mit tools/gen_bls.py) wird beim Start im
// Hintergrund geladen und vom Service Worker für die Offline-Nutzung gecacht.
// Referenz-IDs haben die Form "bls:<BLS-Code>", z. B. "bls:F503100" (Banane roh).

export const SOURCE = 'Max Rubner-Institut (2025): Bundeslebensmittelschlüssel (BLS), Version 4.0. Lizenz CC BY 4.0';

// Hauptgruppen nach dem ersten Buchstaben des BLS-Codes
export const GROUPS = {
  B: 'Brot & Kleingebäck', C: 'Getreide', D: 'Backwaren & Süßgebäck', E: 'Eier & Teigwaren',
  F: 'Obst', G: 'Gemüse', H: 'Hülsenfrüchte, Nüsse & Samen', K: 'Kartoffeln & Pilze',
  M: 'Milch & Käse', N: 'Getränke (alkoholfrei)', P: 'Alkoholische Getränke', Q: 'Fette & Öle',
  R: 'Gewürze & Zutaten', S: 'Süßwaren & Zucker', T: 'Fisch & Meeresfrüchte', U: 'Fleisch',
  V: 'Geflügel, Wild & Innereien', W: 'Wurst & Fleischwaren', X: 'Gerichte & Speisen', Y: 'Gerichte & Speisen',
};

const DISH_GROUPS = new Set(['X', 'Y']);

let db = null;          // Map code -> { code, name, v, edible, norm }
let keys = null;
let loading = null;

export function load() {
  if (db) return Promise.resolve(db);
  if (!loading) {
    loading = fetch('data/bls.json')
      .then((r) => { if (!r.ok) throw new Error('Nährwertdatenbank nicht ladbar'); return r.json(); })
      .then((j) => {
        keys = j.keys;
        db = new Map();
        for (const [code, name, v, edible] of j.foods) {
          db.set(code, { code, name, v, edible: edible || 1, norm: norm(name) });
        }
        return db;
      })
      .catch((e) => { loading = null; throw e; });
  }
  return loading;
}

export function isLoaded() {
  return !!db;
}

function norm(s) {
  return s.toLowerCase()
    .replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[̀-ͯ]/g, '');
}

function toRef(f) {
  const values = {};
  keys.forEach((k, i) => { if (f.v[i] != null) values[k] = f.v[i]; });
  return {
    id: 'bls:' + f.code,
    code: f.code,
    name: f.name,
    group: GROUPS[f.code[0]] || '',
    isDish: DISH_GROUPS.has(f.code[0]),
    edible: f.edible,
    values,
  };
}

// Liefert die Referenz oder null. Lädt die Datenbank bei Bedarf.
export async function getRef(id) {
  if (!id || !id.startsWith('bls:')) return null;
  await load();
  const f = db.get(id.slice(4));
  return f ? toRef(f) : null;
}

// Nur nutzbar, wenn die Datenbank schon geladen ist.
export function getRefSync(id) {
  if (!db || !id || !id.startsWith('bls:')) return null;
  const f = db.get(id.slice(4));
  return f ? toRef(f) : null;
}

// Umgangssprachliche Begriffe → Begriffe im BLS
const SYNONYMS = {
  ei: 'huhnerei', eier: 'huhnerei', karotte: 'karotte', karotten: 'karotte', mohre: 'mohre', mohren: 'mohre',
  brotchen: 'brotchen', semmel: 'weizenbrotchen', schrippe: 'weizenbrotchen', zwiebel: 'zwiebel',
  hack: 'hackfleisch', gehacktes: 'hackfleisch', hahnchenbrust: 'hahnchen brust', putenbrust: 'pute brust',
  schnitzel: 'schnitzel', kartoffeln: 'kartoffel', tomaten: 'tomate', apfel: 'apfel', apfelsine: 'orange',
  paprika: 'paprika', lauch: 'lauch', porree: 'porree', quark: 'quark', sahne: 'sahne', bier: 'bier',
  brokkoli: 'broccoli', mandarinen: 'mandarine', bananen: 'banane', zitronen: 'zitrone', gurke: 'gurke',
  // Namen aus dem Laden, die der BLS anders nennt
  salatgurke: 'gurke', salatgurken: 'gurke', schlangengurke: 'gurke', schlangengurken: 'gurke',
  minigurke: 'gurke', minigurken: 'gurke', snackgurke: 'gurke', snackgurken: 'gurke', gurken: 'gurke',
  rispentomate: 'tomate', rispentomaten: 'tomate', strauchtomate: 'tomate', strauchtomaten: 'tomate',
  cherrytomate: 'tomate', cherrytomaten: 'tomate', kirschtomate: 'tomate', kirschtomaten: 'tomate',
  cocktailtomate: 'tomate', cocktailtomaten: 'tomate', pflaumentomate: 'tomate', pflaumentomaten: 'tomate',
  datteltomate: 'tomate', datteltomaten: 'tomate', minitomate: 'tomate', minitomaten: 'tomate',
  snacktomate: 'tomate', snacktomaten: 'tomate', mayo: 'mayonnaise', majo: 'mayonnaise',
  schweinenacken: 'schwein kamm', nackensteak: 'schwein kammsteak', nackensteaks: 'schwein kammsteak',
  schweinenackensteak: 'schwein kammsteak', schweinenackensteaks: 'schwein kammsteak',
  kammsteak: 'schwein kammsteak', kammsteaks: 'schwein kammsteak', schokobrotchen: 'schokobrotchen',
  freilandeier: 'huhnerei', bioeier: 'huhnerei', bodenhaltungseier: 'huhnerei', hühnereier: 'huhnerei', huhnereier: 'huhnerei',
  cappuccino: 'cappuccino instantpulver',
  brezel: 'laugengeback', brezeln: 'laugengeback', laugenbrezel: 'laugengeback', laugenbrezeln: 'laugengeback',
  kaiserbrotchen: 'weizenbrotchen', kaisersemmel: 'weizenbrotchen', wasserweck: 'weizenbrotchen', weck: 'weizenbrotchen',
  rinderhack: 'rind hackfleisch', rinderhackfleisch: 'rind hackfleisch', schweinehack: 'schwein hackfleisch',
  trauben: 'weintraube', weintrauben: 'weintraube', champignons: 'champignon', pilze: 'champignon',
  mohrchen: 'mohre', rapunzel: 'feldsalat', lauchzwiebeln: 'lauchzwiebel', fruhlingszwiebeln: 'fruhlingszwiebel',
};

// Typische Einkäufe: werden bei der Suche bevorzugt
const POPULAR = new Set([
  'U622100', 'U541100', 'U611100', 'U642100', 'U554100', 'U020100', 'U010100', 'U050100',
  'U284100', 'U151100', 'U163100', 'U131100', 'U216100',
  'V416100', 'V414100', 'V4B5100', 'V417100', 'V486100',
  'B511000', 'B271000', 'B314000', 'B101000', 'B221000', 'B723000',
  'M111300', 'M111200', 'M141300', 'M402600', 'M713100', 'M173800', 'Q630000', 'E111100',
  'G561100', 'G520100', 'G543100', 'G480100', 'G620100', 'K110100', 'F110100', 'F503100',
  'W140000', 'W424000', 'W211200', 'W222600', 'P163000', 'P2A3000', 'P210000',
]);
const SPECIAL = /glutenfrei|laktosefrei|energiereduziert|zuckerfrei|susstoff|sussungsmittel|beikost|blatterteig/;
const OFFAL = /\b(herz|leber|magen|niere|nieren|zunge|lunge|milz|hirn|innereien|kutteln|euter)\b/;

// Füllwörter zählen nicht („Steaks in Marinade“ ist kein „Knoblauch in Öl“)
const STOPWORDS = new Set(['in', 'im', 'mit', 'und', 'der', 'die', 'das', 'aus', 'auf', 'nach', 'art', 'von', 'vom', 'zum', 'zur', 'fur', 'a', 'la', 'de']);

function queryWords(q) {
  const words = norm(q).split(/[\s,/!-]+/).filter(Boolean);
  const meaningful = words.filter((w) => !STOPWORDS.has(w));
  return (meaningful.length ? meaningful : words).map((w) => SYNONYMS[w] || w);
}

// Treffer-Bewertung: Wortanfang > Teilwort, "roh" bevorzugt (für Einkäufe),
// kurze Namen bevorzugt, Gerichte je nach Modus.
function score(f, words, mode) {
  let s = 0;
  let matched = 0;
  const n = f.norm;
  for (const w of words) {
    let idx = n.indexOf(w);
    if (idx < 0 && w.length > 4) {
      // einfache Mehrzahl: "kartoffeln" → "kartoffel"
      const stem = w.replace(/(en|n|e|s)$/, '');
      idx = n.indexOf(stem);
    }
    if (idx < 0) { s -= 40; continue; } // Teiltreffer bei mehreren Wörtern erlaubt
    matched++;
    s += Math.min(w.length, 24) / 2; // längere Treffer sind genauer („cappuccino“ vor „schoko“)
    if (idx === 0) s += 30;
    else if (/[\s/(,-]/.test(n[idx - 1])) s += 15;
  }
  if (!matched) return null;
  if (POPULAR.has(f.code)) s += 20;
  if (SPECIAL.test(n) && !words.some((w) => SPECIAL.test(w))) s -= 10;
  if (OFFAL.test(n) && !words.some((w) => OFFAL.test(w))) s -= 10;
  const dish = DISH_GROUPS.has(f.code[0]);
  if (mode === 'shop') {
    if (/\broh\b/.test(n)) s += 12;
    if (dish) s -= 15;
    if (/gebraten|gekocht|gedunstet|gegrillt|frittiert|geschmort|gebacken|pochiert|getrocknet|pulver/.test(n)) s -= 8;
  } else if (mode === 'dish') {
    if (dish) s += 15;
  }
  s -= n.length / 8;
  return s;
}

// Suche. mode: 'shop' (Einkauf, rohe Ware zuerst), 'dish' (Gerichte zuerst), 'all'.
export async function search(q, { mode = 'shop', limit = 60 } = {}) {
  await load();
  const words = queryWords(q);
  if (!words.length) return [];
  const hits = [];
  for (const f of db.values()) {
    const s = score(f, words, mode);
    if (s != null) hits.push([s, f]);
  }
  hits.sort((a, b) => b[0] - a[0]);
  return hits.slice(0, limit).map(([, f]) => toRef(f));
}

// Open-Food-Facts-Kategorien → BLS-Code (Vorschlag im Produktformular).
// OFF liefert die Kategorien von allgemein nach speziell; der speziellste Treffer gewinnt.
const OFF_CATEGORIES = {
  'en:milk-chocolates': 'S539900', 'en:dark-chocolates': 'S570000', 'en:chocolates': 'S500000',
  'en:salamis': 'W140000', 'en:cooked-hams': 'W424000', 'en:white-hams': 'W424000', 'en:hams': 'W424000',
  'en:raw-hams': 'U682700', 'en:frankfurter-sausages': 'W211200', 'en:wiener-sausages': 'W211200',
  'en:bratwursts': 'W222600', 'en:liver-sausages': 'W327000', 'en:mortadella': 'W275000',
  'en:bacons': 'W415000', 'en:whole-milks': 'M111300', 'en:semi-skimmed-milks': 'M111200',
  'en:plain-yogurts': 'M141300', 'en:yogurts': 'M141300', 'en:creams': 'M173800', 'en:whipping-creams': 'M173800',
  'en:sour-creams': 'M172500', 'en:creme-fraiche': 'M176800', 'en:butters': 'Q630000',
  'en:goudas': 'M402600', 'en:edams': 'M401700', 'en:emmentaler': 'M304600', 'en:mozzarella': 'M032100',
  'en:fetas': 'M012200', 'en:parmigiano-reggiano': 'M306400', 'en:camemberts': 'M602600', 'en:bries': 'M601800',
  'en:cream-cheeses': 'M710700', 'en:cottage-cheeses': 'M711100', 'en:ricotta': 'M741600',
  'en:quarks': 'M713100', 'en:fromage-blanc': 'M713100', 'en:cheeses': 'M402600',
  'en:eggs': 'E111100', 'en:chicken-eggs': 'E111100',
  'en:smoked-salmons': 'T410600', 'en:salmons': 'T410100', 'en:canned-tunas': 'T121902',
  'en:tunas-in-oil': 'T121702', 'en:fish-sticks': 'T930100', 'en:fish-fingers': 'T930100', 'en:shrimps': 'T753100',
  'en:chicken-breasts': 'V416100', 'en:minced-beef': 'U010100', 'en:minced-pork': 'U020100',
  'en:mixed-minced-meat': 'U050100',
  'en:rolled-oats': 'C133000', 'en:oat-flakes': 'C133000', 'en:pastas': 'E401000', 'en:dry-pastas': 'E401000',
  'en:whole-wheat-pastas': 'E510000', 'en:rices': 'C352000', 'en:long-grain-rices': 'C352000',
  'en:parboiled-rices': 'C359000', 'en:brown-rices': 'C351000', 'en:wheat-flours': 'C214100',
  'en:white-breads': 'B314000', 'en:sandwich-breads': 'B314000', 'en:sliced-breads': 'B314000',
  'en:rye-breads': 'B221000', 'en:wholemeal-breads': 'B101000', 'en:mixed-wheat-rye-breads': 'B271000',
  'en:pumpernickel': 'B780500', 'en:croissants': 'D771600', 'en:pretzels': 'B723000',
  'en:mueslis': 'C512600', 'en:crunchy-mueslis': 'C514200',
  'en:walnuts': 'H120100', 'en:almonds': 'H210100', 'en:hazelnuts': 'H130100', 'en:peanuts': 'H110600',
  'en:salted-peanuts': 'H110700', 'en:cashew-nuts': 'H170100', 'en:sunflower-seeds': 'H430100',
  'en:pumpkin-seeds': 'H310100', 'en:peanut-butters': 'H880200',
  'en:lentils': 'H725100', 'en:chickpeas': 'G770400', 'en:kidney-beans': 'H742100', 'en:tofu': 'H861000',
  'en:extra-virgin-olive-oils': 'Q120000', 'en:olive-oils': 'Q120000', 'en:rapeseed-oils': 'Q180000',
  'en:sunflower-oils': 'Q320000', 'en:margarines': 'Q400000', 'en:mayonnaises': 'Q991000',
  'en:ketchup': 'R141100', 'en:honeys': 'S120000', 'en:white-sugars': 'S111000', 'en:jams': 'S132000',
  'en:hazelnut-spreads': 'S145000', 'en:cocoa-and-hazelnuts-spreads': 'S145000',
  'en:sauerkraut': 'G345902', 'en:pickled-gherkins': 'G520802', 'en:pickled-cucumbers': 'G520802',
  'en:green-olives': 'H510802', 'en:black-olives': 'H520800', 'en:frozen-peas': 'G760200',
  'en:french-fries': 'K130200', 'en:frozen-fried-potatoes': 'K130200',
  'en:margherita-pizzas': 'X912033', 'en:pizzas': 'X912033',
  'en:beers': 'P163000', 'en:pilsner': 'P163000', 'en:lagers': 'P162000', 'en:alcohol-free-beers': 'P163100',
  'en:red-wines': 'P2A3000', 'en:white-wines': 'P210000',
  'en:raisins': 'F840100', 'en:dates': 'F504400', 'en:orange-juices': 'F603600', 'en:apple-juices': 'F110600',
  'en:colas': 'N330000', 'en:diet-cola-soft-drink': 'N331000', 'en:crisps': 'K280100', 'en:potato-crisps': 'K280100',
  'en:gummi-candies': 'S361000', 'en:ice-creams': 'S210000', 'en:biscuits': 'D630400',
  // ergänzt nach den ersten echten Einkäufen (Dezember 2026)
  'en:breads': 'B271000', 'en:bread-rolls': 'B511000', 'en:rolls': 'B511000', 'en:spelt-breads': 'B271000',
  'en:sausages': 'W211200', 'en:poultry-sausages': 'W212000', 'en:chicken-sausages': 'W212000',
  'en:poultry-bratwursts': 'W223100',
  'en:strained-tomatoes': 'R161200', 'en:tomato-purees': 'R161200', 'en:tomato-passata': 'R161200',
  'en:canned-tomatoes': 'G560900', 'en:peeled-tomatoes': 'G560900', 'en:tomato-pastes': 'R161200',
  'en:textured-soy-protein': 'H765000', 'en:textured-vegetable-protein': 'H765000',
  'en:bami-goreng': 'X891212', 'en:nasi-goreng': 'X891133',
  'en:instant-cappuccinos': 'N503900', 'en:cappuccino-powders': 'N503900',
  'en:soy-sauces': 'R143000', 'en:plant-based-mayonnaises': 'Q991000', 'en:egg-free-mayonnaises': 'Q991000',
};

export async function refForCategories(tags) {
  const m = await categoryMatch(tags);
  return m ? m.ref : null;
}

// Sehr allgemeine Kategorien: Hier ist ein Treffer über den Namen aus derselben
// BLS-Hauptgruppe genauer („Dinkel Krüstchen“ → Dinkelbrot statt Roggenmischbrot,
// „Geflügelbratwurst“ statt Geflügel-Wiener). Pizza bewusst nicht: „Diavola“ → Pizzateig.
const GENERIC_CATEGORIES = new Set(['en:breads', 'en:sausages', 'en:poultry-sausages', 'en:chicken-sausages', 'en:cheeses']);

// { ref, generic } für den speziellsten bekannten Kategorie-Treffer
export async function categoryMatch(tags) {
  if (!tags || !tags.length) return null;
  await load();
  for (let i = tags.length - 1; i >= 0; i--) {
    const code = OFF_CATEGORIES[tags[i]];
    if (code && db.has(code)) return { ref: toRef(db.get(code)), generic: GENERIC_CATEGORIES.has(tags[i]) };
  }
  return null;
}

// Für Tests: Codes der Zuordnung, die es im BLS nicht gibt.
export async function checkCategoryMap() {
  await load();
  return Object.entries(OFF_CATEGORIES).filter(([, c]) => !db.has(c));
}
