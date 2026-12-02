// Tab „Verlauf“, Bereich „Auswertung“, und der Dialog „Alle Nährwerte“.

import * as db from './db.js';
import { localDate, totals, withEstimates } from './calc.js';
import { NUTRIENTS, GROUPS, GROUP_LABELS, fmtAmount } from './nutrients.js';
import * as stats from './stats.js';
import { $, fmt, el, toast, dShort, dLong, pct } from './ui.js';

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

function section(box, title, note) {
  const s = el('section', 'st-card');
  s.appendChild(el('h3', 'st-head', title));
  if (note) s.appendChild(el('p', 'small', note));
  box.appendChild(s);
  return s;
}

function tile(label, value, unit, sub) {
  const t = el('div', 'tile');
  t.appendChild(el('div', 'tile-label', label));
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

export async function renderStats() {
  const box = $('#stats');
  const all = stats.spreadEntries(withEstimates(await db.allEntries()));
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
    box.appendChild(el('p', 'note warn',
      `Hinweis: Du erfasst erst seit ${dLong(firstDate)}. In den ersten ${stats.RAMP_UP_DAYS} Tagen sind die Werte zu niedrig, ` +
      'weil Vorräte fehlen, die du schon vor dem ersten Scan hattest.'));
  }

  // Kennzahlen
  const tiles = el('div', 'tiles');
  tiles.append(
    tile('Ø pro Tag', fmt(s.avg), 'kcal', `${fmt(s.total)} kcal gesamt`),
    tile('Ø ohne Alkohol', fmt(s.avgWithoutAlcohol), 'kcal',
      s.alcohol.kcal > 0 ? `Alkohol: ${fmt(s.alcohol.perDay)} kcal/Tag` : 'kein Alkohol'),
  );
  box.appendChild(tiles);
  const parts = [
    ['Einkauf', s.byType.purchase], ['ohne Barcode', s.byType.loose], ['auswärts', s.byType.meal],
  ].filter(([, v]) => v > 0).map(([l, v]) => `${l} ${fmt(v)}`);
  if (s.byType.waste > 0) parts.push(`weggeworfen −${fmt(s.byType.waste)}`);
  box.appendChild(el('p', 'small', `Zusammensetzung (kcal): ${parts.join(' · ')}`));

  // kcal pro Woche
  const wk = section(box, 'kcal pro Woche', 'Durchschnitt pro Tag in der Woche. Unvollständige Wochen am Rand zählen nur die Tage im Zeitraum.');
  const wMax = Math.max(...s.weeks.map((w) => w.avg), 1);
  for (const w of [...s.weeks].reverse()) {
    wk.appendChild(hbar({
      label: `KW ${w.week}`, sub: `${dShort(w.first)}–${dShort(w.end)}${w.days < 7 ? ` (${w.days} T.)` : ''}`,
      value: w.avg, max: wMax, text: `${fmt(w.avg)} kcal/Tag`,
    }));
  }

  // kcal pro Tag
  if (s.nDays > 1 && s.nDays <= 92) {
    const dc = section(box, 'kcal pro Tag', 'Einkaufstage stechen heraus, weil der Einkauf für mehrere Tage reicht. Aussagekräftiger ist die Woche.');
    dc.appendChild(dayChart(s.perDay, s.avg));
  }

  // Top-Produkte
  const tp = section(box, 'Top-Produkte nach kcal', 'Wo ein Tausch am meisten bringt. Weggeworfenes ist schon abgezogen.');
  if (!s.top.length) tp.appendChild(el('p', 'small', 'Keine Produkte im Zeitraum.'));
  const shown = stTopAll ? s.top.slice(0, 50) : s.top.slice(0, 10);
  const tMax = s.top.length ? s.top[0].kcal : 1;
  shown.forEach((p, i) => {
    const how = p.type === 'meal' ? `${p.count}× auswärts` : `${p.count}× gekauft`;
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
  const al = section(box, 'Alkohol');
  if (s.alcohol.kcal <= 0 && s.alcohol.grams <= 0) {
    al.appendChild(el('p', 'small', 'Kein Alkohol im Zeitraum. Getränke zählen hier, wenn im Produkt „Alkoholisches Getränk“ angehakt ist.'));
  } else {
    const at = el('div', 'tiles');
    at.append(
      tile('kcal aus Getränken', fmt(s.alcohol.perDay), 'kcal/Tag', `${pct(s.alcohol.share)} aller kcal · ${fmt(s.alcohol.kcal)} gesamt`),
      tile('reiner Alkohol', fmt(s.alcohol.gramsPerWeek), 'g/Woche', `${fmt(s.alcohol.grams)} g im Zeitraum`),
    );
    al.appendChild(at);
    const aMax = s.alcohol.top.length ? s.alcohol.top[0].kcal : 1;
    for (const p of s.alcohol.top.slice(0, 5)) {
      al.appendChild(hbar({ label: p.name, sub: `· ${p.count}×`, value: p.kcal, max: aMax, text: `${fmt(p.kcal)} kcal`, cls: 'alc' }));
    }
  }

  // Nährwerte pro Woche
  const nw = section(box, 'Nährwerte pro Woche', 'Durchschnitt pro Tag in der Woche.');
  const avail = NUTRIENTS.filter((n) => n.key !== 'kcal' && s.nutrients.sum[n.key] != null);
  if (!avail.length) {
    nw.appendChild(el('p', 'small', 'Keine Nährwerte im Zeitraum.'));
  } else {
    if (!avail.some((n) => n.key === stNutrient)) stNutrient = avail[0].key;
    const sel = el('select');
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
        label: `KW ${w.week}`, sub: cov < 95 ? `· erfasst ${cov} %` : '',
        value: v, max: nMax, text: `${fmtAmount(v)} ${nu.unit}/Tag`,
      }));
    });
    const b = el('button', 'secondary small-btn st-all', 'Alle Nährwerte (Ø pro Tag)');
    b.type = 'button';
    b.addEventListener('click', () => showNutrients(from, to));
    nw.appendChild(b);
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

  $('#nutr-title').textContent = 'Nährwerte pro Tag';
  $('#nutr-info').textContent =
    `Durchschnitt über ${nDays} ${nDays === 1 ? 'Tag' : 'Tage'} (${dLong(from)} bis ${dLong(to)}). ` +
    'Gekauft minus weggeworfen, plus auswärts. „Erfasst“ = Anteil der kcal, für die der Wert bekannt ist.' +
    (entries.some((e) => e.estimated)
      ? ` ${entries.filter((e) => e.estimated).length} Mahlzeit(en) auswärts ohne Angabe sind aus deinen angegebenen Gerichten geschätzt.`
      : '');

  const body = $('#nutr-body');
  body.replaceChildren();
  const table = document.createElement('table');
  table.className = 'nutr-table';
  for (const g of GROUPS) {
    const th = table.insertRow();
    const c = document.createElement('th');
    c.colSpan = 3;
    c.textContent = GROUP_LABELS[g];
    th.appendChild(c);
    for (const n of NUTRIENTS.filter((x) => x.group === g)) {
      if (t.sum[n.key] == null) continue;
      const r = table.insertRow();
      r.insertCell().textContent = n.label;
      const v = r.insertCell();
      v.className = 'num';
      v.textContent = `${fmtAmount(t.sum[n.key] / nDays)} ${n.unit}`;
      const cov = r.insertCell();
      cov.className = 'cov';
      const p = Math.round((t.coverage[n.key] || 0) * 100);
      cov.textContent = p < 95 ? `erfasst ${p} %` : '';
    }
  }
  body.appendChild(table);
  nutrDlg.showModal();
}

$('#nutr-close').addEventListener('click', () => nutrDlg.close());
