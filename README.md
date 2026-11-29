# Was im Korb lag

Persönliche Web-App (PWA) zum Abnehmen: Statt Mahlzeiten wird der **Einkauf** gescannt.
Was gekauft wurde, gilt als gegessen, nur Weggeworfenes wird abgezogen. Details: [PLAN.md](PLAN.md).

Die Daten bleiben **nur lokal im Browser** (IndexedDB). Der Code ist öffentlich, die Daten nicht.

## Stand

Schritte 1–4 aus dem Plan sind fertig:

- **Scannen:** Barcode per Kamera (ZXing, ohne Google-Dienste, läuft auch auf GrapheneOS) oder eintippen.
  Bekannte Produkte werden sofort gebucht, mit „Rückgängig“.
- **Unbekannte Produkte:** Abfrage bei Open Food Facts mit Kontrollformular; fehlen Daten oder gibt es
  keine Verbindung, werden Name, Gramm und kcal abgefragt. Multipacks werden erkannt.
- **Ohne Barcode** (Obst, Gemüse, Metzger, Bäcker): Suche in allen 7.140 Lebensmitteln des
  Bundeslebensmittelschlüssels, Gramm eingeben. Der essbare Anteil (Knochen, Schale) ist vorbelegt
  und änderbar. Benutzte Einträge landen unter „Meine“.
- **Auswärts:** Favoriten wie „Kantine Mittag“. Optional angeben, was es gab (Gerichte und Beilagen aus
  dem BLS mit Portionsgröße), auch nachträglich. Die App lernt daraus (siehe unten).
- **Weggeworfen:** Restgewicht eingeben, wird mit den Werten des letzten Kaufs abgezogen.
- **Alle Nährwerte:** 40 Werte, darunter Vitamine (A, D, E, K, C, alle B-Vitamine, Biotin, Folat),
  Mineralstoffe (Calcium, Eisen, Magnesium, Kalium, Zink, Jod, …), Omega-3/-6, Cholesterin, Alkohol.
- **Produktliste** mit Bearbeiten, Ignorieren, Löschen. Jede Buchung speichert eine Kopie der Werte.
- **Auswertung** (Tab „Verlauf“): Zeitraum 7/28/90 Tage, gesamt oder frei wählbar. Ø kcal pro Tag (auch
  ohne Alkohol), kcal pro Woche und pro Tag, **Top-Produkte nach kcal** (wo ein Tausch lohnt), **Alkohol
  getrennt** (kcal aus Getränken, Gramm reiner Alkohol pro Woche), Nährwerte pro Woche und alle
  Nährwerte als Durchschnitt pro Tag. In den ersten 14 Tagen weist die App darauf hin, dass die Werte zu
  niedrig sind (Vorräte von vor dem ersten Scan fehlen).
- **Buchungen** (Tab „Verlauf“, Bereich „Buchungen“): alles nach Tagen. Antippen zum Ändern von Datum,
  Uhrzeit und Menge oder zum Löschen. So lässt sich auch nachtragen, z. B. die Kantine von gestern.
- **Zum Testen** (im Daten-Dialog): Beispieldaten hinzufügen und wieder entfernen, alle Buchungen löschen,
  alles zurücksetzen.
- **Daten & Backup** (Knopf oben rechts): Backup als JSON-Datei speichern oder teilen, Backup wieder
  einspielen (ergänzt nur, löscht nichts), Tabelle (CSV) für Claude mit Zeitraum. Nach 7 Tagen ohne
  Backup erinnert die App (einmal am Tag, roter Punkt am Knopf).
- Offline nutzbar, installierbar auf dem Startbildschirm.

Als Nächstes: Feinschliff und Test auf dem echten Handy.

## Backup und Export für Claude

- **Backup speichern:** eine JSON-Datei mit allem (Buchungen, Produkte, Favoriten). Landet unter
  „Downloads“ oder geht über „Teilen …“ direkt in eine Cloud-App oder per Mail.
- **Backup einspielen:** fehlende Buchungen und Produkte kommen dazu, Vorhandenes bleibt. Doppeltes
  Einspielen schadet nicht. Bei Produkten gewinnt das zuletzt geänderte.
- **CSV für Claude:** eine Zeile pro Buchung mit Datum, Uhrzeit, Art, Produkt, Gramm, essbarem Anteil,
  kcal, allen 40 Nährwerten und bei Kantinen-Mahlzeiten den Bestandteilen. Weggeworfenes hat negative
  Werte, sodass man einfach aufsummieren kann. Geschätzte Kantinen-Werte sind markiert.

## Woher die Nährwerte kommen

Grundlage ist der **Bundeslebensmittelschlüssel (BLS) 4.0** des Max Rubner-Instituts, die nationale
deutsche Nährstoffdatenbank: 7.140 Lebensmittel und Gerichte mit deutschen Werten.

- **Ohne Barcode** („Schwein Kotelett roh, 500 g“): alle Werte kommen aus dem BLS.
- **Verpackte Produkte** (z. B. Salami): Die Werte von der Packung haben Vorrang, fehlende Vitamine und
  Mineralstoffe kommen aus einem verknüpften BLS-Eintrag („Salami“). Bei Produkten aus Open Food Facts
  wird er über die Kategorie vorgeschlagen, bei selbst angelegten über den Namen. Er lässt sich im
  Produktformular ändern oder entfernen; jeder Wert lässt sich auch selbst eintragen.
- Der BLS enthält keinen Abfallanteil (die Werte gelten pro 100 g essbaren Anteil). Für rohe Ware mit
  Schale oder Knochen setzt die App Startwerte (z. B. Banane 64 %, Kotelett 80 %, Ei 88 %), änderbar.

In der Nährwert-Übersicht zeigt „erfasst X %“, für welchen Anteil der kcal ein Wert bekannt ist.

**Quelle:** Max Rubner-Institut (2025): Bundeslebensmittelschlüssel (BLS), Version 4.0. Karlsruhe.
Lizenz [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.de), [blsdb.de](https://blsdb.de).
Für die App umgerechnet (Auswahl von 40 Nährwerten, Einheiten angepasst) mit `tools/gen_bls.py`.

## Kantine: angeben, was es gab, und daraus lernen

- Schnell: „Kantine Mittag“ antippen, fertig (Startwert 700 kcal).
- Genauer, wann man will: im selben Dialog Gerichte und Beilagen hinzufügen, z. B. „Wiener Schnitzel“
  und „Pommes frites“ mit geschätzter Portionsgröße. Dann zählen deren echte Nährwerte.
  Geht auch nachträglich: im Verlauf auf die Mahlzeit tippen.
- Für Mahlzeiten ohne Angabe schätzt die App die Nährwerte aus den angegebenen Gerichten
  (gleiche Verteilung pro kcal). Ab 3 Angaben lernt sie auch die kcal-Zahl (Durchschnitt),
  solange die kcal nicht von Hand geändert wurden. Das wirkt auch rückwirkend.
- Zuletzt gegessene Gerichte stehen als Knöpfe zum schnellen Antippen bereit.

## Auf GitHub Pages veröffentlichen

1. Auf GitHub im Repository: **Settings → Pages**
2. Bei „Build and deployment“: Source **Deploy from a branch**, Branch **main**, Ordner **/ (root)**
3. Nach ein bis zwei Minuten ist die App unter `https://<benutzername>.github.io/<repo>/` erreichbar
4. Auf dem Handy in Chrome/Vanadium öffnen, Menü → **Zum Startbildschirm hinzufügen**

Nach Änderungen an Dateien in `sw.js` die `VERSION` erhöhen, sonst lädt das Handy weiter die alte Version aus dem Cache.

## Tests

```bash
node tests/unit.mjs
python3 tests/make_fake_camera.py
node tests/e2e.js
```

Details und Projekt-Übergabe: [CLAUDE.md](CLAUDE.md).

## Lokal ausprobieren

```bash
python3 -m http.server 8000
```

Dann `http://localhost:8000` öffnen. Die Kamera funktioniert auf `localhost` auch ohne HTTPS.
Den Service Worker gibt es nur unter HTTPS.

## Aufbau

Keine Frameworks, kein Build-Schritt.

| Datei | Inhalt |
|---|---|
| `index.html`, `css/app.css` | Oberfläche |
| `js/app.js` | Ansichten, Scan-Ablauf, Formulare |
| `js/db.js` | IndexedDB (Produkte, Buchungen, Meta) |
| `js/calc.js` | Berechnung kcal/Nährwerte, Snapshot, Summen, Kantinen-Schätzung, Multipack-Erkennung |
| `js/nutrients.js` | Katalog aller Nährwerte (Namen, Einheiten, Open-Food-Facts-Felder) |
| `js/refdb.js` | Suche im BLS, Gerichte, Kategorie-Vorschläge |
| `data/bls.json` | Bundeslebensmittelschlüssel 4.0, kompakt (erzeugt von `tools/gen_bls.py`) |
| `js/off.js` | Open-Food-Facts-Abfrage |
| `js/scanner.js` | Kamera und Scan-Schleife |
| `vendor/zxing.min.js` | [@zxing/library](https://github.com/zxing-js/library) 0.21.3 (MIT), lokal eingebunden |
| `sw.js`, `manifest.webmanifest`, `icons/` | PWA |

Berechnung pro Buchung: `Wert = Gramm × essbarer Anteil × Wert pro 100 g / 100` (für kcal und jeden Nährwert).
Ist ein Abtropfgewicht eingetragen, wird damit statt mit der Packungsgröße gerechnet.
