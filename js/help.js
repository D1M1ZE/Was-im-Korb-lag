// Erklärungen hinter den „?“-Knöpfen. Ein Knopf ist ein Element mit data-help="<Schlüssel>";
// statisch in index.html oder per helpBtn() erzeugt. Antippen öffnet #help-dialog.

import { $, el } from './ui.js';

export const HELP = {
  // ------------------------------------------------------------ Auswertung
  avg: ['Ø pro Tag', `So rechnet die App:
Alles, was du im Zeitraum gekauft hast (Einkauf, ohne Barcode, auswärts), minus Weggeworfenes – geteilt durch die Zahl der Tage.

Beispiel: 28 Tage, zusammen 50.000 kcal → 50.000 ÷ 28 ≈ 1.790 kcal pro Tag.

Die Idee: Was du kaufst, isst du auch – nur eben nicht am Einkaufstag, sondern über die Tage verteilt. Deshalb ist der Schnitt über mehrere Wochen genau, einzelne Tage aber nicht.

Der Zeitraum beginnt nie vor deiner ersten Buchung, sonst würden leere Tage den Schnitt drücken.

Die Zahl oben rechts ist derselbe Schnitt für die letzten 28 Tage.`],
  avgNoAlc: ['Ø ohne Alkohol', `Wie „Ø pro Tag“, aber ohne die kcal aus alkoholischen Getränken (Bier, Wein …).

So siehst du, wie viel vom Essen kommt und wie viel vom Trinken. Welche Getränke zählen, steht im Produkt: „Alkoholisches Getränk“.`],
  kinds: ['Zusammensetzung', `Woher die kcal im Zeitraum kommen:
• Einkauf: gescannte Produkte
• ohne Barcode: Obst, Gemüse, Brötchen, Theke … von Hand eingetragen
• auswärts: Kantine, Restaurant (geschätzt)
• weggeworfen: wird abgezogen`],
  week: ['kcal pro Woche', `Pro Kalenderwoche: alle kcal dieser Woche geteilt durch ihre Tage.

Wochen sind aussagekräftiger als einzelne Tage, weil sich Einkaufstage und Tage ohne Einkauf ausgleichen. Wochen am Rand des Zeitraums zählen nur die Tage, die im Zeitraum liegen (steht dann in Klammern, z. B. „3 T.“).`],
  day: ['kcal pro Tag', `Jede Säule ist ein Tag: was an diesem Tag gebucht wurde.

Einkaufstage sind hoch, weil der Einkauf für mehrere Tage reicht – das ist normal und kein Fehler. Die Linie zeigt den Durchschnitt. Für die Bewertung lieber die Wochen ansehen.`],
  topProducts: ['Top-Produkte', `Die Produkte, die im Zeitraum die meisten kcal gebracht haben (Weggeworfenes ist schon abgezogen).

Hier lohnt sich ein Tausch am meisten: 100 kcal weniger bei einem Produkt, das du oft kaufst, bringt mehr als bei einem seltenen.

„Vorrat vom …“: Der Kauf war vor dem Zeitraum, wird aber (als Vorrat) noch hier mitgezählt.`],
  alcohol: ['Alkohol', `kcal aus Getränken: alle Produkte mit Haken „Alkoholisches Getränk“.

Reiner Alkohol in Gramm = Milliliter × Volumenprozent × 0,8 (so schwer ist Alkohol).
Beispiel: Bier 0,5 l mit 5 % → 500 × 0,05 × 0,8 = 20 g.

Zum Vergleich: Gesundheitsbehörden raten zu möglichst wenig; als risikoarm gelten oft höchstens etwa 10–12 g pro Tag, nicht jeden Tag.`],
  nutrWeek: ['Nährwerte pro Woche', `Wie „kcal pro Woche“, nur für einen Nährwert deiner Wahl (Eiweiß, Fett, Zucker …): Summe der Woche geteilt durch ihre Tage.`],
  recommend: ['Im Vergleich zu Empfehlungen', `Dein Durchschnitt pro Tag neben den Richtwerten der Deutschen Gesellschaft für Ernährung (DGE) für Erwachsene von 25 bis 50 Jahren.

• Balken voll = Richtwert erreicht
• „zu wenig“ / „zu viel“ = deutlich darunter bzw. darüber

„erfasst 80 %“ heißt: Nur für 80 % deiner kcal ist dieser Wert bekannt (z. B. fehlen bei Kantinen-Essen Vitamine). Dann rechnet die App hoch. Unter 50 % bewertet sie gar nicht, weil das zu ungenau wäre.

Die Richtwerte sind gerundet und ersetzen keine Beratung.`],
  coverage: ['„erfasst“', `Für wie viel Prozent deiner kcal dieser Nährwert bekannt ist.

Beispiel: Vitamin C „erfasst 70 %“ – bei 30 % der kcal weiß die App nicht, wie viel Vitamin C drin war (z. B. Produkte ohne Verknüpfung, Kantine ohne Angabe). Der echte Wert ist also eher höher als angezeigt.

Besser wird es, wenn Produkte mit einem Eintrag aus dem Lebensmittel-Verzeichnis verknüpft sind (im Produkt „Referenz wählen“).`],
  weight: ['Gewicht und Trend', `Trend: Die App legt eine gerade Linie durch alle Messungen im Zeitraum (gestrichelt). Ihre Steigung ist der Trend in kg pro Woche. Einzelne Ausreißer (Wasser, Salz, Tageszeit) fallen so weniger ins Gewicht.

Tipp: Immer unter gleichen Bedingungen wiegen, z. B. morgens nach dem Aufstehen.`],
  energy: ['Geschätzter Verbrauch', `Aus Essen und Gewicht schätzt die App, wie viel du am Tag verbrauchst:

Verbrauch = Ø gegessen − Gewichtsänderung pro Tag × 7.700 kcal

(1 kg Körperfett ≈ 7.700 kcal.)

Beispiel: Du isst 2.000 kcal am Tag und nimmst 0,5 kg pro Woche ab (≈ 0,07 kg pro Tag). 0,07 × 7.700 ≈ 550 kcal fehlen dir jeden Tag → Verbrauch ≈ 2.550 kcal.

Die Schätzung startet erst nach den ersten 14 Tagen und wenn zwischen zwei Messungen mindestens 21 Tage liegen. Sie wird mit jeder Woche genauer.`],
  rampUp: ['Anlaufphase', `In den ersten 14 Tagen nach deiner ersten Buchung isst du noch von Vorräten, die die App nicht kennt (was schon im Schrank war). Deshalb sind die Werte am Anfang zu niedrig.`],

  // ------------------------------------------------------------ Produkt
  snapshot: ['Ändern und neu berechnen', `Jede Buchung merkt sich die Werte von damals (Gewicht, kcal, Nährwerte). Änderst du später das Produkt, bleiben alte Buchungen erst mal, wie sie waren.

Darum fragt die App nach dem Speichern: „Neu berechnen?“
• Neu berechnen: alle bisherigen Buchungen dieses Produkts bekommen die neuen Werte (gut bei Tippfehlern).
• Nur künftige: alte Buchungen bleiben (gut, wenn sich das Rezept geändert hat).`],
  pack: ['Packung (g / ml)', `Wie viel in der Packung ist, laut Etikett. Beim Scannen gilt die ganze Packung als gegessen.

kcal der Buchung = Packung × kcal pro 100 g ÷ 100
Beispiel: 400 g Pizza mit 250 kcal/100 g → 1.000 kcal.

Bei Getränken: ml wie g behandeln (1 l ≈ 1.000 g).`],
  drained: ['Abtropfgewicht', `Nur für Dosen und Gläser mit Flüssigkeit (Mais, Gurken, Thunfisch …). Steht auf dem Etikett.

Ist es eingetragen, rechnet die App damit statt mit der Packungsgröße – das Wasser isst du ja nicht.`],
  edible: ['Essbarer Anteil', `Wie viel vom Gewicht du wirklich isst.

Beispiele: Banane 64 % (Schale), Ei 88 % (Schale), Kotelett 80 % (Knochen). Bei verpackten Produkten meist 100 %.

Gerechnet wird: Gramm × essbarer Anteil × Wert pro 100 g ÷ 100
Beispiel: 1 kg Bananen × 64 % = 640 g essbar → mit 93 kcal/100 g ≈ 595 kcal.`],
  spread: ['Vorrat', `Freiwillig. Für Sachen, die viel länger reichen als ein Einkauf, z. B. ein großer Sack Reis.

„reicht etwa 30 Tage“ → die Auswertung verteilt die kcal auf 30 Tage statt alles am Kauftag.

Du brauchst das nicht: Über mehrere Wochen gleicht sich das auch so aus.`],
  ref: ['Vitamine & Mineralstoffe aus …', `Auf der Packung stehen nur kcal, Fett, Kohlenhydrate, Zucker, Eiweiß und Salz. Vitamine und Mineralstoffe fehlen.

Die holt die App aus einem verknüpften Eintrag im Bundeslebensmittelschlüssel (BLS, deutsches Lebensmittel-Verzeichnis).

Wichtig: Die Werte von der Packung gewinnen immer. Aus dem Verzeichnis kommt nur, was auf der Packung fehlt.

Beispiel Laugengebäck: Ist es mit „Roggenmischbrot“ verknüpft, stimmen kcal, Fett usw. trotzdem (von der Packung). Nur Vitamine und Mineralstoffe kommen vom Roggenbrot statt vom Laugengebäck – also etwas daneben. Besser: im Produkt „Referenz wählen“ und „Laugengebäck“ suchen.

Grau angezeigte Zahlen im Formular sind die ergänzten Werte.`],
  variable: ['Gewicht jedes Mal anders', `Für Fleisch, Käse oder Wurst von der Frischetheke: Jede Packung wiegt anders.

Mit Haken fragt die App beim Scannen nach dem Gewicht vom Etikett (vorbelegt mit dem letzten Mal) und rechnet damit.

Theken-Barcodes beginnen mit 2. Darin steckt auch Preis oder Gewicht, deshalb ist der Code jedes Mal etwas anders. Die App erkennt die Sorte an den ersten 7 Ziffern. Eine andere Marinade hat meist eine andere Nummer → eigenes Produkt.`],
  plaus: ['Nährwerte prüfen', `Die App prüft, ob die Zahlen zusammenpassen:
• Fett + Kohlenhydrate + Eiweiß + Ballaststoffe + Salz können zusammen nicht mehr als 100 g pro 100 g sein.
• Zucker ist ein Teil der Kohlenhydrate, kann also nicht mehr sein. Gesättigte Fette genauso beim Fett.
• kcal ≈ 9 × Fett + 4 × Kohlenhydrate + 4 × Eiweiß (+ 2 × Ballaststoffe + 7 × Alkohol). Weicht das um mehr als ein Viertel ab, ist oft kJ statt kcal eingetragen.

Daten von Open Food Facts tippen Freiwillige ab – da passieren solche Fehler.`],
  checks: ['Produkte zum Prüfen', `Die App markiert Produkte, bei denen vermutlich etwas nicht stimmt:
• „Nährwerte können so nicht stimmen“: z. B. mehr als 100 g Nährstoffe pro 100 g oder kJ statt kcal.
• „ohne Verknüpfung“: Vitamine und Mineralstoffe fehlen. Im Produkt „Referenz wählen“ (oder den Vorschlag antippen).
• „mehrfach gekauft mit verschiedenen Werten“: am selben Tag zweimal gebucht, aber mit anderen kcal – vermutlich gelöscht und neu gescannt. Im Verlauf nachsehen und die falsche Buchung löschen.`],

  // ------------------------------------------------------------ Sonstiges
  meal: ['Auswärts', `Für Kantine, Restaurant, Imbiss. Die kcal sind eine Schätzung.

Wenn du angibst, was es gab (Gericht + ungefähre Gramm), rechnet die App genauer. Und sie lernt: Aus deinen Angaben schätzt sie auch die Mahlzeiten ohne Angabe – ab 3 Angaben auch die kcal. Das gilt rückwirkend.`],
  history: ['Buchungen', `Jede Zeile ist eine Buchung (ein Einkauf, ein Eintrag ohne Barcode, eine Mahlzeit auswärts, etwas Weggeworfenes).

• Antippen: Datum, Uhrzeit, Gramm, essbaren Anteil ändern oder löschen. Dort auch „Nochmal buchen“ (zweite Packung vergessen) und „Produkt bearbeiten“ (falsche Werte).
• Suche: findet Buchungen über alle Zeiträume.
• „Nach Produkt“: wie oft du was gekauft hast und wie viele kcal das zusammen waren.`],
  backup: ['Backup', `Deine Daten liegen nur auf diesem Handy (nicht im Internet). Ein Backup ist eine Datei mit allem: Produkte, Buchungen, Gewicht.

Mach ab und zu eins und leg es woanders ab (Cloud, Mail an dich, PC). Beim Einspielen führt die App zusammen: Nichts geht verloren, nichts wird doppelt.`],
  claude: ['Für Claude', `• Zusammenfassung: ein kurzer Text mit allen Kennzahlen und der Bitte um Tipps. Kopieren und in Claude einfügen.
• CSV: alle Buchungen als Tabelle, für genauere Auswertungen.

Beides enthält nur, was du in der App erfasst hast.`],
};

export function helpBtn(key) {
  const b = el('span', 'help', '?');
  b.dataset.help = key;
  b.setAttribute('role', 'button');
  b.setAttribute('tabindex', '0');
  b.setAttribute('aria-label', 'Erklärung');
  return b;
}

const dlg = $('#help-dialog');
export function showHelp(key) {
  const h = HELP[key];
  if (!h) return;
  $('#help-title').textContent = h[0];
  $('#help-text').textContent = h[1];
  dlg.showModal();
}
$('#help-ok').addEventListener('click', () => dlg.close());

// Ein Handler für alle Knöpfe; Capture, damit Zeile/Beschriftung darunter nicht mitreagiert
const open = (ev) => {
  const t = ev.target.closest && ev.target.closest('[data-help]');
  if (!t) return;
  if (ev.type === 'keydown' && ev.key !== 'Enter' && ev.key !== ' ') return;
  ev.preventDefault();
  ev.stopPropagation();
  showHelp(t.dataset.help);
};
document.addEventListener('click', open, true);
document.addEventListener('keydown', open, true);
