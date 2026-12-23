// Tab „Verlauf“, Bereich „Auswertung“, und der Dialog „Alle Nährwerte“.

import * as db from './db.js';
import { localDate, totals, withEstimates } from './calc.js';
import { NUTRIENTS, GROUPS, GROUP_LABELS, fmtAmount } from './nutrients.js';
import * as stats from './stats.js';
import { openWeight } from './weight.js';
import { REF, KEY_REFS, compare, targetText, STATUS_TEXT, SOURCE } from './recommend.js';
import { $, fmt, el, li, toast, dShort, dLong, pct } from './ui.js';
import { helpBtn } from './help.js';

let stDays = 28;          // 0 = gesamt, 'custom' = eigener Zeitraum
let stNutrient = 'protein';
let stTopAll = false;

document.querySelectorAll('#st-range button').forEach((b) => {
  b.addEventListener('click', () => {
    stDays = b.dataset.days === 'custom' ? 'custom' : Number(b.dataset.days);
    document.querySelectorAll('#st-range button').forEach((x) => x.classList.toggle('active', x === b));
    $('#st-custom').hidden = stDays !== 'custom';
    renderStats();
  });
});
$('#st-from').addEventListener('change', renderStats);
$('#st-to').addEventListener('change', renderStats);

// ================================================================ Bausteine

// Waagerechter Balken mit Beschriftung links und Wert rechts
function hbar({ label, sub, value, max, text, cls }) {
  const row = el('div', 'hbar' + (cls ? ' ' + cls : ''));
  const head = el('div', 'hbar-head');
  const l = el('span', 'hbar-label', label);
  if (sub) l.appendChild(el('span', 'hbar-sub', ' ' + sub));
  head.append(l, el('span', 'hbar-val', text));
  const track = el('div', 'hbar-track');
  const fill = el('div', 'hbar-fill');
  fill.style.width = `${max > 0 ? Math.max(0, Math.min(1, value / max)) * 100 : 0}%`;
  track.appendChild(fill);
  row.append(head, track);
  return row;
}

function section(box, title, note, help) {
  const s = el('section', 'st-card');
  const h = el('h3', 'st-head', title);
  if (help) h.appendChild(helpBtn(help));
  s.appendChild(h);
  if (note) s.appendChild(el('p', 'small', note));
  box.appendChild(s);
  return s;
}

function tile(label, value, unit, sub, help) {
  const t = el('div', 'tile');
  const l = el('div', 'tile-label', label);
  if (help) l.appendChild(helpBtn(help));
  t.appendChild(l);
  const v = el('div', 'tile-value', value);
  if (unit) v.appendChild(el('span', 'tile-unit', ' ' + unit));
  t.appendChild(v);
  if (sub) t.appendChild(el('div', 'tile-sub', sub));
  return t;
}

// kcal pro Tag als Säulen; Antippen zeigt den Wert
function dayChart(perDay, avg) {
  const wrap = el('div', 'daychart-wrap');
  const max = Math.max(1, ...perDay.map((d) => d.kcal), avg);
  const chart = el('div', 'daychart');
  chart.setAttribute('role', 'img');
  chart.setAttribute('aria-label', `kcal pro Tag, Durchschnitt ${fmt(avg)} kcal`);
  const caption = el('p', 'small daychart-cap', `Säule antippen für den Wert. Linie = Durchschnitt ${fmt(avg)} kcal.`);
  const line = el('div', 'daychart-avg');
  line.style.bottom = `${(avg / max) * 100}%`;
  chart.appendChild(line);
  for (const d of perDay) {
    const b = el('button', 'daybar');
    b.type = 'button';
    const h = Math.max(0, d.kcal) / max * 100;
    b.style.setProperty('--h', `${h}%`);
    const label = `${new Date(d.date + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' })}: ${fmt(d.kcal)} kcal`;
    b.setAttribute('aria-label', label);
    b.addEventListener('click', () => {
      chart.querySelectorAll('.daybar.sel').forEach((x) => x.classList.remove('sel'));
      b.classList.add('sel');
      caption.textContent = label;
    });
    chart.appendChild(b);
  }
  const axis = el('div', 'daychart-axis');
  axis.append(el('span', null, dShort(perDay[0].date)), el('span', null, dShort(perDay[perDay.length - 1].date)));
  wrap.append(chart, axis, caption);
  return wrap;
}

function currentRange(firstDate) {
  const today = localDate();
  if (stDays !== 'custom') return stats.rangeFor(stDays, firstDate, today);
  const fromIn = $('#st-from');
  const toIn = $('#st-to');
  if (!fromIn.value) fromIn.value = stats.addDays(today, -27) > firstDate ? stats.addDays(today, -27) : firstDate;
  if (!toIn.value) toIn.value = today;
  let from = fromIn.value;
  let to = toIn.value;
  if (from > to) [from, to] = [to, from];
  return { from, to };
}

// ================================================================ Auswertung

let renderSeq = 0;
export async function renderStats() {
  const box = $('#stats');
  // Erst alle Daten laden, dann zeichnen; ein neuerer Aufruf gewinnt
  const seq = ++renderSeq;
  const [raw, wRaw, sex] = await Promise.all([db.allEntries(), db.allWeights(), db.getMeta('sex')]);
  if (seq !== renderSeq) return;
  const all = stats.spreadEntries(withEstimates(raw));
  box.replaceChildren();
  if (!all.length) {
    box.appendChild(el('p', 'empty', 'Noch keine Buchungen. Die Auswertung erscheint nach dem ersten Einkauf.'));
    return;
  }
  const firstDate = all.map((e) => e.date).sort()[0];
  const { from, to } = currentRange(firstDate);
  const s = stats.periodStats(all, from, to);

  box.appendChild(el('p', 'small st-period',
    `${dLong(from)} bis ${dLong(to)} · ${s.nDays} ${s.nDays === 1 ? 'Tag' : 'Tage'} · ${s.count} Buchungen`));
  if (stDays === 7) {
    box.appendChild(el('p', 'small',
      '7 Tage schwanken stark, je nachdem, wann du eingekauft hast. Großpackungen kannst du im Produkt als Vorrat markieren.'));
  }

  if (stats.inRampUp(from, firstDate)) {
    const rn = el('p', 'note warn',
      `Hinweis: Du erfasst erst seit ${dLong(firstDate)}. In den ersten ${stats.RAMP_UP_DAYS} Tagen sind die Werte zu niedrig, ` +
      'weil Vorräte fehlen, die du schon vor dem ersten Scan hattest.');
    rn.appendChild(helpBtn('rampUp'));
    box.appendChild(rn);
  }

  // Kennzahlen
  const tiles = el('div', 'tiles');
  tiles.append(
    tile('Ø pro Tag', fmt(s.avg), 'kcal', `${fmt(s.total)} kcal gesamt`, 'avg'),
    tile('Ø ohne Alkohol', fmt(s.avgWithoutAlcohol), 'kcal',
      s.alcohol.kcal > 0 ? `Alkohol: ${fmt(s.alcohol.perDay)} kcal/Tag` : 'kein Alkohol', 'avgNoAlc'),
  );
  box.appendChild(tiles);
  const parts = [
    ['Einkauf', s.byType.purchase], ['ohne Barcode', s.byType.loose], ['auswärts', s.byType.meal],
  ].filter(([, v]) => v > 0).map(([l, v]) => `${l} ${fmt(v)}`);
  if (s.byType.waste > 0) parts.push(`weggeworfen −${fmt(s.byType.waste)}`);
  const comp = el('p', 'small', `Zusammensetzung (kcal): ${parts.join(' · ')}`);
  comp.appendChild(helpBtn('kinds'));
  box.appendChild(comp);

  // Gewicht
  const weights = wRaw.sort((a, b) => a.date.localeCompare(b.date));
  weightSection(box, all, weights, from, to, firstDate);

  // kcal pro Woche
  const wk = section(box, 'kcal pro Woche', 'Durchschnitt pro Tag in der Woche. Unvollständige Wochen am Rand zählen nur die Tage im Zeitraum.', 'week');
  const wMax = Math.max(...s.weeks.map((w) => w.avg), 1);
  for (const w of [...s.weeks].reverse()) {
    wk.appendChild(hbar({
      label: `KW ${w.week}`, sub: `${dShort(w.first)}–${dShort(w.end)}${w.days < 7 ? ` (${w.days} T.)` : ''}`,
      value: w.avg, max: wMax, text: `${fmt(w.avg)} kcal/Tag`,
    }));
  }

  // kcal pro Tag
  if (s.nDays > 1 && s.nDays <= 92) {
    const dc = section(box, 'kcal pro Tag', 'Einkaufstage stechen heraus, weil der Einkauf für mehrere Tage reicht. Aussagekräftiger ist die Woche.', 'day');
    dc.appendChild(dayChart(s.perDay, s.avg));
  }

  // Top-Produkte
  const tp = section(box, 'Top-Produkte nach kcal', 'Wo ein Tausch am meisten bringt. Weggeworfenes ist schon abgezogen.', 'topProducts');
  if (!s.top.length) tp.appendChild(el('p', 'small', 'Keine Produkte im Zeitraum.'));
  const shown = stTopAll ? s.top.slice(0, 50) : s.top.slice(0, 10);
  const tMax = s.top.length ? s.top[0].kcal : 1;
  shown.forEach((p, i) => {
    const how = stats.howBought(p);
    const sub = [how, p.wasteKcal > 0 ? `−${fmt(p.wasteKcal)} weggew.` : null, `${pct(p.share)}`].filter(Boolean).join(' · ');
    tp.appendChild(hbar({
      label: `${i + 1}. ${p.name}`, sub: `· ${sub}`,
      value: p.kcal, max: tMax, text: `${fmt(p.kcal)} kcal`, cls: p.isAlcohol ? 'alc' : '',
    }));
  });
  if (s.top.length > 10) {
    const b = el('button', 'link', stTopAll ? 'Weniger anzeigen' : `Alle ${Math.min(s.top.length, 50)} anzeigen`);
    b.type = 'button';
    b.addEventListener('click', () => { stTopAll = !stTopAll; renderStats(); });
    tp.appendChild(b);
  }

  // Alkohol
  const al = section(box, 'Alkohol', null, 'alcohol');
  if (s.alcohol.kcal <= 0 && s.alcohol.grams <= 0) {
    al.appendChild(el('p', 'small', 'Kein Alkohol im Zeitraum. Getränke zählen hier, wenn im Produkt „Alkoholisches Getränk“ angehakt ist.'));
  } else {
    const at = el('div', 'tiles');
    at.append(
      tile('kcal aus Getränken', fmt(s.alcohol.perDay), 'kcal/Tag', `${pct(s.alcohol.share)} aller kcal · ${fmt(s.alcohol.kcal)} gesamt`),
      s.nDays >= 7
        ? tile('reiner Alkohol', fmt(s.alcohol.gramsPerWeek), 'g/Woche', `${fmt(s.alcohol.grams)} g im Zeitraum`)
        : tile('reiner Alkohol', fmt(s.alcohol.grams), 'g', 'im Zeitraum (pro Woche erst ab 7 Tagen)'),
    );
    al.appendChild(at);
    const aMax = s.alcohol.top.length ? s.alcohol.top[0].kcal : 1;
    for (const p of s.alcohol.top.slice(0, 5)) {
      al.appendChild(hbar({ label: p.name, sub: `· ${stats.howBought(p)}`, value: p.kcal, max: aMax, text: `${fmt(p.kcal)} kcal`, cls: 'alc' }));
    }
  }

  // Empfehlungen
  recommendSection(box, s, sex);

  // Nährwerte pro Woche
  const nw = section(box, 'Nährwerte pro Woche', 'Durchschnitt pro Tag in der Woche.', 'nutrWeek');
  const avail = NUTRIENTS.filter((n) => n.key !== 'kcal' && s.nutrients.sum[n.key] != null);
  if (!avail.length) {
    nw.appendChild(el('p', 'small', 'Keine Nährwerte im Zeitraum.'));
  } else {
    if (!avail.some((n) => n.key === stNutrient)) stNutrient = avail[0].key;
    const sel = el('select', 'nutr-select');
    sel.setAttribute('aria-label', 'Nährwert wählen');
    for (const g of GROUPS) {
      const og = document.createElement('optgroup');
      og.label = GROUP_LABELS[g];
      for (const n of avail.filter((x) => x.group === g)) {
        const o = el('option', null, `${n.label} (${n.unit})`);
        o.value = n.key;
        o.selected = n.key === stNutrient;
        og.appendChild(o);
      }
      if (og.children.length) sel.appendChild(og);
    }
    sel.addEventListener('change', () => { stNutrient = sel.value; renderStats(); });
    nw.appendChild(sel);
    const nu = NUTRIENTS.find((n) => n.key === stNutrient);
    const vals = s.weeks.map((w) => (w.sum[nu.key] || 0) / w.days);
    const nMax = Math.max(...vals, 1e-9);
    [...s.weeks].reverse().forEach((w) => {
      const v = (w.sum[nu.key] || 0) / w.days;
      const cov = Math.round((w.coverage[nu.key] || 0) * 100);
      nw.appendChild(hbar({
        label: `KW ${w.week}`, sub: cov < 95 && nu.key !== 'alcohol' ? `· erfasst ${cov} %` : '',
        value: v, max: nMax, text: `${fmtAmount(v)} ${nu.unit}/Tag`,
      }));
    });
    const b = el('button', 'secondary small-btn st-all', 'Alle Nährwerte (Ø pro Tag)');
    b.type = 'button';
    b.addEventListener('click', () => showNutrients(from, to));
    nw.appendChild(b);
  }
}

// ================================================================ Empfehlungen

// Auswahl „Richtwerte für Frauen/Männer“, gespeichert in meta 'sex'
function sexSelect(sex, onChange) {
  const sel = el('select', 'sex-select');
  sel.setAttribute('aria-label', 'Richtwerte für');
  for (const [v, t] of [['', 'Richtwerte für: bitte wählen'], ['f', 'Richtwerte für Frauen'], ['m', 'Richtwerte für Männer']]) {
    const o = el('option', null, t);
    o.value = v;
    o.selected = (sex || '') === v;
    sel.appendChild(o);
  }
  sel.addEventListener('change', async () => { await db.setMeta('sex', sel.value || null); onChange(); });
  return sel;
}

function recommendSection(box, s, sex) {
  const sec = section(box, 'Im Vergleich zu Empfehlungen', `Ø pro Tag im Zeitraum. ${SOURCE}.`, 'recommend');
  sec.appendChild(sexSelect(sex, renderStats));
  let shown = 0;
  for (const key of KEY_REFS) {
    const n = NUTRIENTS.find((x) => x.key === key);
    if (s.nutrients.sum[key] == null) continue;
    const v = s.nutrients.sum[key] / s.nDays;
    const c = compare(key, v, sex, s.avg, s.nutrients.coverage[key] || 0);
    if (!c) continue;
    const cov = Math.round((s.nutrients.coverage[key] || 0) * 100);
    sec.appendChild(hbar({
      label: n.label.replace(/^davon /, ''),
      sub: `· ${STATUS_TEXT[c.status]}${cov < 95 ? ` · erfasst ${cov} %` : ''}`,
      value: v, max: c.target, text: `${fmtAmount(v)} / ${targetText(c, n.unit, fmtAmount)}`,
      cls: c.status === 'low' || c.status === 'high' ? 'warn' : '',
    }));
    shown++;
  }
  if (!sex) sec.appendChild(el('p', 'small', 'Für Eiweiß, Eisen, Zink und einige Vitamine oben wählen, für wen die Richtwerte gelten sollen.'));
  else if (!shown) sec.appendChild(el('p', 'small', 'Noch keine Nährwerte im Zeitraum.'));
  sec.appendChild(el('p', 'small', 'Bei „erfasst“ unter 100 % rechnet die Bewertung hoch, unter 50 % bewertet sie nicht. ' +
    'Zucker: Der Richtwert gilt für zugesetzten Zucker, die Zahl enthält auch Obst- und Milchzucker. ' +
    'Vitamine und Mineralstoffe: „Alle Nährwerte“ unten.'));
}

// ================================================================ Gewicht

const SVG = 'http://www.w3.org/2000/svg';
function svg(tag, attrs) {
  const e = document.createElementNS(SVG, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  return e;
}
const days = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 864e5);
const signed = (x, d = 1) => `${x > 0.05 ? '+' : x < -0.05 ? '−' : '±'}${fmt(Math.abs(x), d)}`;

// Messpunkte als Linie, gestrichelt die geglättete Gerade
function weightChart(t, from, to) {
  const W = 300;
  const H = 120;
  const P = 8;
  const span = Math.max(1, days(from, to));
  const kgs = t.points.map((p) => p.kg);
  if (t.slope != null) kgs.push(t.at(t.first), t.at(t.last));
  const lo = Math.floor(Math.min(...kgs) - 0.5);
  const hi = Math.ceil(Math.max(...kgs) + 0.5);
  const x = (d) => P + 28 + (days(from, d) / span) * (W - 2 * P - 28);
  const y = (kg) => P + (1 - (kg - lo) / (hi - lo)) * (H - 2 * P);
  const g = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'wchart', role: 'img',
    'aria-label': `Gewicht von ${fmt(t.points[0].kg, 1)} bis ${fmt(t.points[t.points.length - 1].kg, 1)} kg` });
  for (const kg of [lo, hi]) {
    g.appendChild(svg('line', { x1: P + 28, x2: W - P, y1: y(kg), y2: y(kg), class: 'grid' }));
    const tx = svg('text', { x: P, y: y(kg) + 4 });
    tx.textContent = fmt(kg);
    g.appendChild(tx);
  }
  if (t.slope != null) {
    g.appendChild(svg('line', { x1: x(t.first), y1: y(t.at(t.first)), x2: x(t.last), y2: y(t.at(t.last)), class: 'trend' }));
  }
  g.appendChild(svg('polyline', { points: t.points.map((p) => `${x(p.date)},${y(p.kg)}`).join(' '), class: 'line' }));
  for (const p of t.points) g.appendChild(svg('circle', { cx: x(p.date), cy: y(p.kg), r: 3 }));
  const wrap = el('div');
  const axis = el('div', 'daychart-axis');
  axis.append(el('span', null, dShort(from)), el('span', null, dShort(to)));
  wrap.append(g, axis);
  return wrap;
}

function estimateText(est) {
  if (est.tdee != null) {
    const tdee = Math.round(est.tdee / 50) * 50;
    const diff = est.tdee - est.intake;
    const balance = Math.abs(diff) < 50 ? 'etwa so viel, wie du verbrauchst'
      : diff > 0 ? `etwa ${fmt(Math.round(diff / 10) * 10)} kcal weniger, als du verbrauchst`
        : `etwa ${fmt(Math.round(-diff / 10) * 10)} kcal mehr, als du verbrauchst`;
    return `Geschätzter Verbrauch: ≈ ${fmt(tdee)} kcal pro Tag. Du isst im Schnitt ${fmt(est.intake)} kcal, ` +
      `also ${balance} (${dLong(est.from)} bis ${dLong(est.to)}). Grobe Schätzung: Vorräte, geschätzte ` +
      'Mahlzeiten und Wasser im Körper machen sie ungenau. Sie wird mit jeder Woche besser.';
  }
  if (est.reason === 'rampUp') return `Den Verbrauch schätzt die App erst nach den ersten ${stats.RAMP_UP_DAYS} Tagen, weil die Werte vorher zu niedrig sind.`;
  if (est.reason === 'shortSpan') return `Noch ${stats.ESTIMATE_MIN_DAYS - est.spanDays} Tage weiter messen, dann schätzt die App deinen Verbrauch.`;
  return `Ab zwei Messungen, die ${stats.ESTIMATE_MIN_DAYS} Tage auseinander liegen (nach den ersten ${stats.RAMP_UP_DAYS} Tagen), schätzt die App, wie viel du verbrauchst.`;
}

function weightSection(box, entries, weights, from, to, firstDate) {
  const sec = section(box, 'Gewicht', null, 'weight');
  if (!weights.length) {
    sec.appendChild(el('p', 'small', 'Trag ab und zu dein Gewicht ein, zum Beispiel einmal pro Woche morgens. ' +
      'Dann siehst du, ob es wirkt, und nach ein paar Wochen schätzt die App, wie viel du verbrauchst.'));
  } else {
    const last = weights[weights.length - 1];
    const t = stats.weightTrend(weights, from, to);
    const tl = el('div', 'tiles');
    tl.append(
      tile('Zuletzt', fmt(last.kg, 1), 'kg', dLong(last.date)),
      t.slope != null
        ? tile('Trend', signed(t.perWeek), 'kg/Woche', `${signed(t.change)} kg von ${dShort(t.first)} bis ${dShort(t.last)}`)
        : tile('Trend', '–', null, 'ab 2 Messungen im Zeitraum'),
    );
    sec.appendChild(tl);
    if (t.points.length >= 2) sec.appendChild(weightChart(t, from, to));
    const est = el('p', 'estimate', estimateText(stats.energyEstimate(entries, weights, from, to, firstDate)));
    est.appendChild(helpBtn('energy'));
    sec.appendChild(est);
  }
  const row = el('div', 'row-buttons left');
  const add = el('button', 'secondary small-btn', '+ Gewicht eintragen');
  add.type = 'button';
  add.id = 'wt-add';
  add.addEventListener('click', () => openWeight());
  row.appendChild(add);
  sec.appendChild(row);
  if (weights.length) {
    const det = el('details');
    det.appendChild(el('summary', null, `Alle Messungen (${weights.length})`));
    const ul = el('ul', 'list compact wlist');
    for (const w of [...weights].reverse()) {
      ul.appendChild(li({ name: `${fmt(w.kg, 1)} kg`, sub: dLong(w.date), onClick: () => openWeight(w) }));
    }
    det.appendChild(ul);
    sec.appendChild(det);
  }
}

// ================================================================ Nährwert-Übersicht

const nutrDlg = $('#nutr-dialog');

// Durchschnitt pro Tag für einen Zeitraum (von/bis als JJJJ-MM-TT)
async function showNutrients(from, to) {
  const all = stats.spreadEntries(withEstimates(await db.allEntries()));
  if (!all.length) { toast('Noch keine Buchungen.'); return; }
  const entries = all.filter((e) => e.date >= from && e.date <= to);
  const nDays = stats.dateRange(from, to).length;
  const t = totals(entries);
  const sex = await db.getMeta('sex');
  const kcalAvg = (t.sum.kcal || 0) / nDays;

  $('#nutr-title').textContent = 'Nährwerte pro Tag';
  $('#nutr-info').textContent =
    `Durchschnitt über ${nDays} ${nDays === 1 ? 'Tag' : 'Tage'} (${dLong(from)} bis ${dLong(to)}). ` +
    'Gekauft minus weggeworfen, plus auswärts. „Erfasst“ = Anteil der kcal, für die der Wert bekannt ist.' +
    (entries.some((e) => e.estimated)
      ? ` ${entries.filter((e) => e.estimated).length} Mahlzeit(en) auswärts ohne Angabe sind aus deinen angegebenen Gerichten geschätzt.`
      : '') +
    (sex ? ` Richtwerte (≥ mindestens, ≤ höchstens) für ${sex === 'f' ? 'Frauen' : 'Männer'}: ${SOURCE}.`
      : ' Für Richtwerte in der Auswertung „Frauen“ oder „Männer“ wählen.');

  const body = $('#nutr-body');
  body.replaceChildren();
  const table = document.createElement('table');
  table.className = 'nutr-table';
  for (const g of GROUPS) {
    const th = table.insertRow();
    const c = document.createElement('th');
    c.colSpan = 4;
    c.textContent = GROUP_LABELS[g];
    th.appendChild(c);
    for (const n of NUTRIENTS.filter((x) => x.group === g)) {
      if (t.sum[n.key] == null) continue;
      const r = table.insertRow();
      r.insertCell().textContent = n.label;
      const v = r.insertCell();
      v.className = 'num';
      v.textContent = `${fmtAmount(t.sum[n.key] / nDays)} ${n.unit}`;
      const rc = REF[n.key] ? compare(n.key, t.sum[n.key] / nDays, sex, kcalAvg, t.coverage[n.key] || 0) : null;
      const rcell = r.insertCell();
      rcell.className = 'ref' + (rc && (rc.status === 'low' || rc.status === 'high') ? ' warn' : '');
      if (rc) rcell.textContent = `${rc.kind === 'min' ? '≥' : '≤'} ${fmtAmount(rc.target)} · ${rc.status === 'unsure' ? '?' : pct(rc.ratio)}`;
      const cov = r.insertCell();
      cov.className = 'cov';
      const p = Math.round((t.coverage[n.key] || 0) * 100);
      // Alkohol: Produkte ohne Angabe enthalten keinen, „erfasst“ wäre irreführend
      cov.textContent = p < 95 && n.key !== 'alcohol' ? `erfasst ${p} %` : '';
    }
  }
  body.appendChild(table);
  nutrDlg.showModal();
}

$('#nutr-close').addEventListener('click', () => nutrDlg.close());
