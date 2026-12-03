// Auswertung über einen Zeitraum. Reine Funktionen, keine Seiteneffekte.
// Datumsangaben sind lokale Tage als Text (JJJJ-MM-TT), wie in den Buchungen.

import { sign, totals } from './calc.js';

// So viele Tage nach der ersten Buchung gelten als „Anlaufphase“: Vorräte von
// vor dem ersten Scan fehlen, die Werte sind daher zu niedrig.
export const RAMP_UP_DAYS = 14;

function toDate(s) {
  return new Date(s + 'T12:00:00');
}

function fromDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function addDays(s, n) {
  const d = toDate(s);
  d.setDate(d.getDate() + n);
  return fromDate(d);
}

// Alle Tage von bis (einschließlich)
export function dateRange(from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

// Montag der Woche
export function weekStart(s) {
  const d = toDate(s);
  return addDays(s, -((d.getDay() + 6) % 7));
}

// Kalenderwoche nach ISO 8601
export function isoWeek(s) {
  const d = toDate(s);
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7)); // Donnerstag dieser Woche
  const jan4 = new Date(d.getFullYear(), 0, 4, 12);
  return 1 + Math.round(((d - jan4) / 864e5 - 3 + ((jan4.getDay() + 6) % 7)) / 7);
}

// Zeitraum für die Auswahl: letzte `days` Tage bis heute, 0 = alles.
// Beginnt nie vor der ersten Buchung (sonst würden leere Tage den Schnitt drücken).
export function rangeFor(days, firstDate, today) {
  let from = firstDate || today;
  if (days > 0) {
    const d = addDays(today, -(days - 1));
    if (d > from) from = d;
  }
  return { from, to: today };
}

// Fällt der Zeitraum (teilweise) in die Anlaufphase?
export function inRampUp(from, firstDate) {
  return !!firstDate && from < addDays(firstDate, RAMP_UP_DAYS);
}

// Vorräte: Einkäufe mit `snap.spreadDays` (z. B. 5 kg Reis, reicht 40 Tage) werden
// auf so viele Tage verteilt, beginnend am Einkaufstag. Gibt neue Objekte zurück;
// Teile tragen `part` (0, 1, …) und `parts`. Tage nach heute zählen in keinem
// Zeitraum, der heute endet: Das ist noch nicht gegessen.
//
// Weggeworfenes von einem Vorrat (während der Vorrat noch läuft) wird ebenso
// verteilt, und zwar auf die restlichen Tage des Vorrats ab dem Wegwerf-Tag.
// Sonst würde der Tag des Wegwerfens stark negativ und die Tage danach zählten
// weiter den vollen Anteil.
export function spreadEntries(entries) {
  const spreadDaysOf = (e) => Math.round(Number(e.snap && e.snap.spreadDays) || 0);
  // Laufende Vorräte je Produkt, um Weggeworfenes zuzuordnen
  const stocks = new Map();
  for (const e of entries) {
    const days = spreadDaysOf(e);
    if (days < 2 || (e.type !== 'purchase' && e.type !== 'loose')) continue;
    if (!stocks.has(e.productId)) stocks.set(e.productId, []);
    stocks.get(e.productId).push({ from: e.date, to: addDays(e.date, days - 1) });
  }
  const split = (e, from, days, spreadFrom) => {
    const n = {};
    for (const k in e.n || {}) n[k] = e.n[k] / days;
    const parts = [];
    for (let i = 0; i < days; i++) {
      parts.push({ ...e, date: addDays(from, i), kcal: (e.kcal || 0) / days, n, part: i, parts: days, spreadFrom });
    }
    return parts;
  };
  const out = [];
  for (const e of entries) {
    const days = spreadDaysOf(e);
    if (days >= 2 && (e.type === 'purchase' || e.type === 'loose')) {
      out.push(...split(e, e.date, days, e.date));
      continue;
    }
    if (e.type === 'waste' && stocks.has(e.productId)) {
      // jüngster Vorrat, der am Wegwerf-Tag noch läuft
      const stock = stocks.get(e.productId)
        .filter((s) => s.from <= e.date && s.to >= e.date)
        .sort((a, b) => b.from.localeCompare(a.from))[0];
      const rest = stock ? dateRange(e.date, stock.to).length : 0;
      if (rest >= 2) { out.push(...split(e, e.date, rest, stock.from)); continue; }
    }
    out.push(e);
  }
  return out;
}

// „3× gekauft“, „Vorrat vom 01.11.“ oder beides (Top-Produkte)
export function howBought(p) {
  const out = [];
  if (p.count) out.push(`${p.count}× ${p.type === 'meal' ? 'auswärts' : 'gekauft'}`);
  if (p.stockFrom) {
    const [, m, d] = p.stockFrom.split('-');
    out.push(`${p.count ? 'dazu ' : ''}Vorrat vom ${d}.${m}.`);
  }
  return out.join(', ');
}

// Hauptfunktion. `entries` sollten durch withEstimates() und spreadEntries() gelaufen sein.
export function periodStats(entries, from, to) {
  const list = entries.filter((e) => e.date >= from && e.date <= to);
  const days = dateRange(from, to);
  const nDays = days.length || 1;

  const perDay = new Map(days.map((d) => [d, 0]));
  const byType = { purchase: 0, loose: 0, meal: 0, waste: 0 };
  let total = 0;
  for (const e of list) {
    const k = sign(e) * (e.kcal || 0);
    total += k;
    perDay.set(e.date, (perDay.get(e.date) || 0) + k);
    byType[e.type] += e.kcal || 0; // ohne Vorzeichen, Anzeige mit „−“
  }

  // Wochen (Montag bis Sonntag), am Rand nur die Tage im Zeitraum
  const weeks = [];
  const wMap = new Map();
  for (const d of days) {
    const ws = weekStart(d);
    if (!wMap.has(ws)) {
      const w = { start: ws, first: d, end: d, week: isoWeek(d), days: 0, entries: [] };
      wMap.set(ws, w);
      weeks.push(w);
    }
    const w = wMap.get(ws);
    w.end = d;
    w.days++;
  }
  for (const e of list) wMap.get(weekStart(e.date)).entries.push(e);
  for (const w of weeks) {
    const t = totals(w.entries);
    w.kcal = t.kcal;
    w.avg = t.kcal / w.days;
    w.sum = t.sum;
    w.coverage = t.coverage;
    delete w.entries;
  }

  // Top-Produkte: Summe der kcal je Produkt (Weggeworfenes abgezogen)
  const prod = new Map();
  for (const e of list) {
    if (!prod.has(e.productId)) {
      prod.set(e.productId, {
        productId: e.productId, name: e.snap.name, brand: e.snap.brand || '', type: e.type,
        isAlcohol: !!e.snap.isAlcohol, kcal: 0, count: 0, wasteKcal: 0, stockFrom: null,
      });
    }
    const p = prod.get(e.productId);
    if (e.type === 'waste') p.wasteKcal += e.kcal || 0;
    else {
      if (!e.part) p.count++;
      // Vorrat, der vor dem Zeitraum gekauft wurde: frühester Einkaufstag
      else if (e.spreadFrom < from && (!p.stockFrom || e.spreadFrom < p.stockFrom)) p.stockFrom = e.spreadFrom;
      p.type = e.type; p.name = e.snap.name;
    }
    p.kcal += sign(e) * (e.kcal || 0);
  }
  const top = [...prod.values()]
    .filter((p) => p.kcal > 0)
    .sort((a, b) => b.kcal - a.kcal)
    .map((p) => ({ ...p, share: total > 0 ? p.kcal / total : 0 }));

  // Alkohol: kcal der alkoholischen Getränke und Gramm Alkohol insgesamt
  // (auch aus anderen Produkten, z. B. Weinbrandbohnen)
  let drinkKcal = 0;
  let grams = 0;
  for (const e of list) {
    if (e.snap.isAlcohol) drinkKcal += sign(e) * (e.kcal || 0);
    if (e.n && e.n.alcohol) grams += sign(e) * e.n.alcohol;
  }
  const alcohol = {
    kcal: drinkKcal,
    perDay: drinkKcal / nDays,
    share: total > 0 ? drinkKcal / total : 0,
    grams,
    gramsPerWeek: (grams / nDays) * 7,
    top: top.filter((p) => p.isAlcohol),
  };

  return {
    from, to, nDays, count: list.filter((e) => !e.part).length,
    total, avg: total / nDays,
    avgWithoutAlcohol: (total - drinkKcal) / nDays,
    byType, perDay: days.map((d) => ({ date: d, kcal: perDay.get(d) })),
    weeks, top, alcohol,
    nutrients: totals(list),
  };
}

// ---------------------------------------------------------------- Gewicht

// So viele kcal entsprechen grob 1 kg Körpergewicht (Fett mit etwas Wasser).
export const KCAL_PER_KG = 7700;
// Ab so vielen Tagen zwischen erster und letzter Messung wird der Verbrauch geschätzt.
export const ESTIMATE_MIN_DAYS = 21;

function dayIndex(s) {
  return Math.round(toDate(s).getTime() / 864e5);
}

// Gerade durch die Messpunkte (kleinste Quadrate): glättet Schwankungen durch
// Wasser, Salz, Uhrzeit. weights: [{ date, kg }]. Gibt null bei < 2 Messungen.
export function weightTrend(weights, from, to) {
  const pts = weights.filter((w) => w.date >= from && w.date <= to)
    .map((w) => ({ date: w.date, kg: Number(w.kg), x: dayIndex(w.date) }))
    .sort((a, b) => a.x - b.x);
  if (pts.length < 2 || pts[0].x === pts[pts.length - 1].x) {
    return { points: pts, slope: null };
  }
  const n = pts.length;
  const mx = pts.reduce((s, p) => s + p.x, 0) / n;
  const my = pts.reduce((s, p) => s + p.kg, 0) / n;
  let sxy = 0;
  let sxx = 0;
  for (const p of pts) { sxy += (p.x - mx) * (p.kg - my); sxx += (p.x - mx) ** 2; }
  const slope = sxy / sxx; // kg pro Tag
  const at = (s) => my + slope * (dayIndex(s) - mx);
  const first = pts[0].date;
  const last = pts[n - 1].date;
  return {
    points: pts, slope, perWeek: slope * 7, at,
    first, last, spanDays: pts[n - 1].x - pts[0].x,
    change: at(last) - at(first),
  };
}

// Geschätzter Verbrauch (kcal pro Tag) aus Essen und Gewichtsverlauf:
// Verbrauch = Ø gegessen − Gewichtsänderung pro Tag × 7700.
// Nur außerhalb der Anlaufphase und wenn die Messungen ≥ 21 Tage auseinander liegen.
// entries: mit Schätzungen und Vorräten verteilt.
export function energyEstimate(entries, weights, from, to, firstDate) {
  if (!firstDate) return { reason: 'noEntries' };
  const start = [from, addDays(firstDate, RAMP_UP_DAYS)].sort().pop();
  if (start > to) return { reason: 'rampUp' };
  const t = weightTrend(weights, start, to);
  if (t.slope == null) return { reason: 'fewWeights', count: t.points.length };
  if (t.spanDays < ESTIMATE_MIN_DAYS) return { reason: 'shortSpan', spanDays: t.spanDays };
  const s = periodStats(entries, t.first, t.last);
  const tdee = s.avg - t.slope * KCAL_PER_KG;
  return { tdee, intake: s.avg, slope: t.slope, perWeek: t.perWeek, from: t.first, to: t.last, days: s.nDays };
}
