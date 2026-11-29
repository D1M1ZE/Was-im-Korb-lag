# Was im Korb lag

Persönliche Web-App (PWA) zum Abnehmen: Statt Mahlzeiten wird der **Einkauf** gescannt.
Was gekauft wurde, gilt als gegessen, nur Weggeworfenes wird abgezogen. Details: [PLAN.md](PLAN.md).

Die Daten bleiben **nur lokal im Browser** (IndexedDB). Der Code ist öffentlich, die Daten nicht.

## Stand

Schritte 1–3 aus dem Plan sind fertig:

- **Scannen:** Barcode per Kamera (ZXing, ohne Google-Dienste, läuft auch auf GrapheneOS) oder eintippen.
  Bekannte Produkte werden sofort gebucht, mit „Rückgängig“.
- **Unbekannte Produkte:** Abfrage bei Open Food Facts mit Kontrollformular; fehlen Daten oder gibt es
  keine Verbindung, werden Name, Gramm und kcal abgefragt. Multipacks werden erkannt.
- **Ohne Barcode** (Obst, Gemüse, Metzger, Bäcker): aus 181 Lebensmitteln wählen, Gramm eingeben.
  Der essbare Anteil (Knochen, Schale) ist vorbelegt und änderbar. Benutzte Einträge landen unter „Meine“.
  Was fehlt, findet sich in der kompletten USDA-Datenbank (englisch, ~8.800 Einträge).
- **Auswärts:** Favoriten wie „Kantine Mittag“ mit geschätzten kcal, nachträglich änderbar.
- **Weggeworfen:** Restgewicht eingeben, wird mit den Werten des letzten Kaufs abgezogen.
- **Alle Nährwerte:** Neben kcal und Makros auch Vitamine (A, D, E, K, C, B-Gruppe, Folat), Mineralstoffe
  (Calcium, Eisen, Magnesium, Zink, Selen, …), Fettsäuren und Cholesterin.
- **Produktliste** mit Bearbeiten, Ignorieren, Löschen. Jede Buchung speichert eine Kopie der Werte.
- **Verlauf** nach Tagen und Nährwert-Übersicht (7 Tage, 28 Tage, gesamt) als Durchschnitt pro Tag.
- Offline nutzbar, installierbar auf dem Startbildschirm.

Als Nächstes: Auswertung (Top-Produkte, Wochenansicht, Alkohol getrennt), Export/Import mit Backup-Erinnerung.

## Woher die Vitamine kommen

Auf Packungen stehen meist nur kcal, Fett, Kohlenhydrate, Zucker, Eiweiß und Salz. Beim Metzger oder
Bäcker gibt es gar nichts. Deshalb gibt es **Referenz-Lebensmittel** mit vollständigen Nährwerten:

- **Ohne Barcode** („Schweinekotelett mit Knochen, 500 g“): alle Werte kommen aus der Referenz.
- **Verpackte Produkte** (z. B. Salami): Die Werte von der Packung haben Vorrang, die fehlenden
  Vitamine und Mineralstoffe kommen aus der verknüpften Referenz („Salami“). Bei Produkten aus
  Open Food Facts wird die Referenz über die Kategorie vorgeschlagen, sonst über den Namen.
  Sie lässt sich im Produktformular jederzeit ändern oder entfernen.
- Jeder Wert lässt sich im Produktformular unter „Alle weiteren Werte“ auch selbst eintragen.

Quelle: USDA National Nutrient Database for Standard Reference, Release 28 (US-Landwirtschaftsministerium,
gemeinfrei). Es sind US-Werte; für Grundlebensmittel wie Fleisch, Obst, Gemüse und Käse passen sie gut.
Anpassungen für Deutschland: Kohlenhydrate ohne Ballaststoffe (EU-Schreibweise), Folat ohne die in den USA
übliche Anreicherung von Mehl, Milch ohne zugesetzte Vitamine. Bei Brot und Brötchen können Eisen und
B-Vitamine etwas zu hoch sein (US-Mehl ist angereichert). Jod fehlt in der Datenbank.

In der Nährwert-Übersicht zeigt „erfasst X %“, für welchen Anteil der kcal ein Wert bekannt ist
(z. B. hat die Kantine nur kcal).

## Auf GitHub Pages veröffentlichen

1. Auf GitHub im Repository: **Settings → Pages**
2. Bei „Build and deployment“: Source **Deploy from a branch**, Branch **main**, Ordner **/ (root)**
3. Nach ein bis zwei Minuten ist die App unter `https://<benutzername>.github.io/<repo>/` erreichbar
4. Auf dem Handy in Chrome/Vanadium öffnen, Menü → **Zum Startbildschirm hinzufügen**

Nach Änderungen an Dateien in `sw.js` die `VERSION` erhöhen, sonst lädt das Handy weiter die alte Version aus dem Cache.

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
| `js/calc.js` | Berechnung kcal/Nährwerte, Snapshot, Summen, Multipack-Erkennung |
| `js/nutrients.js` | Katalog aller Nährwerte (Namen, Einheiten, Open-Food-Facts-Felder) |
| `js/foods.js` | 181 Referenz-Lebensmittel (erzeugt von `tools/gen_foods.py`) |
| `js/refdb.js` | Suche in den Referenzen, USDA-Datenbank, Kategorie-Vorschläge |
| `data/sr28.json` | komplette USDA-SR28-Datenbank (wird erst bei Bedarf geladen) |
| `js/off.js` | Open-Food-Facts-Abfrage |
| `js/scanner.js` | Kamera und Scan-Schleife |
| `vendor/zxing.min.js` | [@zxing/library](https://github.com/zxing-js/library) 0.21.3 (MIT), lokal eingebunden |
| `sw.js`, `manifest.webmanifest`, `icons/` | PWA |

Berechnung pro Buchung: `Wert = Gramm × essbarer Anteil × Wert pro 100 g / 100` (für kcal und jeden Nährwert).
Ist ein Abtropfgewicht eingetragen, wird damit statt mit der Packungsgröße gerechnet.
