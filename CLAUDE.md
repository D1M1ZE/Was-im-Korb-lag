# CLAUDE.md – Übergabe für neue Sitzungen

Diese Datei fasst zusammen, was man zum Weiterarbeiten wissen muss: Ziel, Stand, Entscheidungen mit
Begründung, Aufbau, Tests und nächste Schritte. Details zur Idee: `PLAN.md`. Bedienung/Aufbau: `README.md`.
**Bei wichtigen Änderungen diese Datei mitpflegen** (vor allem „Stand“ und „Nächste Schritte“).

## Projekt in einem Satz

Persönliche PWA zum Abnehmen: Statt Mahlzeiten wird der **Einkauf** per Barcode erfasst; Gekauftes gilt
als gegessen, Weggeworfenes wird abgezogen, Kantine & Co. kommen dazu. Später gehen die Daten als Export
an Claude für Ernährungstipps.

## Zusammenarbeit

- Nutzer: eine Person, Deutsch. App-Texte, Kommentare, Commit-Nachrichten und Antworten auf **Deutsch**,
  einfach und ohne Fachjargon erklären.
- Nutzer testet auf **Android, später GrapheneOS** (keine Google-Dienste).
- Arbeitsweise bisher: Plan-Schritt umsetzen → testen (Unit + Browser) → committen & pushen → kurz
  berichten, was fertig ist, was ungetestet ist und was als Nächstes käme.
- Entwicklungs-Branch: `claude/exciting-brahmagupta-aax73n`. Schritte 1–4 sind über PR #3 in `main`,
  GitHub Pages läuft; der Nutzer testet dort. Neue Arbeit wieder per PR nach `main`.

## Stand (Schritte 1–4 fertig, Schritt 5 – Test auf dem Handy – läuft)

- Scan per Kamera (ZXing) oder Eintippen; bekannte Produkte sofort buchen mit „Rückgängig“.
- Unbekannt → Open Food Facts → Kontrollformular; offline/fehlende Daten → Name, Gramm, kcal abfragen.
- Multipack-Frage, Produktliste (bearbeiten, ignorieren, löschen), Snapshot der Werte pro Buchung.
- Tab „Eintragen“: **Ohne Barcode** (BLS-Suche + Gramm + essbarer Anteil), **Auswärts** (Favoriten,
  optional Gerichte angeben, lernt mit), **Weggeworfen** (Restgewicht).
- Tab „Verlauf“ mit Bereichen **Buchungen** (Standard; jede Buchung antippen → Datum/Uhrzeit, Gramm,
  essbarer Anteil ändern oder löschen; Kantine → Mahlzeit-Dialog mit Datum/Uhrzeit und Löschen) und
  **Auswertung**. Auswertung: Zeitraum-Chips 7/28 (Standard)/90/
  Gesamt/Eigener (von–bis), Kacheln Ø kcal/Tag und Ø ohne Alkohol, Zusammensetzung nach Art, kcal pro
  Woche (Ø/Tag, ISO-KW), Tages-Säulen (antippen = Wert, bis 92 Tage), Top-Produkte nach kcal (Weggeworfenes
  abgezogen), Alkohol (kcal aus Getränken mit `isAlcohol`, Gramm Alkohol aus `n.alcohol` aller Produkte),
  Nährwerte pro Woche (Auswahl), Dialog „Alle Nährwerte (Ø pro Tag)“ mit „erfasst X %“.
  Anlauf-Hinweis, wenn der Zeitraum in die ersten 14 Tage nach der ersten Buchung fällt.
- 40 Nährwerte inkl. Vitamine, Mineralstoffe, Jod, Omega-3/-6 aus dem BLS 4.0.
- Knopf „Daten“ oben rechts: Backup (JSON) speichern/teilen, einspielen (zusammenführen), CSV für Claude
  mit Zeitraum (28/90 Tage/alles), Backup-Erinnerung nach 7 Tagen (Toast 1× pro Tag, roter Punkt).
  Darunter „Zum Testen“: Beispieldaten (6 Wochen, `demo: true`, IDs `demo:…`) hinzufügen/entfernen, alle
  Buchungen löschen, alles zurücksetzen; App-Version (aus dem Cache-Namen des Service Workers).
- Produkte-Liste gruppiert (Mit Barcode / Ohne Barcode / Auswärts / Ignoriert) mit „N× gebucht, zuletzt …“.
- Nach einem Update des Service Workers erscheint „Neue Version der App geladen – Neu laden“.

## Nächste Schritte

1. **Schritt 5 – Feinschliff, Test auf dem echten Handy.** Erste Rückmeldungen (Kantine „unsichtbar“ im
   Verlauf, Buchungen nicht änderbar, Tastatur springt auf, Testwerkzeuge fehlen) sind umgesetzt.
2. Änderungen jeweils per PR nach `main` bringen (GitHub Pages zeigt `main`).
3. Später (laut Plan): Tagesziel, Körperdaten, Wunschtempo; optional Vorrats-Inventur.

## Offene Punkte / bekannte Grenzen

- **Ungetestet:** echte Open-Food-Facts-Abfrage (aus der Cloud-Umgebung nicht erreichbar, in Tests
  simuliert), Zuordnung OFF-Kategorien → BLS-Codes mit echten Daten, echtes Handy/Kamera.
- BLS hat **kein Selen** und keinen Abfallanteil (siehe unten). Jod fehlt bei ~900 Einträgen.
- Portionsgrößen bei Kantinen-Gerichten sind Schätzwerte (Heuristik `defaultGrams` in `js/app.js`).

## Wichtige Entscheidungen (mit Grund)

- **Keine Google-Abhängigkeit:** kein `BarcodeDetector`, nichts mit Play Services (GrapheneOS).
  Scan mit `vendor/zxing.min.js` (@zxing/library 0.21.3, MIT), **eigene Kamera-/Scan-Schleife** in
  `js/scanner.js`: ZXings eingebaute Video-Schleife bricht still ab, wenn der erste Frame noch keine
  Größe hat (Canvas 0×0) – deshalb nur dessen Decoder verwenden.
- **Keine Frameworks, kein Build-Schritt.** Statische Dateien, ES-Module, GitHub Pages (öffentliches Repo,
  Daten bleiben nur lokal in IndexedDB).
- **Deutsche Nährwerte:** Der Nutzer will ausdrücklich deutsche statt US-Werte (US-Mehl ist angereichert
  usw.). Quelle ist der **Bundeslebensmittelschlüssel (BLS) 4.0** des Max Rubner-Instituts, seit 12/2025
  kostenlos, **CC BY 4.0** – Quellenangabe muss in App und README bleiben. Die USDA-Daten wurden komplett
  entfernt.
- **Packungswerte haben Vorrang**, fehlende Werte kommen aus einem verknüpften BLS-Eintrag (`refId`).
  Vorschlag: bei OFF-Produkten über `categories_tags` (Tabelle `OFF_CATEGORIES` in `js/refdb.js`), bei
  eigenen Produkten über den Namen. Namensvorschlag bei OFF-Produkten absichtlich **nicht** (sonst
  „Ritter Sport Vollmilch“ → Vollmilch).
- **Essbarer Anteil:** BLS-Werte gelten pro 100 g essbaren Anteil, ohne Abfallangabe. Startwerte für rohe
  Ware per Stichwort-Tabelle `EDIBLE` in `tools/gen_bls.py` (Banane 64 %, Kotelett 80 %, Ei 88 % …).
- **Snapshot-Prinzip:** Jede Buchung speichert die verwendeten Werte (`snap`, `n`). Spätere Änderungen am
  Produkt wirken nur auf neue Buchungen.
- **Kantine lernt mit (Idee des Nutzers):** Mahlzeit optional mit Bestandteilen (BLS-Gerichte + Gramm),
  auch nachträglich. Für Mahlzeiten ohne Angabe schätzt `withEstimates()` (js/calc.js) die Nährwerte
  pro kcal aus den angegebenen Gerichten; ab `LEARN_MIN` = 3 Angaben auch die kcal (nur wenn `auto`,
  d. h. kcal nicht von Hand geändert). Dynamisch berechnet, wirkt rückwirkend; gespeichert wird nichts davon.
- **Backup-Import führt zusammen statt zu ersetzen** (sicherer, nichts geht verloren). Buchung gilt als
  vorhanden bei gleichem `ts|type|productId` – absichtlich ohne kcal, damit nachträglich ergänzte
  Kantinen-Mahlzeiten nicht doppelt kommen. Produkte: neueres `updatedAt` gewinnt; unveränderte
  Standard-Favoriten (`seeded`, `createdAt === updatedAt`) verlieren gegen das Backup (Handywechsel).
  `lastBackup`/`backupNag` gehören zum Gerät und werden nicht mitgesichert.
- **CSV für Claude:** Komma-getrennt, Punkt als Dezimalzeichen, UTF-8 mit BOM; Weggeworfenes mit
  negativen kcal/Nährwerten (Gramm positiv). Kantine ohne Angabe enthält die Schätzung (`withEstimates`).
- **Auswertung:** Zeitraum beginnt nie vor der ersten Buchung (leere Tage würden den Schnitt drücken).
  Wochen am Rand zählen nur Tage im Zeitraum. Diagramme bewusst schlicht in HTML/CSS (eine Farbe, Zahl
  direkt am Balken, Alkohol zusätzlich schraffiert), keine Bibliothek.
- **Kein automatischer Fokus in Dialogen:** `showModal()` setzt den Fokus sonst ins erste Eingabefeld und
  die Handy-Tastatur verdeckt den Dialog. Jede Dialog-Überschrift hat `tabindex="-1" autofocus`; Fokus aufs
  Feld nur gezielt (neues Produkt mit fehlenden Pflichtfeldern, Mengen-Dialog, Suche).
- **Datum/Uhrzeit-Felder** (`datetime-local`) kennen nur Minuten. `whenFrom()` in `js/app.js`: unverändert →
  genauer Zeitpunkt bleibt; geändert → Sekunden/ms vom Ausgangszeitpunkt. Sonst hätten zwei Buchungen in
  derselben Minute denselben `ts` und würden beim Backup-Import zusammenfallen (Test hat das gefunden).
- **Doppelbuchung vermeiden:** gleicher Code wird 2,5 s nach einem Scan ignoriert, solange er im Bild bleibt.
- Netzwerkfreigabe für die Cloud-Umgebung (blsdb.de) hat der Nutzer abgelehnt; er lädt Dateien selbst hoch.

## Aufbau

| Datei | Inhalt |
|---|---|
| `index.html`, `css/app.css` | Oberfläche (4 Tabs: Scannen, Eintragen, Verlauf, Produkte; Dialoge) |
| `js/app.js` | gesamte UI-Logik: Scan-Ablauf, Formulare, Listen, Kantinen-Dialog, Auswertung, Daten-Dialog |
| `js/calc.js` | reine Rechenfunktionen: `profileFor`, `makeEntry`, `makeMeal`, `totals`, `withEstimates` |
| `js/nutrients.js` | Katalog der 40 Nährwerte (Schlüssel, Name, Einheit, Gruppe, OFF-Feld) |
| `js/refdb.js` | BLS laden, Suche mit Rangfolge (`mode`: shop/dish/all), OFF-Kategorien → BLS |
| `js/db.js` | IndexedDB `korb`: Stores `products`, `entries`, `meta` |
| `js/stats.js` | reine Funktionen der Auswertung: `periodStats`, `rangeFor`, `inRampUp`, Wochen/KW |
| `js/demo.js` | Beispieldaten für die Testphase (`demoEntries`, reproduzierbar) |
| `js/backup.js` | reine Funktionen: Backup bauen/prüfen (`parseBackup`), `planImport`, `toCSV`, Erinnerung |
| `js/off.js` | Open-Food-Facts-API → Produktformat |
| `js/scanner.js` | Kamera + Decodier-Schleife, Prüfziffer |
| `data/bls.json` | BLS kompakt (`keys` + `[code, name, werte[], essbar?]`), ~1,8 MB |
| `tools/gen_bls.py` | erzeugt `data/bls.json` aus `BLS_4_0_Daten_2025_DE.xlsx` (nicht im Repo; blsdb.de/download) |
| `sw.js` | Service Worker, Cache-first. **Bei jeder Änderung an App-Dateien `VERSION` erhöhen** (aktuell v6) |

**Datenmodell (Kurzform)**
- Produkt: `{ id, kind: 'barcode'|'loose'|'meal', name, brand, grams, drainedGrams, edible (0–1),
  per100: {kcal, fat, …}, refId: 'bls:<Code>', alcoholVol, isAlcohol, ignored, portionKcal (meal) }`.
  IDs: Barcode = EAN; ohne Barcode = `loose:bls:<Code>` bzw. `loose:own:<…>`; Favoriten = `meal:<…>`.
- Buchung: `{ type: 'purchase'|'loose'|'meal'|'waste', productId, ts, date (lokal JJJJ-MM-TT), grams,
  snap: {name, edible, per100, refName, …}, n: {kcal, fat, … absolut}, kcal, components?, auto? }`.
  Weggeworfen zählt in Summen negativ (`sign()`).
- Berechnung: `Wert = Gramm × essbarer Anteil × Wert pro 100 g / 100`; Abtropfgewicht ersetzt Packungsgröße.

## Testen

```bash
node tests/unit.mjs                 # Rechnung, BLS, Kantinen-Schätzung, Backup/CSV, Auswertung (ohne Browser)
python3 tests/make_fake_camera.py   # einmalig: Testvideo mit Barcode für die simulierte Kamera
node tests/e2e.js                   # Browser-Test, startet eigenen Server auf Port 8765
```

- Der Browser-Test braucht Playwright mit **vollem Chromium** (`channel: 'chromium'`); die schlanke
  Headless-Shell kann keine simulierte Kamera (`NotSupportedError`).
- Open Food Facts wird im Test per `ctx.route(/openfoodfacts/)` simuliert.
- Lokal ausprobieren: `python3 -m http.server 8000` → http://localhost:8000 (Service Worker nur unter HTTPS).
