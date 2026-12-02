// Dialog: Referenz-Lebensmittel im Bundeslebensmittelschlüssel suchen.

import * as refdb from './refdb.js';
import { $, fmt, li, emptyLi } from './ui.js';

const refDlg = $('#ref-dialog');
let refResolve = null;
let refMode = 'all';

// Öffnet die Suche im BLS. mode: 'shop' | 'dish' | 'all'. Ergebnis: Referenz oder null.
export function pickRef(initialQuery = '', mode = 'all') {
  return new Promise((resolve) => {
    refResolve = resolve;
    refMode = mode;
    const s = $('#ref-search');
    s.value = initialQuery;
    renderRefList();
    refDlg.showModal();
    setTimeout(() => s.focus(), 50);
  });
}

function closeRef(result) {
  refDlg.close();
  const r = refResolve;
  refResolve = null;
  if (r) r(result);
}

let refSeq = 0;
async function renderRefList() {
  const ul = $('#ref-list');
  const q = $('#ref-search').value.trim();
  const seq = ++refSeq;
  let items = [];
  try { items = q ? await refdb.search(q, { mode: refMode }) : []; }
  catch (_) { ul.replaceChildren(emptyLi('Nährwertdatenbank nicht verfügbar (offline?).')); return; }
  if (seq !== refSeq) return;
  ul.replaceChildren();
  if (!q) { ul.appendChild(emptyLi(refMode === 'dish' ? 'Gericht oder Beilage eintippen, z. B. Schnitzel, Pommes, Salat.' : 'Lebensmittel eintippen.')); return; }
  if (!items.length) { ul.appendChild(emptyLi('Nichts gefunden.')); return; }
  for (const r of items) ul.appendChild(refLi(r, () => closeRef(r)));
}

export function refLi(r, onClick, extra) {
  return li({
    name: r.name,
    sub: `${r.group} · ${fmt(r.values.kcal || 0)} kcal/100 g` + (r.edible < 1 ? ` · ${fmt(r.edible * 100)} % essbar` : ''),
    onClick,
    ...extra,
  });
}

$('#ref-search').addEventListener('input', () => renderRefList());
$('#ref-cancel').addEventListener('click', () => closeRef(null));
refDlg.addEventListener('cancel', () => closeRef(null));
