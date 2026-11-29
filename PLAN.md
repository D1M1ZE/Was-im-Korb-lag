# was-im-korb-lag – Projektplan

Persönliche Web-App (PWA) zum Abnehmen. Statt jede Mahlzeit einzutragen, wird der **Einkauf** erfasst. Alles, was gekauft wurde, gilt als verzehrt. Nur Weggeworfenes wird abgezogen. Aus den Daten lässt sich nach einigen Wochen berechnen, wie viel und was gegessen wird, und die Daten gehen als Export an Claude für Ernährungstipps.

Nutzer: eine Person, kauft nur für sich ein. Sprache der App: Deutsch.

## Kernidee

- Einkauf zu Hause: Barcodes mit der Handykamera scannen.
- Produktdaten kommen automatisch aus Open Food Facts (Name, Packungsgröße, kcal und Nährwerte pro 100 g).
- Bekannte Produkte werden sofort gebucht, **ohne Rückfrage**. Mehrfaches Scannen = mehrere Packungen.
- Jede Buchung speichert das Datum des Scans (= Kaufdatum).
- Verzehr = Einkäufe minus Weggeworfenes, über die Zeit ausgewertet.

## Funktionen

1. **Scannen:** Barcode scannen, Produkt suchen (lokal zuerst, dann Open Food Facts), buchen.
2. **Eigene Produktliste:** lokal gespeichert. Jedes Produkt ist bearbeitbar (Name, Gramm, kcal, Nährwerte, essbarer Anteil, „ignorieren"). Änderungen gelten nur für **neue** Buchungen, alte bleiben unverändert (Snapshot der Werte pro Buchung).
3. **Unbekannte Produkte:** Wenn Open Food Facts das Produkt nicht kennt oder Daten fehlen, fragt die App einmal nach Name, Gramm und kcal und speichert es. Neue Produkte aus Open Food Facts werden vor dem Speichern zur Kontrolle angezeigt (Datenbank wird von Nutzern gepflegt, kann Fehler enthalten).
4. **Wegwerfen:** Produkt wählen, Restgewicht in Gramm eingeben (vorher gewogen). Die entsprechenden kcal werden abgezogen, dabei gilt auch der essbare Anteil.
5. **Ohne Barcode (Obst, Gemüse, Bäcker, Metzger, lose Ware):** Schnelleingabe aus einer eigenen Liste, z. B. „Banane" + Gramm. Kcal aus Startwerten, editierbar.
6. **Kantine / Restaurant / Lieferdienst:** Eigene Schnelleinträge/Favoriten (z. B. „Kantine Mittag", ca. 700 kcal) mit geschätzten kcal, nachträglich änderbar. Zählen **zusätzlich** zu den Einkäufen. Optional mit Angabe der Gerichte; die App lernt daraus (siehe „Kantine lernt mit").
7. **Ignorieren:** Nicht-Lebensmittel (Spülmittel usw.) und Produkte mit praktisch 0 kcal (Kaffee, Tee, Gewürze, Salz) per Knopf ausblenden. Die App merkt es sich.
8. **Multipacks:** Bei einem Barcode für mehrere Einheiten einmal fragen, ob es eine Packung oder X Stück sind, und merken.
9. **Getränke und Alkohol:** zählen mit. Alkohol wird in der Auswertung getrennt ausgewiesen.
10. **Backup/Export:** Export als CSV/JSON (Datum, Produkt, Gramm, essbarer Anteil, kcal, Nährwerte, Art der Buchung). Zusätzlich Import und eine wöchentliche Erinnerung ans Backup, weil Browserdaten verloren gehen können. Der Export soll sich gut an Claude für Tipps weitergeben lassen.

## Alle Nährwerte (Vitamine, Mineralstoffe)

Nicht nur kcal und Makros, sondern möglichst alle Werte (Vitamine, Mineralstoffe, Jod, Omega-3, Cholesterin)
werden mitberechnet, auf Basis **deutscher Werte**: Bundeslebensmittelschlüssel (BLS) 4.0 des
Max Rubner-Instituts (kostenlos, CC BY 4.0, 7.140 Lebensmittel und Gerichte).

- Ohne Barcode: Lebensmittel aus dem BLS wählen (z. B. „Schwein Kotelett roh“) + Gramm.
- Verpackte Produkte: Packungswerte haben Vorrang, fehlende Werte kommen aus einem verknüpften BLS-Eintrag
  (z. B. Salami → „Salami“). Vorschlag über die Open-Food-Facts-Kategorie.
- Auswertung zeigt, für welchen Anteil der kcal ein Wert bekannt ist.

## Kantine lernt mit

- Standard: „Kantine Mittag“ mit geschätzten kcal, ein Tipp.
- Optional (auch nachträglich): angeben, was es gab, aus Gerichten und Beilagen im BLS mit Portionsgröße.
- Aus den angegebenen Tagen lernt die App ein Profil: Nährwerte pro kcal und ab 3 Angaben auch die
  typische kcal-Zahl. Tage ohne Angabe werden damit geschätzt, auch rückwirkend.
- Idee: einige Wochen lang jeden Tag angeben, danach reicht meist der eine Tipp.

## Berechnung

Pro Buchung: `kcal = Einkaufsgramm × essbarer Anteil × kcal pro 100 g / 100`

- **Essbarer Anteil:** Bei verpackter Ware Standard 100 %. Bei Produkten mit Resten (z. B. Mayonnaise-Flasche) einstellbar, z. B. 95 %.
- **Frische Ware ohne Barcode:** Der Preis und das Gewicht beim Kauf enthalten Schale, Knochen und Kerngehäuse. Nährwerttabellen geben meist kcal pro 100 g **essbarem Anteil** an, daher braucht es den Faktor. Startwerte als Orientierung, jeweils editierbar: Banane ca. 65 %, Hähnchen mit Knochen ca. 60–70 %, Apfel ca. 90 %.
- **Packungsangaben:** Nährwerte beziehen sich auf das Produkt wie verkauft (Nudeln, Reis, Pulver = Trockengewicht).
- **Abtropfgewicht:** Bei Dosen und Gläsern mit Flüssigkeit (Mais, Thunfisch, Gurken) beziehen sich kcal meist auf das Abgetropfte. Eigenes Feld für Abtropfgewicht vorsehen. Bei Tiefkühlfisch zählt die Eisglasur beim Gewicht mit.
- **Weggeworfen:** wird abgezogen (Restgramm × essbarer Anteil × kcal pro 100 g).
- **Kantine u. ä.:** geschätzte kcal werden addiert.

## Auswertung

Zwei Ansichten:

1. **Gesamt:** alles seit dem ersten Scan.
2. **Zeitfenster:** frei wählbar, Standard 28 Tage.

In beiden Ansichten: kcal pro Tag und Woche, Nährwerte (Zucker, Fett, Eiweiß, Salz usw.) pro Woche, Top-Produkte nach kcal (wo lohnt sich ein Tausch), Alkohol getrennt.

Hinweis: Vorräte, die vor dem ersten Scan schon da waren, werden **nicht** extra berücksichtigt. Die Werte pendeln sich mit der Zeit ein, anfangs sind sie etwas zu niedrig.

Nicht im ersten Schritt: Tagesziel, Größe/Gewicht, Wunschtempo. Das kommt später.

## Technik

- **PWA** im Handy-Browser, auf dem Startbildschirm installierbar. Statische Dateien, kein eigener Server.
- **Hosting:** GitHub Pages, öffentliches Repository (nötig für das kostenlose Konto). Der Code ist öffentlich, die Daten liegen **nur lokal auf dem Handy**.
- **Zielgerät:** Android, später eventuell GrapheneOS. Dort gibt es keine Google-Dienste, deshalb **keine** Browser-eigene Barcode-Erkennung (`BarcodeDetector`) und nichts, was von Google Play Services abhängt. Stattdessen eine eigenständige Bibliothek (z. B. ZXing-basiert) für den Scan. Kamera braucht HTTPS (bei GitHub Pages gegeben).
- **Daten:** lokal im Browser, vorzugsweise IndexedDB. Offline nutzbar (Service Worker), nur die Produktsuche braucht Internet.
- **Produktdaten:** Open Food Facts API, kein Google nötig.
- Keine Frameworks nötig, wenn es einfach bleibt. Ein schlanker Aufbau ist bevorzugt.

## Vorschlag für die Reihenfolge

1. Grundgerüst: PWA, lokale Speicherung, Scan, Open-Food-Facts-Abfrage, Buchung.
2. Produktliste mit Bearbeiten, Ignorieren, Multipacks, Snapshot-Werte.
3. Schnelleingabe (ohne Barcode) und Kantine-Favoriten, Wegwerfen.
4. Auswertung (Gesamt und Zeitfenster) und Export/Import mit Backup-Erinnerung.
5. Feinschliff, Test auf dem echten Handy.

## Noch offen / später

- Tagesziel und Körperdaten.
- Optional später: Inventur der Vorräte zur Genauigkeit.
