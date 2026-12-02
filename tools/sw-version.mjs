// Prüft und erneuert die Version des Service Workers (sw.js).
//
// Handys laden ein Update nur, wenn sich sw.js ändert. Deshalb steht dort ein
// Fingerabdruck (HASH) über alle App-Dateien. Ändert sich eine Datei, passt der
// Fingerabdruck nicht mehr, und der Test (tests/unit.mjs) schlägt fehl.
//
//   node tools/sw-version.mjs          prüfen
//   node tools/sw-version.mjs --write  Version erhöhen und Fingerabdruck eintragen

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SW = path.join(ROOT, 'sw.js');

function read() {
  const src = fs.readFileSync(SW, 'utf8');
  const list = src.match(/const FILES = \[([\s\S]*?)\];/);
  const files = [...list[1].matchAll(/'([^']+)'/g)].map((m) => m[1]).filter((f) => f !== './');
  const version = Number((src.match(/const VERSION = 'v(\d+)'/) || [])[1]);
  const hash = (src.match(/const HASH = '([0-9a-f]*)'/) || [])[1] || '';
  return { src, files, version, hash };
}

function fingerprint(files) {
  const h = crypto.createHash('sha256');
  for (const f of [...files].sort()) {
    h.update(f + '\0');
    h.update(fs.readFileSync(path.join(ROOT, f)));
  }
  return h.digest('hex').slice(0, 12);
}

// Gibt eine Liste von Problemen zurück (leer = alles gut).
export function check() {
  const { files, hash } = read();
  const problems = [];
  const js = fs.readdirSync(path.join(ROOT, 'js')).filter((f) => f.endsWith('.js')).map((f) => 'js/' + f);
  for (const f of js) if (!files.includes(f)) problems.push(`${f} fehlt in der Liste FILES in sw.js`);
  for (const f of files) if (!fs.existsSync(path.join(ROOT, f))) problems.push(`${f} steht in sw.js, gibt es aber nicht`);
  if (!problems.length && fingerprint(files) !== hash) {
    problems.push('App-Dateien geändert, aber Version nicht erhöht: node tools/sw-version.mjs --write');
  }
  return problems;
}

function write() {
  const { src, files, version, hash } = read();
  const now = fingerprint(files);
  if (now === hash) { console.log(`Unverändert, Version bleibt v${version}.`); return; }
  const out = src
    .replace(/const VERSION = 'v\d+'/, `const VERSION = 'v${version + 1}'`)
    .replace(/const HASH = '[0-9a-f]*'/, `const HASH = '${now}'`);
  fs.writeFileSync(SW, out);
  console.log(`Version v${version + 1} (Fingerabdruck ${now}).`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  if (process.argv.includes('--write')) write();
  else {
    const p = check();
    console.log(p.length ? p.join('\n') : 'sw.js ist aktuell.');
    if (p.length) process.exitCode = 1;
  }
}
