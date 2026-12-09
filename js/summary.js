// Zusammenfassung für Claude: ein Text (Markdown) mit Bitte, Kennzahlen,
// Top-Produkten, Gewicht und Nährstoffen im Vergleich zu Richtwerten.
// Kürzer und aussagekräftiger als die CSV mit einer Zeile pro Buchung.
// Reine Funktion, keine Seiteneffekte.

import { NUTRIENTS, fmtAmount } from './nutrients.js';
import * as stats from './stats.js';
import { REF, compare, targetText, STATUS_TEXT, SOURCE } from './recommend.js';

const fmt = (x, d = 0) => Number(x).toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d });
const dLong = (s) => new Date(s + 'T12:00:00').toLocaleDateString('de-DE');
const pct = (x) => `${fmt(x * 100)} %`;
const signed = (x, d = 1) => `${x > 0.05 ? '+' : x < -0.05 ? '−' : '±'}${fmt(Math.abs(x), d)}`;

export const PROMPT =
  'Ich möchte abnehmen. Unten stehen meine Daten aus der App „Was im Korb lag“. Ich erfasse dort ' +
  'meine Einkäufe statt einzelner Mahlzeiten: Alles Gekaufte gilt als gegessen, Weggeworfenes und Verschenktes ' +
  'ist abgezogen, Kantine und Restaurant kommen dazu. Ich kaufe nur für mich ein.\n\n' +
  'Bitte gib mir 3 bis 5 konkrete, alltagstaugliche Tipps: Wo kann ich am meisten kcal sparen, ohne ' +
  'zu hungern (zum Beispiel durch Tauschen einzelner Produkte)? Fällt bei den Nährstoffen etwas auf? ' +
  'Frag nach, wenn dir etwas fehlt.';

// entries: mit withEstimates() und spreadEntries(); weights: [{ date, kg }];
// sex: 'm' | 'f' | undefined; firstDate: erste Buchung (JJJJ-MM-TT)
export function buildSummary({ entries, weights = [], from, to, firstDate, sex }) {
  const s = stats.periodStats(entries, from, to);
  const L = [];
  L.push('# Meine Ernährungsdaten', '', PROMPT, '');

  L.push('## Zeitraum', '');
  L.push(`${dLong(from)} bis ${dLong(to)} (${s.nDays} ${s.nDays === 1 ? 'Tag' : 'Tage'}), ${s.count} Buchungen.`);
  if (s.nDays < 7) {
    L.push('Achtung: Der Zeitraum ist kürzer als eine Woche. Ein Einkauf reicht meist mehrere Tage, die Werte pro Tag sind deshalb viel zu hoch. Bitte nur grob auswerten.');
  }
  if (stats.inRampUp(from, firstDate)) {
    L.push(`Achtung: Ich erfasse erst seit ${dLong(firstDate)}. In den ersten ${stats.RAMP_UP_DAYS} Tagen sind die Werte zu niedrig, weil Vorräte von vorher fehlen.`);
  }
  L.push('');

  L.push('## Energie', '');
  L.push(`- Durchschnitt: **${fmt(s.avg)} kcal pro Tag**` + (s.alcohol.kcal > 0 ? ` (ohne alkoholische Getränke ${fmt(s.avgWithoutAlcohol)})` : ''));
  const parts = [['Einkauf', s.byType.purchase], ['ohne Barcode (Obst, Bäcker, Metzger …)', s.byType.loose], ['auswärts', s.byType.meal]]
    .filter(([, v]) => v > 0).map(([l, v]) => `${l} ${fmt(v)}`);
  if (s.byType.waste > 0) parts.push(`weggeworfen −${fmt(s.byType.waste)}`);
  L.push(`- Zusammensetzung (kcal im Zeitraum): ${parts.join(', ')}`);
  if (s.weeks.length > 1) {
    L.push('- Pro Woche (Ø kcal pro Tag): ' + s.weeks.map((w) => `KW ${w.week}${w.days < 7 ? ` (${w.days} T.)` : ''}: ${fmt(w.avg)}`).join(', '));
  }
  L.push('');

  L.push('## Gewicht', '');
  const t = stats.weightTrend(weights, from, to);
  const last = [...weights].sort((a, b) => a.date.localeCompare(b.date)).pop();
  if (!last) L.push('Keine Angaben.');
  else {
    L.push(`- Zuletzt ${fmt(last.kg, 1)} kg (${dLong(last.date)}), ${t.points.length} Messung(en) im Zeitraum`);
    if (t.slope != null) L.push(`- Trend: ${signed(t.perWeek)} kg pro Woche (${signed(t.change)} kg von ${dLong(t.first)} bis ${dLong(t.last)})`);
    const est = stats.energyEstimate(entries, weights, from, to, firstDate);
    if (est.tdee != null) {
      L.push(`- Daraus geschätzter Verbrauch: etwa ${fmt(Math.round(est.tdee / 50) * 50)} kcal pro Tag (grob: Ø gegessen − Gewichtsänderung × 7700 kcal/kg)`);
    }
  }
  L.push('');

  L.push('## Top-Produkte nach kcal', '');
  if (!s.top.length) L.push('Keine.');
  s.top.slice(0, 15).forEach((p, i) => {
    const how = stats.howBought(p);
    const waste = p.wasteKcal > 0 ? `, ${fmt(p.wasteKcal)} kcal weggeworfen` : '';
    L.push(`${i + 1}. ${p.name}${p.brand ? ` (${p.brand})` : ''}: ${fmt(p.kcal / s.nDays)} kcal pro Tag, ${pct(p.share)} (${how}${waste})`);
  });
  L.push('');

  if (s.alcohol.kcal > 0 || s.alcohol.grams > 0) {
    L.push('## Alkohol', '');
    L.push(`- ${fmt(s.alcohol.perDay)} kcal pro Tag aus alkoholischen Getränken (${pct(s.alcohol.share)} aller kcal)`);
    L.push(s.nDays >= 7
      ? `- ${fmt(s.alcohol.gramsPerWeek)} g reiner Alkohol pro Woche`
      : `- ${fmt(s.alcohol.grams)} g reiner Alkohol im Zeitraum`);
    if (s.alcohol.top.length) L.push('- Getränke: ' + s.alcohol.top.slice(0, 5).map((p) => `${p.name} (${stats.howBought(p)})`).join(', '));
    L.push('');
  }

  const meals = entries.filter((e) => e.type === 'meal' && e.date >= from && e.date <= to);
  if (meals.length) {
    const withDish = meals.filter((e) => e.components && e.components.length).length;
    L.push('## Auswärts essen', '');
    L.push(`- ${meals.length} Mahlzeit(en), Ø ${fmt(meals.reduce((a, e) => a + (e.kcal || 0), 0) / meals.length)} kcal` +
      (withDish ? `; bei ${withDish} angegeben, was es gab` : '') +
      (meals.some((e) => e.estimated) ? '; die übrigen sind daraus geschätzt' : '; kcal geschätzt'));
    L.push('');
  }

  L.push('## Nährstoffe (Ø pro Tag)', '');
  const avgN = (k) => (s.nutrients.sum[k] != null ? s.nutrients.sum[k] / s.nDays : null);
  const cov = (k) => Math.round((s.nutrients.coverage[k] || 0) * 100);
  if (!sex) L.push('Geschlecht nicht angegeben, daher nur Richtwerte, die nicht davon abhängen.', '');
  L.push(`| Nährstoff | Ø pro Tag | Richtwert | Bewertung | erfasst |`, '|---|---|---|---|---|');
  for (const n of NUTRIENTS) {
    if (n.key === 'kcal' || n.key === 'water') continue;
    const v = avgN(n.key);
    if (v == null) continue;
    const c = REF[n.key] ? compare(n.key, v, sex, s.avg, s.nutrients.coverage[n.key] || 0) : null;
    const ref = c ? `${targetText(c, n.unit, fmtAmount)}` : '';
    const rate = !c ? '' : c.status === 'unsure' ? STATUS_TEXT.unsure
      : `${STATUS_TEXT[c.status]} (${pct(c.ratio)}${c.projectedUsed ? ', hochgerechnet' : ''})`;
    L.push(`| ${n.label} | ${fmtAmount(v)} ${n.unit} | ${ref} | ${rate} | ${n.key === 'alcohol' ? '–' : cov(n.key) + ' %'} |`);
  }
  L.push('');
  L.push(`Richtwerte: ${SOURCE}${sex ? `, für ${sex === 'f' ? 'Frauen' : 'Männer'}` : ''}. ` +
    '„erfasst“ = Anteil der kcal, für die der Wert bekannt ist. Unter 100 % ist die echte Menge eher höher; ' +
    'die Bewertung rechnet dann auf 100 % hoch, unter 50 % erfasst gibt es keine Bewertung. ' +
    'Zucker: Der Richtwert gilt für zugesetzten Zucker, die Zahl enthält auch Obst- und Milchzucker.');
  L.push('');

  L.push('## Wie die Daten entstehen', '');
  L.push('- Gekauft = gegessen. Was ich vor dem ersten Scan schon zu Hause hatte, fehlt.');
  L.push('- Großpackungen, die ich als Vorrat markiert habe, sind über mehrere Tage verteilt.');
  L.push('- Nährwerte von der Packung, fehlende Werte aus dem Bundeslebensmittelschlüssel (BLS 4.0, Max Rubner-Institut).');
  L.push('- Kantine/Restaurant: kcal geschätzt oder aus den angegebenen Gerichten berechnet.');
  return L.join('\n') + '\n';
}
