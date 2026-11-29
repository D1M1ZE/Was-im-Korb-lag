# Erzeugt data/bls.json aus dem Bundeslebensmittelschlüssel (BLS) 4.0.
#
# Quelle: Max Rubner-Institut (2025): Bundeslebensmittelschlüssel (BLS), Version 4.0.
# Karlsruhe. Lizenz CC BY 4.0. Download: https://blsdb.de/download
#
# Aufruf:
#   python3 tools/gen_bls.py <Pfad zu BLS_4_0_Daten_2025_DE.xlsx> <Repo-Ordner>
#
# Die Werte im BLS gelten pro 100 g essbaren Anteil. Weil der BLS keinen
# Abfallanteil enthält, wird für rohe Ware mit Schale/Knochen ein Startwert für
# den essbaren Anteil über Stichwörter gesetzt (in der App änderbar).
import json, re, sys
import openpyxl

SRC, OUT = sys.argv[1], sys.argv[2]

# App-Schlüssel -> (BLS-Code, Faktor in App-Einheit)
MAP = [
    ('kcal', 'ENERCC', 1), ('fat', 'FAT', 1), ('satFat', 'FASAT', 1), ('monoFat', 'FAMS', 1),
    ('polyFat', 'FAPU', 1), ('omega3', 'FAPUN3', 1), ('omega6', 'FAPUN6', 1),
    ('cholesterol', 'CHORL', 1), ('carbs', 'CHO', 1), ('sugar', 'SUGAR', 1), ('fiber', 'FIBT', 1),
    ('protein', 'PROT625', 1), ('salt', 'NACL', 1), ('alcohol', 'ALC', 1), ('water', 'WATER', 1),
    ('calcium', 'CA', 1), ('iron', 'FE', 1), ('magnesium', 'MG', 1), ('phosphorus', 'P', 1),
    ('potassium', 'K', 1), ('sodium', 'NA', 1), ('zinc', 'ZN', 1), ('copper', 'CU', 0.001),
    ('manganese', 'MN', 0.001), ('iodine', 'ID', 1), ('fluoride', 'FD', 1),
    ('vitA', 'VITAA', 1), ('betaCarotene', 'CARTB', 1), ('vitD', 'VITD', 1), ('vitE', 'VITE', 1),
    ('vitK', 'VITK', 1), ('vitC', 'VITC', 1), ('vitB1', 'THIA', 1), ('vitB2', 'RIBF', 1),
    ('niacin', 'NIA', 1), ('vitB5', 'PANTAC', 1), ('vitB6', 'VITB6', 0.001), ('biotin', 'BIOT', 1),
    ('folate', 'FOL', 1), ('vitB12', 'VITB12', 1),
]

# Startwerte essbarer Anteil für rohe Ware (Regex auf den kleingeschriebenen Namen).
# Orientierung: übliche Abfallanteile (Schale, Kerngehäuse, Knochen).
EDIBLE = [
    (r'^banane roh', 0.64), (r'^apfel roh', 0.9), (r'^birne roh', 0.9),
    (r'^orange roh', 0.73), (r'^(clementine|mandarine) roh', 0.74), (r'^(zitrone|limette) roh', 0.65),
    (r'^grapefruit roh', 0.5), (r'^ananas roh', 0.51), (r'^mango roh', 0.71), (r'^papaya roh', 0.67),
    (r'^kiwi roh', 0.8), (r'^wassermelone roh', 0.52), (r'^(honigmelone|netzmelone)', 0.5),
    (r'^avocado roh', 0.74), (r'^(pfirsich|nektarine) roh', 0.92), (r'^(pflaume|zwetsche|zwetschge) roh', 0.94),
    (r'^(süßkirsche|sauerkirsche|kirsche)\b.*roh', 0.9), (r'^aprikose roh', 0.93),
    (r'^weintraube.*roh', 0.96), (r'^erdbeere roh', 0.95), (r'^granatapfel roh', 0.55),
    (r'^litschi roh', 0.6), (r'^kokosnuss', 0.5),
    (r'^karotte/möhre, roh', 0.89), (r'^kartoffel geschält, roh', 0.8), (r'^kartoffel ungeschält, roh', 0.97),
    (r'^speisezwiebel roh', 0.9), (r'^(rote zwiebel|gemüsezwiebel).*roh', 0.9), (r'^knoblauch roh', 0.87),
    (r'^broccoli roh', 0.65), (r'^blumenkohl roh', 0.6), (r'^kohlrabi roh', 0.7), (r'^spargel.*roh', 0.7),
    (r'^porree/lauch, roh', 0.65), (r'^knollensellerie.*roh|^sellerie knolle', 0.8),
    (r'^(staudensellerie|stangensellerie|bleichsellerie).*roh', 0.85), (r'^kürbis.*roh', 0.75),
    (r'^zuckermais roh', 0.4), (r'^gemüsepaprika.*roh|^paprika.*roh', 0.82), (r'^salatgurke.*roh|^gurke.*roh', 0.97),
    (r'^tomate.*roh', 0.95), (r'^aubergine roh', 0.85), (r'^zucchini roh', 0.95),
    (r'^(rotkohl|weißkohl|wirsing|spitzkohl).*roh', 0.8), (r'^rosenkohl roh', 0.9), (r'^fenchel.*roh', 0.75),
    (r'^rote (bete|rübe).*roh', 0.8), (r'^radieschen roh', 0.9), (r'^spinat roh', 0.9),
    (r'^(kopfsalat|eisbergsalat|endivie|lollo|feldsalat).*roh', 0.85), (r'^artischocke roh', 0.4),
    (r'^grünkohl roh', 0.7), (r'^pastinake roh', 0.85), (r'^mangold roh', 0.9), (r'^ingwer.*roh', 0.9),
    (r'^hühnerei roh', 0.88),
    (r'^schwein .*kotelett.*roh|^schwein stielkotelett', 0.8), (r'^(schwein|kalb).*(haxe|eisbein).*roh', 0.65),
    (r'^schwein .*(rippe|spareribs|rippchen).*roh', 0.7), (r'^hähnchen ganz.*roh', 0.68),
    (r'^hähnchen (keule|schenkel|unterschenkel).*roh', 0.72), (r'^hähnchen flügel.*roh', 0.6),
    (r'^(ente|gans) ganz.*roh', 0.65),
    (r'^(forelle|karpfen|dorade|wolfsbarsch|saibling|zander|schleie) roh', 0.55),
]
EDIBLE = [(re.compile(p), v) for p, v in EDIBLE]

wb = openpyxl.load_workbook(SRC, read_only=True)
rows = wb.worksheets[0].iter_rows(values_only=True)
head = next(rows)
col = {}
for i, h in enumerate(head):
    if h and ' ' in h and '[' in h:
        col[h.split(' ')[0]] = i
for key, code, _ in MAP:
    assert code in col, code

def val(r, code, factor):
    v = r[col[code]]
    if v is None or v == '-' or v == '':
        return None
    if isinstance(v, str):
        if v.strip().upper() == 'TR':
            return 0.0          # Spuren
        try:
            v = float(v.replace(',', '.'))
        except ValueError:
            return None
    x = float(v) * factor
    a = abs(x)
    return round(x, 0 if a >= 1000 else 1 if a >= 100 else 2 if a >= 1 else 3 if a >= 0.01 else 5)

foods = []
for r in rows:
    if not r or not r[0]:
        continue
    code, name = str(r[0]).strip(), str(r[1]).strip()
    vals = [val(r, c, f) for _, c, f in MAP]
    item = [code, name, vals]
    low = name.lower()
    for rx, e in EDIBLE:
        if rx.search(low):
            item.append(e)
            break
    foods.append(item)

out = {
    'source': 'Max Rubner-Institut (2025): Bundeslebensmittelschlüssel (BLS), Version 4.0. Karlsruhe. CC BY 4.0',
    'keys': [k for k, _, _ in MAP],
    'foods': foods,
}
with open(OUT + '/data/bls.json', 'w') as fh:
    json.dump(out, fh, ensure_ascii=False, separators=(',', ':'))
print(len(foods), 'Lebensmittel,', sum(1 for f in foods if len(f) > 3), 'mit essbarem Anteil < 100 %')
