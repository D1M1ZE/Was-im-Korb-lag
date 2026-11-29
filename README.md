# Was im Korb lag

Persönliche Web-App (PWA) zum Abnehmen: Statt Mahlzeiten wird der **Einkauf** gescannt.
Was gekauft wurde, gilt als gegessen, nur Weggeworfenes wird abgezogen. Details: [PLAN.md](PLAN.md).

Die Daten bleiben **nur lokal im Browser** (IndexedDB). Der Code ist öffentlich, die Daten nicht.

## Stand

Schritt 1 aus dem Plan ist fertig, Teile von Schritt 2 auch:

- Barcode-Scan mit der Handykamera (ZXing, reines JavaScript, ohne Google-Dienste, läuft also auch auf GrapheneOS)
- Barcode per Hand eintippen (mit Prüfziffer-Kontrolle)
- Bekannte Produkte werden sofort gebucht, mit „Rückgängig“ im Hinweis
- Unbekannte Produkte: Abfrage bei Open Food Facts, Kontrollformular vor dem Speichern;
  fehlen Daten oder gibt es keine Verbindung, werden Name, Gramm und kcal abgefragt
- Multipack-Erkennung (z. B. „4 × 125 g“): einmalige Frage „ganze Packung oder ein Stück“
- Produktliste mit Bearbeiten, Ignorieren, Löschen, Suche
- Felder für Abtropfgewicht, essbaren Anteil, Nährwerte und Alkohol
- Jede Buchung speichert eine Kopie der Werte. Spätere Änderungen am Produkt ändern alte Buchungen nicht
- Verlauf nach Tagen, Buchungen löschbar
- Offline nutzbar (Service Worker), installierbar auf dem Startbildschirm

Als Nächstes: Schnelleingabe ohne Barcode, Kantine-Favoriten, Wegwerfen, Auswertung, Export/Import.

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
| `js/calc.js` | Berechnung kcal/Nährwerte, Snapshot, Multipack-Erkennung |
| `js/off.js` | Open-Food-Facts-Abfrage |
| `js/scanner.js` | Kamera und Scan-Schleife |
| `vendor/zxing.min.js` | [@zxing/library](https://github.com/zxing-js/library) 0.21.3 (MIT), lokal eingebunden |
| `sw.js`, `manifest.webmanifest`, `icons/` | PWA |

Berechnung pro Buchung: `kcal = Gramm × essbarer Anteil × kcal pro 100 g / 100`.
Ist ein Abtropfgewicht eingetragen, wird damit statt mit der Packungsgröße gerechnet.
