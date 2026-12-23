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

## Echte Daten – seit 04.12.2026 (WICHTIG)

Der Nutzer verwendet die App seit dem 04.12.2026 im Alltag. Seine Daten liegen nur auf seinem Handy.
Bei jeder Änderung gilt:

- **Nie etwas kaputt machen, was schon gespeichert ist.** Datenbank-Änderungen nur über eine neue
  IndexedDB-Version mit Umbau in `onupgradeneeded` (nie Stores löschen oder Felder umdeuten). Neue Felder
  so einführen, dass alte Buchungen ohne das Feld weiter funktionieren.
- **Backups bleiben lesbar.** `tests/fixtures/backup-2026-12-04.json` ist ein eingefrorenes Backup im
  Format des Startdatums; der Unit-Test spielt es ein, wertet es aus und exportiert es. Diese Datei **nie**
  an neuen Code anpassen. Wenn sich das Backup-Format ändert: `FORMAT` erhöhen, alte Formate weiter lesen,
  eine weitere Datei `backup-<Datum>.json` dazulegen.
- Der Browser-Test „Update von alter Datenbank“ prüft das Update von Version 2. Bei einer neuen
  DB-Version dort einen Test für den Sprung von der vorherigen Version ergänzen.
- Beim Bericht an den Nutzer sagen, wenn eine Änderung gespeicherte Daten betrifft, und vorher zum
  Backup raten.

## Stand (Schritte 1–4 fertig, Schritt 5 – Test auf dem Handy – läuft)

- Scan per Kamera (ZXing) oder Eintippen; bekannte Produkte sofort buchen mit „Rückgängig“.
- Unbekannt → Open Food Facts → Kontrollformular; offline/fehlende Daten → Name, Gramm, kcal abfragen.
- Multipack-Frage, Produktliste (bearbeiten, ignorieren, löschen), Snapshot der Werte pro Buchung.
- Tab „Eintragen“: **Ohne Barcode** (BLS-Suche + Gramm + essbarer Anteil), **Auswärts** (Favoriten,
  optional Gerichte angeben, lernt mit), **Weggeworfen** (Restgewicht).
- Oben rechts **Ø kcal/Tag der letzten 28 Tage** (statt „heute“), `*` = Anlaufphase, antippen = Auswertung.
- **Vorrat:** Produkt-Feld `spreadDays` („reicht etwa N Tage“), Buchung merkt es in `snap.spreadDays`,
  an der Buchung änderbar. `spreadEntries()` (js/stats.js) verteilt kcal/Nährwerte in Auswertung, Ø oben
  und Zusammenfassung; Teile tragen `part`/`parts`/`spreadFrom`, Tage nach heute zählen nicht. Verlauf und
  CSV bleiben roh. Weggeworfenes von einem laufenden Vorrat wird auf dessen Resttage verteilt. Top-Produkte
  zeigen „Vorrat vom TT.MM.“ (`howBought`), wenn der Kauf vor dem Zeitraum lag. Vorrat am Produkt ändern →
  Rückfrage, ob es auch für den letzten Einkauf gilt.
- **Produkte-Tab = nur eigene Produkte.** Suche dort zeigt immer zusätzlich „„…“ ohne Barcode eintragen“
  (springt mit Suchwort zu Eintragen → Ohne Barcode, `goLoose(q)` in ui.js); ebenso ein Link im Scan-Tab.
  Ladennamen, die der BLS anders nennt (Salatgurke, Rispentomate, Kaiserbrötchen …), stehen in `SYNONYMS`
  (js/refdb.js) – bei Rückmeldungen „nicht gefunden“ dort ergänzen.
- **Frischetheke/Waage** (Wunsch vom 23.12.2026): Barcodes mit Präfix 2 (EAN-13/EAN-8, `isInStoreCode` in scan.js)
  enthalten Preis/Gewicht. Sorte = erste 7 Ziffern (`storeKey`); `findStoreProduct` findet ein gespeichertes
  Produkt mit derselben Sorte. Unbekannt → Rückfrage „Als Thekenprodukt speichern“ (Produkt mit `variableWeight`,
  id = erster Code) oder „Ohne Barcode“. Produkte mit wechselndem Gewicht (`isVariableWeight` in calc.js: Flag
  oder Theken-Code) fragen beim Scan nach dem Gewicht (`bookScanned` in booking.js, vorbelegt mit dem letzten
  Mal); `makeEntry` nimmt dann `grams`, `recalcEntry` behält das Gewicht der Buchung. Häkchen im Produktformular.
- **Erklär-Knöpfe „?“** (`js/help.js`, Texte in `HELP`): Element mit `data-help="<Schlüssel>"` (statisch in
  index.html als `<span class="help" role="button">`, kein `<button>` wegen `<label>`; dynamisch `helpBtn(key)`),
  ein Klick-Handler (Capture) öffnet `#help-dialog`. Bei neuen Kennzahlen/Feldern Erklärung ergänzen.
  `ask()` kann `cancel: null` (nur ein Knopf); Zurück-Taste liefert dort `null` (nicht `false`).
- **Eier** (Packung nennt Stück, keine Nährwerte, Eier sind von der Nährwert-Pflicht ausgenommen):
  Eier-Hilfe im Produktformular (`looksLikeEggs`: OFF-Kategorie eggs, Referenz Hühnerei roh oder Name
  „Eier“). Anzahl (aus „10 Stück“) × Größe S/M/L/XL (50/58/68/76 g mit Schale) → Packung in g, Referenz
  `bls:E111100`, 88 % essbar. Produkt merkt `eggCount`/`eggSize` (optional). Allgemein: Neues Produkt
  ohne eigene kcal übernimmt den essbaren Anteil der BLS-Referenz. OFF-Mengen mit anderer Einheit als
  g/kg/ml/l/cl werden nicht mehr als Gramm gelesen.
- **Plausibilität** (`plausibility` in calc.js): Makros + Ballaststoffe + Salz > 100 g, Zucker > KH,
  gesättigte > Fett, kcal weicht > 25 % von 9·Fett + 4·KH + 4·Eiweiß + 2·Ballaststoffe + 7·Alkohol ab
  (nur wenn Fett, KH und Eiweiß alle da sind; erkennt kJ statt kcal). Hinweis im Produktformular,
  Rückfrage beim Speichern. Anlass: OFF-Daten der Milchbrötchen (kcal aus kJ, 134,5 g KH).
- **Produkt bearbeiten → bisherige Buchungen neu berechnen?** (`recalcEntry` in calc.js, `offerRecalc` in
  product-form.js). Einkauf: Packungsgröße, Anteil, Vorrat vom Produkt; ohne Barcode/weggeworfen: Gramm und
  Anteil bleiben. Kennung, Zeitpunkt, Nummer bleiben. Ersetzt „Vorrat für letzten Einkauf“. Anlass: Nutzer
  hat zum Korrigieren gelöscht und neu gescannt → doppelte Buchung.
- **Produkte zum Prüfen** (`productChecks` in calc.js, Produkte-Tab): Hinweis oben „N Produkte zum Prüfen“,
  Markierung „prüfen“ mit Grund: unmögliche Nährwerte, Barcode-Produkt ohne BLS-Verknüpfung (Vitamine fehlen),
  am selben Tag mehrfach gekauft mit verschiedenen kcal (vermutlich doppelt). Anlass: Backup vom 17.12.2026
  (Milchbrötchen weiter doppelt und mit 134,5 g KH; 13 Produkte ohne Verknüpfung). Suche trennt Wörter auch an
  `-` und `/` („Pflaumen-Tomaten“); Synonyme Pflaumen-/Mini-/Snacktomaten, Mayo; Kategorien Sojasauce, vegane Mayo.
- **Verlauf mit mehr Kontrolle** (Wunsch vom 22.12.2026): Suche über alle Buchungen (`#history-search`),
  Ansicht „Nach Tag“ / „Nach Produkt“ (`groupByProduct`: N× gekauft, weggeworfen, kcal, zuletzt), Produkt antippen →
  nur dessen Buchungen mit Kasten „Produkt bearbeiten“ / „Alle Buchungen zeigen“. Zustand in `hfilter` (ui.js),
  Sprung von außen mit `goHistory(productId)` (Produktformular: „N Buchungen anzeigen“). Buchung-Dialog:
  „Produkt bearbeiten“, „Nochmal buchen“ (Kopie mit neuer uid, +1 s, mit Rückgängig), „Alle Buchungen davon“.
- **Vorschläge genauer:** Füllwörter (in, mit, und …) zählen in der Suche nicht; allgemeine Kategorien
  (`GENERIC_CATEGORIES`: Brot, Wurst, Käse) nehmen den Namenstreffer, wenn er in derselben BLS-Hauptgruppe liegt
  (`categoryMatch` in refdb.js, `categoryRef` in product-form.js). Pizza bewusst nicht. Schweinenacken → Kammsteak.
- **Vorrat ist freiwillig.** Der Nutzer will damit nicht arbeiten (kauft nach, wenn leer; der Schnitt über
  Wochen gleicht das aus). Nicht weiter darauf drängen.
- **Referenz-Vorschlag:** Kategorie zuerst (`OFF_CATEGORIES`, im Dezember 2026 um Brot, Würstchen, Tomaten,
  Soja, Fertiggerichte ergänzt); kennt die App die Kategorie nicht, Vorschlag über den Namen (nur Knopf).
  Suche wertet längere Trefferwörter höher (`cappuccino` vor `schoko`).
- **Gewicht:** Store `weights` (`{date, kg, ts}`, ein Wert pro Tag, IndexedDB-Version 2). Karte in der
  Auswertung: letzter Wert, Trend (Regressionsgerade, `weightTrend`), SVG-Kurve, Liste. Geschätzter
  Verbrauch (`energyEstimate`) = Ø gegessen − Steigung × 7700, erst nach Anlaufphase und ab 21 Tagen Abstand.
- **Richtwerte** (`js/recommend.js`, DGE 25–50 J., gerundet), Auswahl Frauen/Männer in `meta.sex`.
  Bewertung rechnet bei „erfasst“ < 100 % hoch, unter 50 % „zu wenig Daten“. Karte „Im Vergleich zu
  Empfehlungen“ und Spalte in „Alle Nährwerte“.
- **Zusammenfassung für Claude** (`js/summary.js`, Markdown): Bitte um Tipps, Kennzahlen, Wochen, Gewicht,
  Top 15, Alkohol, Auswärts, Nährstoff-Tabelle, Grenzen. Kopieren / Teilen / als `.md`.
- **Später nachsehen:** offline gescannte Barcodes in `meta.pending` (`[{code, ts}]`), Hinweis im Scan-Tab,
  gebucht mit Scan-Zeitpunkt (`openProductForm(..., { bookAt })`).
- Tab „Verlauf“ mit Bereichen **Buchungen** (Standard, letzte 30 Tage + „Ältere anzeigen“; Löschen
  immer mit „Rückgängig“ über `removeEntry` in booking.js; jede Buchung antippen → Datum/Uhrzeit, Gramm,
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
- Neue Version des Service Workers wartet (kein `skipWaiting` beim Installieren); Toast „Neue Version
  verfügbar – Aktualisieren“ bzw. Knopf im Daten-Dialog schickt `skipWaiting`, danach lädt die Seite neu.
  Beim Zurückkehren in die App `reg.update()`.
- Eingaben, die formal gültig sind, aber nicht passen (0 g, leere kcal): `complain(input, text)` in ui.js
  zeigt die Meldung am Feld (sonst brach die App still ab).
- **Android-App** (`android/`, seit 09.12.2026): kleine Hülle (WebView), lädt die Web-App von
  `https://d1m1ze.github.io/Was-im-Korb-lag/`; Updates kommen weiter über GitHub Pages + Service Worker, die
  APK muss dafür nicht neu installiert werden. Die Hülle erledigt Kamera-Erlaubnis, Dateiauswahl, Zurück-Taste
  (schließt offenen Dialog) und stellt `window.KorbAndroid` bereit (`saveFile` mit Speicherort-Auswahl →
  `window.korbAndroidSaved(ok)`, `shareFile`, `shareText`, `copyText`, `version`); `js/data-dialog.js` nutzt
  das, wenn vorhanden (Browser-Test 14 simuliert es). Gebaut ohne Gradle mit `android/build.sh` (Ubuntu-Pakete,
  gegen Android 6 kompiliert, darum nur APIs bis 23 bzw. alte Formen wie `shouldOverrideUrlLoading(String)`).
  **Signierschlüssel liegt nicht im Repo** (öffentlich); der Nutzer hat ihn bekommen. Neue APK nur mit
  demselben Schlüssel über die alte installierbar – sonst deinstallieren, und dabei gehen die Daten der App
  verloren (vorher Backup!). Die Daten der App sind vom Browser getrennt: Umzug per Backup.
  **Download:** `download/korb.apk` liegt im Repo (build.sh kopiert sie dorthin) und ist über GitHub Pages
  unter `https://d1m1ze.github.io/Was-im-Korb-lag/download/korb.apk` erreichbar; im Android-Browser zeigt der
  Daten-Dialog den Link (`#dd-apk`). Der Service Worker lässt `.apk` aus. GitHub-Releases kann diese
  Cloud-Umgebung nicht anlegen (403). Neue APK-Version: `versionCode`/`versionName` im Manifest erhöhen.
- Eigener Rückfrage-Dialog `ask()` (js/ui.js) statt `confirm()`. Toasts wandern in den obersten offenen
  Dialog, sonst wären sie dahinter nicht antippbar.

## Nächste Schritte

1. **Schritt 5 – Feinschliff, Test auf dem echten Handy.** Erste Rückmeldungen (Kantine „unsichtbar“ im
   Verlauf, Buchungen nicht änderbar, Tastatur springt auf, Testwerkzeuge fehlen) sind umgesetzt, ebenso
   die Verbesserungsliste aus der Durchsicht (Gewicht, Vorrat, Richtwerte, Zusammenfassung, Aufteilung)
   und die zweite Durchsicht (Vorrat + Wegwerfen, feste Buchungs-Kennung fürs Backup, Frischetheke,
   Rückgängig überall, Meldungen statt stillem Abbruch, Verlauf in 30-Tage-Schritten, eigener Daten-Cache).
   Auf dem Handy prüfen: Update-Ablauf (einmalig App ganz schließen, weil die alte Version noch sofort
   umschaltet), Kopieren/Teilen der Zusammenfassung, Gewicht-Dialog.
2. Änderungen jeweils per PR nach `main` bringen (GitHub Pages zeigt `main`).
3. Später (laut Plan): Tagesziel und Wunschtempo (der geschätzte Verbrauch ist dafür die Grundlage);
   optional Vorrats-Inventur.

## Offene Punkte / bekannte Grenzen

- **Ungetestet:** echte Open-Food-Facts-Abfrage (aus der Cloud-Umgebung nicht erreichbar, in Tests
  simuliert), Zuordnung OFF-Kategorien → BLS-Codes mit echten Daten, echtes Handy/Kamera.
- BLS hat **kein Selen** und keinen Abfallanteil (siehe unten). Jod fehlt bei ~900 Einträgen.
- Portionsgrößen bei Kantinen-Gerichten sind Schätzwerte (Heuristik `defaultGrams` in `js/meal-dialog.js`).
- DGE-Richtwerte in `js/recommend.js` sind aus dem Gedächtnis gerundet übernommen, nicht gegen die
  aktuelle DGE-Tabelle geprüft (Netz ist in der Cloud-Umgebung gesperrt). Bei Gelegenheit abgleichen.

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
  eigenen Produkten über den Namen. Bei OFF-Produkten wird über den Namen **nie automatisch** verknüpft
  (sonst „Ritter Sport Vollmilch“ → Vollmilch), nur als Vorschlag-Knopf, wenn die Kategorie unbekannt ist.
- **Essbarer Anteil:** BLS-Werte gelten pro 100 g essbaren Anteil, ohne Abfallangabe. Startwerte für rohe
  Ware per Stichwort-Tabelle `EDIBLE` in `tools/gen_bls.py` (Banane 64 %, Kotelett 80 %, Ei 88 % …).
- **Snapshot-Prinzip:** Jede Buchung speichert die verwendeten Werte (`snap`, `n`). Spätere Änderungen am
  Produkt wirken nur auf neue Buchungen.
- **Kantine lernt mit (Idee des Nutzers):** Mahlzeit optional mit Bestandteilen (BLS-Gerichte + Gramm),
  auch nachträglich. Für Mahlzeiten ohne Angabe schätzt `withEstimates()` (js/calc.js) die Nährwerte
  pro kcal aus den angegebenen Gerichten; ab `LEARN_MIN` = 3 Angaben auch die kcal (nur wenn `auto`,
  d. h. kcal nicht von Hand geändert). Dynamisch berechnet, wirkt rückwirkend; gespeichert wird nichts davon.
- **Aufteilung ohne Build:** ES-Module mit gegenseitigen Importen (z. B. scan ↔ product-form) sind ok,
  solange auf oberster Ebene nur Funktionen referenziert und nicht aufgerufen werden. `ui.js` importiert
  keine Ansicht; Neuzeichnen läuft über `hooks.refresh`.
- **Async-Zeichnen:** erst alle Daten laden, dann `replaceChildren()` und synchron zeichnen (sonst
  doppelte Inhalte bei schnellem Neuzeichnen, siehe `renderSeq` in stats-view.js).
- **Backup-Import führt zusammen statt zu ersetzen** (sicherer, nichts geht verloren). Buchung gilt als
  vorhanden bei gleichem `ts|type|productId` – absichtlich ohne kcal, damit nachträglich ergänzte
  Kantinen-Mahlzeiten nicht doppelt kommen. Produkte: neueres `updatedAt` gewinnt; unveränderte
  Standard-Favoriten (`seeded`, `createdAt === updatedAt`) verlieren gegen das Backup (Handywechsel).
  Seit IndexedDB-Version 3 hat jede Buchung eine feste Kennung `uid` (alte bekommen sie beim Update);
  erkannt wird zuerst daran, sonst am alten Schlüssel – so doppelt nichts, wenn die Uhrzeit geändert
  wurde. Gelöschte uids stehen in meta `deleted` (nicht bei Beispieldaten) und kommen beim Einspielen
  nicht zurück; die Liste wird zusammengeführt (nur uids, die es hier nicht gibt).
  `lastBackup`/`backupNag` gehören zum Gerät und werden nicht mitgesichert. Gewicht (`weights`, seit
  Dezember 2026 im Backup, Format bleibt 1): fehlende Tage kommen dazu, bei gleichem Tag gewinnt neueres `ts`.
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
| `js/app.js` | Start, Navigation (`nav` in ui.js), `refresh()`, Ø oben, Service-Worker-Update |
| `js/ui.js` | gemeinsame Bausteine ohne Abhängigkeiten: `$`, `fmt`, `toast`, `li`, `ask`, `nav`, `hooks.refresh` |
| `js/scan.js`, `js/booking.js` | Kamera, `handleCode`, „Später nachsehen“; `bookPurchase/Loose/Waste`, `saveEntry` |
| `js/product-form.js`, `js/ref-picker.js`, `js/amount.js` | Produktformular, BLS-Suche (`pickRef`), Mengen-Dialog |
| `js/add-view.js`, `js/meal-dialog.js` | Tab „Eintragen“; Kantinen-Dialog |
| `js/history-view.js`, `js/products-view.js` | Buchungen + Bearbeiten-Dialog; Produktliste |
| `js/stats-view.js`, `js/weight.js` | Auswertung (Karten, Diagramme, Empfehlungen, Gewicht); Gewicht-Dialog |
| `js/data-dialog.js` | Daten-Dialog: Backup, Import, CSV, Zusammenfassung, Testwerkzeuge |
| `js/recommend.js`, `js/summary.js` | reine Funktionen: DGE-Richtwerte/Bewertung; Text für Claude |
| `js/calc.js` | reine Rechenfunktionen: `profileFor`, `makeEntry`, `makeMeal`, `totals`, `withEstimates` |
| `js/nutrients.js` | Katalog der 40 Nährwerte (Schlüssel, Name, Einheit, Gruppe, OFF-Feld) |
| `js/refdb.js` | BLS laden, Suche mit Rangfolge (`mode`: shop/dish/all), OFF-Kategorien → BLS |
| `js/db.js` | IndexedDB `korb` (Version 3): Stores `products`, `entries`, `meta`, `weights`; Löschen merkt `deleted` |
| `js/stats.js` | reine Funktionen: `periodStats`, `rangeFor`, `inRampUp`, Wochen/KW, `spreadEntries`, `weightTrend`, `energyEstimate` |
| `js/demo.js` | Beispieldaten für die Testphase (`demoEntries`, reproduzierbar) |
| `js/backup.js` | reine Funktionen: Backup bauen/prüfen (`parseBackup`), `planImport`, `toCSV`, Erinnerung |
| `js/off.js` | Open-Food-Facts-API → Produktformat |
| `js/scanner.js` | Kamera + Decodier-Schleife, Prüfziffer |
| `data/bls.json` | BLS kompakt (`keys` + `[code, name, werte[], essbar?]`), ~1,8 MB |
| `tools/gen_bls.py` | erzeugt `data/bls.json` aus `BLS_4_0_Daten_2025_DE.xlsx` (nicht im Repo; blsdb.de/download) |
| `android/` | Android-Hülle (WebView, `MainActivity.java`, `ShareProvider.java`, `build.sh`) |
| `sw.js` | Service Worker, Cache-first (nur eigener Cache). **Nach jeder Änderung an App-Dateien `node tools/sw-version.mjs --write`** (Fingerabdruck `HASH`, erhöht `VERSION`); der Unit-Test prüft das und ob jede `js/*.js` in `FILES` steht. `data/bls.json` steht in `DATA_FILES` und liegt im eigenen Speicher `korb-data-<DATA_HASH>`, wird also nur bei Änderung neu geladen |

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
node tests/unit.mjs                 # Rechnung, BLS, Kantine, Backup/CSV, Auswertung, Vorrat, Gewicht, Richtwerte, sw.js
python3 tests/make_fake_camera.py   # einmalig: Testvideo mit Barcode für die simulierte Kamera
node tests/e2e.js                   # Browser-Test, startet eigenen Server auf Port 8765
```

- Der Browser-Test braucht Playwright mit **vollem Chromium** (`channel: 'chromium'`); die schlanke
  Headless-Shell kann keine simulierte Kamera (`NotSupportedError`).
- Open Food Facts wird im Test per `ctx.route(/openfoodfacts/)` simuliert (offline: `route.abort`).
- Service-Worker-Update wird unter `http://localhost:8765/?sw=1` getestet; der Testserver hängt dafür
  `swExtra` an `sw.js` an. Rückfragen der App: Helfer `askOk(page)` statt `page.on('dialog')`.
- Lokal ausprobieren: `python3 -m http.server 8000` → http://localhost:8000 (Service Worker nur unter HTTPS).
