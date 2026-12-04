// Richtwerte für die Nährstoffzufuhr pro Tag: Referenzwerte der Deutschen
// Gesellschaft für Ernährung (DGE) für Erwachsene von 25 bis unter 51 Jahren.
// Gerundet und vereinfacht, zur Orientierung. Reine Funktionen.
//
// kind: 'min' = mindestens (Empfehlung, Schätzwert), 'max' = höchstens (Richtwert).
// pct:  Anteil an der Energie in %, umgerechnet über kcal pro g (fat/satFat 9, sugar 4).

export const SOURCE = 'Referenzwerte der DGE, Erwachsene 25 bis unter 51 Jahre (gerundet)';

export const REF = {
  protein: { kind: 'min', m: 57, f: 48 },
  fiber: { kind: 'min', m: 30, f: 30 },
  fat: { kind: 'max', pct: 30, kcalPerG: 9 },
  satFat: { kind: 'max', pct: 10, kcalPerG: 9 },
  sugar: { kind: 'max', pct: 10, kcalPerG: 4, note: 'gilt für zugesetzten Zucker; „Zucker“ enthält auch Obst- und Milchzucker' },
  salt: { kind: 'max', m: 6, f: 6 },
  calcium: { kind: 'min', m: 1000, f: 1000 },
  iron: { kind: 'min', m: 11, f: 16 },
  magnesium: { kind: 'min', m: 350, f: 300 },
  potassium: { kind: 'min', m: 4000, f: 4000 },
  zinc: { kind: 'min', m: 14, f: 8 },
  iodine: { kind: 'min', m: 200, f: 200, note: 'Jodsalz zählt nur, wenn es im Produkt steckt' },
  phosphorus: { kind: 'min', m: 700, f: 700 },
  vitA: { kind: 'min', m: 850, f: 700 },
  vitD: { kind: 'min', m: 20, f: 20, note: 'kommt vor allem aus Sonnenlicht, kaum aus Essen' },
  vitE: { kind: 'min', m: 14, f: 12 },
  vitK: { kind: 'min', m: 70, f: 60 },
  vitC: { kind: 'min', m: 110, f: 95 },
  vitB1: { kind: 'min', m: 1.2, f: 1.0 },
  vitB2: { kind: 'min', m: 1.4, f: 1.1 },
  niacin: { kind: 'min', m: 15, f: 12 },
  vitB6: { kind: 'min', m: 1.6, f: 1.4 },
  vitB5: { kind: 'min', m: 5, f: 5 },
  biotin: { kind: 'min', m: 40, f: 40 },
  folate: { kind: 'min', m: 300, f: 300 },
  vitB12: { kind: 'min', m: 4, f: 4 },
};

// Diese Werte zeigt die Auswertung auf einen Blick
export const KEY_REFS = ['protein', 'fiber', 'salt', 'satFat', 'sugar', 'fat'];

// Richtwert in der Einheit des Nährstoffs. sex: 'm' | 'f'; kcal: Ø pro Tag.
export function target(key, sex, kcal) {
  const r = REF[key];
  if (!r) return null;
  if (r.pct) return kcal > 0 ? (r.pct / 100) * kcal / r.kcalPerG : null;
  if (r.m === r.f) return r.m; // gilt für alle, auch ohne Angabe
  return sex === 'f' ? r.f : sex === 'm' ? r.m : null;
}

// Unter diesem Anteil erfasster kcal ist keine Bewertung möglich.
export const MIN_COVERAGE = 0.5;

// Vergleich: Wert pro Tag mit Richtwert. coverage = Anteil der kcal, für die der
// Wert bekannt ist (0–1). Für die Bewertung wird auf 100 % hochgerechnet
// (fehlende Produkte wie die erfassten angenommen).
//   status: 'low' (unter 80 % der Empfehlung), 'high' (über dem Höchstwert), 'ok',
//           'unsure' (zu wenig erfasst)
export function compare(key, value, sex, kcal, coverage = 1) {
  const r = REF[key];
  const t = target(key, sex, kcal);
  if (!r || t == null || value == null) return null;
  const projected = coverage > 0 ? value / Math.min(1, coverage) : value;
  const ratio = t > 0 ? projected / t : 0;
  let status = 'ok';
  if (coverage < MIN_COVERAGE) status = 'unsure';
  else if (r.kind === 'min' && ratio < 0.8) status = 'low';
  else if (r.kind === 'max' && ratio > 1.05) status = 'high';
  return { key, value, projected, target: t, ratio, kind: r.kind, status, projectedUsed: coverage < 0.95, note: r.note || '' };
}

export function targetText(c, unit, fmtNum) {
  return `${c.kind === 'min' ? 'mind.' : 'höchstens'} ${fmtNum(c.target)} ${unit}`;
}

export const STATUS_TEXT = { low: 'zu wenig', high: 'zu viel', ok: 'passt', unsure: 'zu wenig Daten' };
