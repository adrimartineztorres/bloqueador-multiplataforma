// Resume cuántas reglas cambian al regenerar las listas, para ver de un vistazo si la actualización es normal.
// Solo informa: no bloquea nada. Uso: node herramientas/resumen-listas.js   (compara con el último commit)
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const FILES = ['rules/anuncios.json', 'rules/privacidad.json'];
const BIG_CHANGE = 0.2; // Por encima de este cambio relativo se avisa de que conviene mirar el diff.

// Los ids se renumeran al regenerar: una regla es la misma si lo demás coincide.
const key = ({ id, ...rest }) => JSON.stringify(rest);

function tally(rules) {
  const counts = new Map();
  for (const rule of rules) counts.set(key(rule), (counts.get(key(rule)) || 0) + 1);
  return counts;
}

function compare(before, after) {
  const a = tally(before);
  const b = tally(after);
  let added = 0;
  let removed = 0;
  for (const [rule, n] of b) added += Math.max(0, n - (a.get(rule) || 0));
  for (const [rule, n] of a) removed += Math.max(0, n - (b.get(rule) || 0));
  return { before: before.length, after: after.length, added, removed };
}

function summary(rows) {
  const lines = ['### Cambios en las reglas', '', '| Archivo | Antes | Ahora | Añadidas | Quitadas |', '|---|---:|---:|---:|---:|'];
  for (const { file, before, after, added, removed } of rows) lines.push(`| \`${file}\` | ${before} | ${after} | +${added} | −${removed} |`);
  const big = rows.some(({ before, added, removed }) => before > 0 && (added + removed) / before > BIG_CHANGE);
  if (big) lines.push('', '⚠️ Cambio grande (más del 20 % de un archivo): mira el diff con calma antes de fusionar.');
  return lines.join('\n');
}

function previous(file) {
  try {
    const text = execFileSync('git', ['show', `HEAD:extension-bloqueadora/${file}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
    return JSON.parse(text);
  } catch {
    return [];
  }
}

if (require.main === module) {
  const rows = FILES.map((file) => ({
    file,
    ...compare(previous(file), JSON.parse(fs.readFileSync(path.join(ROOT, 'extension-bloqueadora', file), 'utf8'))),
  }));
  console.log(summary(rows));
}

module.exports = { compare, summary };
