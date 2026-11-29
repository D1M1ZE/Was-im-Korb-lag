# Erzeugt js/foods.js (deutsche Referenzliste) und data/sr28.json (komplette
# USDA-SR28-Abbreviated-Datenbank für die erweiterte Suche).
#
# Rohdaten: npm pack fda-nutrient-database && tar xzf fda-nutrient-database-*.tgz
# Aufruf (im Ordner mit package/data/): python3 tools/gen_foods.py <Repo-Ordner>
import json, sys, re

OUT = sys.argv[1]

def rows(p):
    for line in open(p, encoding='latin-1'):
        yield [f.strip('~') for f in line.rstrip('\r\n').split('^')]

abbr = {r[0]: r for r in rows('package/data/ABBREV.txt')}
des = {r[0]: r for r in rows('package/data/FOOD_DES.txt')}

# key -> Spalte in ABBREV.txt (SR28 Doku S. 44)
COLS = {
    'kcal': 3, 'protein': 4, 'fat': 5, 'fiber': 8, 'sugar': 9,
    'calcium': 10, 'iron': 11, 'magnesium': 12, 'phosphorus': 13, 'potassium': 14,
    'sodium': 15, 'zinc': 16, 'copper': 17, 'manganese': 18, 'selenium': 19,
    'vitC': 20, 'vitB1': 21, 'vitB2': 22, 'niacin': 23, 'vitB5': 24, 'vitB6': 25,
    'choline': 30, 'vitB12': 31, 'vitA': 33, 'betaCarotene': 36, 'vitE': 40,
    'vitD': 41, 'vitK': 43, 'satFat': 44, 'monoFat': 45, 'polyFat': 46,
    'cholesterol': 47, 'water': 2,
}
# Reihenfolge der Werte im kompakten Format
KEYS = ['kcal', 'fat', 'satFat', 'monoFat', 'polyFat', 'cholesterol', 'carbs', 'sugar',
        'fiber', 'protein', 'salt', 'water',
        'calcium', 'iron', 'magnesium', 'phosphorus', 'potassium', 'sodium', 'zinc',
        'copper', 'manganese', 'selenium',
        'vitA', 'betaCarotene', 'vitD', 'vitE', 'vitK', 'vitC', 'vitB1', 'vitB2',
        'niacin', 'vitB5', 'vitB6', 'folate', 'vitB12', 'choline']

def f(v):
    return None if v == '' else float(v)

def profile(ndb):
    r = abbr[ndb]
    out = {k: f(r[c]) for k, c in COLS.items()}
    carb, fib = f(r[7]), f(r[8])
    # USA: Kohlenhydrate inkl. Ballaststoffe; EU-Etikett: ohne
    out['carbs'] = None if carb is None else round(max(carb - (fib or 0), 0), 2)
    out['salt'] = None if out['sodium'] is None else round(out['sodium'] * 2.5 / 1000, 3)
    # Folat: nur natürlicher Anteil (in den USA wird Mehl mit Folsäure angereichert)
    food_fol, tot_fol, fol_acid = f(r[28]), f(r[26]), f(r[27])
    if food_fol is not None:
        out['folate'] = food_fol
    elif tot_fol is not None and (fol_acid or 0) == 0:
        out['folate'] = tot_fol
    else:
        out['folate'] = None
    return [None if out[k] is None else (round(out[k], 3) if abs(out[k]) < 100 else round(out[k], 1)) for k in KEYS]

def refuse(ndb):
    v = des[ndb][8]
    return 0.0 if v == '' else float(v)

# Gruppe, deutscher Name, NDB-Nr., essbarer Anteil (None = aus SR28-Abfall), Hinweis
G = []
def group(name, items):
    for it in items:
        G.append((name,) + tuple(it) + (None,) * (4 - len(it)))

group('Obst', [
    ('Apfel', '09003'), ('Banane', '09040'), ('Birne', '09252'), ('Orange', '09200'),
    ('Mandarine / Clementine', '09218'), ('Zitrone', '09150'), ('Weintrauben', '09132'),
    ('Erdbeeren', '09316'), ('Himbeeren', '09302'), ('Heidelbeeren', '09050'),
    ('Kiwi', '09148'), ('Ananas', '09266'), ('Mango', '09176'), ('Pfirsich', '09236'),
    ('Nektarine', '09191'), ('Pflaumen', '09279'), ('Kirschen', '09070'),
    ('Wassermelone', '09326'), ('Honigmelone', '09184'), ('Avocado', '09037'),
    ('Grapefruit', '09111'), ('Aprikose', '09021'), ('Datteln, getrocknet', '09421'),
    ('Rosinen', '09298'),
])
group('Gemüse', [
    ('Kartoffeln', '11354'), ('Süßkartoffel', '11507'), ('Karotten / Möhren', '11124'),
    ('Tomaten', '11529'), ('Gurke', '11205'), ('Paprika, rot', '11821'),
    ('Paprika, grün', '11333'), ('Zwiebel', '11282'), ('Knoblauch', '11215'),
    ('Brokkoli', '11090'), ('Blumenkohl', '11135'), ('Zucchini', '11477'),
    ('Aubergine', '11209'), ('Spinat, frisch', '11457'), ('Kopfsalat', '11250'),
    ('Eisbergsalat', '11252'), ('Rucola', '11959', 0.95), ('Feldsalat', '11190', 0.9),
    ('Champignons', '11260'), ('Weißkohl', '11109'), ('Rotkohl', '11112'),
    ('Rosenkohl', '11098'), ('Lauch / Porree', '11246'), ('Knollensellerie', '11141'),
    ('Staudensellerie', '11143'), ('Kürbis', '11422'), ('Maiskolben', '11167'),
    ('Grüne Bohnen', '11052'), ('Erbsen, TK', '11312'), ('Radieschen', '11429'),
    ('Rote Bete', '11080'), ('Kohlrabi', '11241'), ('Spargel', '11011'),
    ('Ingwer', '11216'), ('Petersilie', '11297'), ('Grünkohl', '11233'),
    ('Fenchel', '11957'), ('Sauerkraut', '11439'), ('Gewürzgurken', '11937'),
    ('Oliven, grün', '09195'), ('Oliven, schwarz', '09193'),
])
group('Fleisch', [
    ('Schweinekotelett mit Knochen', '10036'),
    ('Schweineschnitzel', '10066', 1.0, 'Fertig pariert gekauft'),
    ('Schweinefilet', '10060', 1.0),
    ('Schweinebauch', '10005', 1.0),
    ('Schweinehack', '10219'),
    ('Schweinenacken / Schulter', '10070', 0.85),
    ('Schweinerippchen / Spareribs', '10088'),
    ('Rindersteak (Hüfte)', '13929'),
    ('Rinderfilet', '13917'),
    ('Rindergulasch', '23093'),
    ('Rinderroulade / Oberschale', '13891'),
    ('Rinderhack (ca. 20 % Fett)', '23572'),
    ('Rinderhack, mager (ca. 10 % Fett)', '23562'),
    ('Hackfleisch gemischt (≈ Schweinehack)', '10219', None, 'Näherung über Schweinehack'),
    ('Kalbsschnitzel', '17099', 1.0),
    ('Lammkeule mit Knochen', '17230'),
    ('Rinderleber', '13325'),
])
group('Geflügel', [
    ('Hähnchenbrustfilet', '05062'),
    ('Hähnchenschenkel mit Knochen', '05075'),
    ('Hähnchenunterschenkel / Drumsticks', '05066', 0.7),
    ('Hähnchenflügel', '05100'),
    ('Hähnchen, ganz', '05006'),
    ('Putenbrust', '05710', 1.0),
    ('Putenhack', '05305'),
    ('Ente, ganz', '05139'),
    ('Hühnerleber', '05027'),
])
group('Wurst & Schinken', [
    ('Salami', '07072'), ('Kochschinken', '07029'), ('Bratwurst', '07013'),
    ('Wiener / Frankfurter Würstchen', '07950'), ('Leberwurst', '07014'),
    ('Fleischwurst / Lyoner', '07008'), ('Mortadella', '07050'),
    ('Speck / Bacon', '10123'), ('Chorizo', '07019'),
])
group('Fisch', [
    ('Lachs', '15236'), ('Räucherlachs', '15179'), ('Forelle', '15240'),
    ('Kabeljau', '15015'), ('Seelachs / Alaska-Seelachs', '15066'),
    ('Thunfisch in Wasser (abgetropft)', '15121'), ('Thunfisch in Öl (abgetropft)', '15119'),
    ('Hering', '15039'), ('Hering, eingelegt / Bismarck', '15041'), ('Makrele', '15046'),
    ('Makrele / Bückling, geräuchert', '15042'), ('Garnelen', '15149'),
    ('Fischstäbchen', '15027'),
])
group('Milch, Käse & Eier', [
    ('Vollmilch (3,5 %)', '01211'), ('Milch, fettarm (1,5–2 %)', '01174'),
    ('Joghurt natur (3,5 %)', '01116'), ('Griechischer Joghurt', '01293'),
    ('Sahne / Schlagsahne', '01053'), ('Saure Sahne / Schmand', '01056'),
    ('Butter', '01001'), ('Gouda', '01022'), ('Edamer', '01018'),
    ('Emmentaler / Bergkäse', '01040'), ('Mozzarella', '01026'), ('Feta', '01019'),
    ('Parmesan', '01033'), ('Camembert', '01007'), ('Brie', '01006'),
    ('Frischkäse', '01017'), ('Hüttenkäse', '01012'), ('Ricotta', '01037'),
    ('Eier', '01123', None, 'ca. 60 g pro Ei mit Schale'),
])
group('Brot & Backwaren', [
    ('Weißbrot / Toast', '18069', None, 'US-Werte, B-Vitamine/Eisen evtl. etwas zu hoch'),
    ('Mischbrot', '18064', None, 'US-Werte, B-Vitamine/Eisen evtl. etwas zu hoch'),
    ('Vollkornbrot', '18075'), ('Mehrkornbrot', '28397'),
    ('Roggenbrot', '18060', None, 'US-Werte, B-Vitamine/Eisen evtl. etwas zu hoch'),
    ('Pumpernickel', '18044'),
    ('Brötchen', '18353', None, 'US-Werte, B-Vitamine/Eisen evtl. etwas zu hoch'),
    ('Croissant', '18239'), ('Brezel', '43109'),
    ('Berliner / Krapfen', '18256'), ('Apfelkuchen', '18443'), ('Käsekuchen', '18147'),
    ('Plunder / Teilchen', '18431'), ('Muffin', '18274'), ('Rührkuchen', '18120'),
    ('Butterkekse', '18421'),
])
group('Getreide & Nudeln', [
    ('Haferflocken', '08120'), ('Reis, weiß (roh)', '20444'), ('Reis, Vollkorn (roh)', '20036'),
    ('Nudeln (roh)', '20420'), ('Vollkornnudeln (roh)', '20124'), ('Weizenmehl', '20481'),
])
group('Nüsse & Samen', [
    ('Walnüsse (ohne Schale)', '12155', 1.0), ('Mandeln (ohne Schale)', '12061', 1.0),
    ('Haselnüsse (ohne Schale)', '12120', 1.0), ('Erdnüsse', '16087'),
    ('Cashewkerne', '12087', 1.0), ('Sonnenblumenkerne', '12036', 1.0),
    ('Kürbiskerne', '12014', 1.0), ('Pekannüsse (ohne Schale)', '12142', 1.0),
])
group('Hülsenfrüchte & Tofu', [
    ('Linsen (roh)', '16069'), ('Kichererbsen, Dose (abgetropft)', '16358'),
    ('Kidneybohnen, Dose (abgetropft)', '16145'), ('Tofu', '16426'),
])
group('Fette, Süßes & Sonstiges', [
    ('Olivenöl', '04053'), ('Rapsöl', '04582'), ('Margarine', '04610'),
    ('Mayonnaise', '04025'), ('Ketchup', '11935'), ('Honig', '19296'), ('Zucker', '19335'),
    ('Milchschokolade', '19120'), ('Zartbitterschokolade (70–85 %)', '19904'),
    ('Pizza Margherita (TK, gebacken)', '21224'), ('Pizza Salami (TK, gebacken)', '22903'),
    ('Pommes frites (frittiert)', '21138'),
])
group('Getränke', [
    ('Bier', '14003', None, None),
    ('Rotwein', '14096'), ('Weißwein', '14106'),
])

ALCOHOL = {'14003': 5.0, '14096': 13.0, '14106': 12.0}  # % vol

def slug(s):
    s = s.lower().replace('ä', 'ae').replace('ö', 'oe').replace('ü', 'ue').replace('ß', 'ss')
    return re.sub(r'[^a-z0-9]+', '-', s).strip('-')

foods = []
seen = set()
for grp, name, ndb, edible, note in G:
    assert ndb in abbr, (name, ndb)
    fid = 'ref:' + slug(name)
    assert fid not in seen, fid
    seen.add(fid)
    e = edible if edible is not None else round(1 - refuse(ndb) / 100, 2)
    item = {'id': fid, 'name': name, 'group': grp, 'ndb': ndb, 'edible': e, 'v': profile(ndb)}
    if note: item['note'] = note
    if ndb in ALCOHOL: item['alcohol'] = ALCOHOL[ndb]
    foods.append(item)

header = (
    "// Referenz-Lebensmittel mit vollständigen Nährwerten pro 100 g essbarem Anteil.\n"
    "// Quelle: USDA National Nutrient Database for Standard Reference, Release 28 (2015),\n"
    "// U.S. Department of Agriculture, Agricultural Research Service. Gemeinfrei.\n"
    "// Erzeugt mit tools/gen_foods.py – nicht von Hand bearbeiten.\n"
    "// Kohlenhydrate ohne Ballaststoffe (EU-Schreibweise), Salz = Natrium × 2,5,\n"
    "// Folat nur natürlicher Anteil (ohne US-Anreicherung).\n\n"
)
with open(OUT + '/js/foods.js', 'w') as fh:
    fh.write(header)
    fh.write('export const VALUE_KEYS = ' + json.dumps(KEYS) + ';\n\n')
    fh.write('export const FOODS = [\n')
    for it in foods:
        fh.write('  ' + json.dumps(it, ensure_ascii=False, separators=(',', ':')) + ',\n')
    fh.write('];\n')

# Komplette Datenbank (englisch) für die erweiterte Suche
full = []
for ndb, r in abbr.items():
    full.append([ndb, des[ndb][2], round(1 - refuse(ndb) / 100, 2), profile(ndb)])
with open(OUT + '/data/sr28.json', 'w') as fh:
    json.dump({'keys': KEYS, 'foods': full}, fh, ensure_ascii=False, separators=(',', ':'))
print(len(foods), 'Referenz-Lebensmittel,', len(full), 'gesamt')
