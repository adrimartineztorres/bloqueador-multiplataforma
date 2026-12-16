// Resume cuántas reglas y selectores cambian al regenerar las listas, para ver de un vistazo si la actualización es normal.
// Uso: node tools/summarize-lists.js   (compara con el último commit)
// Si algún archivo cambia más del tope, lo apunta en $GITHUB_OUTPUT (grande=si) para que el workflow no suba la rama.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const FILES = [
  'rules/ads.json', 'rules/privacy.json',
  'cosmetic/generic.css', 'cosmetic/banners.css', 'cosmetic/sites.json', 'cosmetic/banner-sites.json',
];
const BIG_CHANGE = 0.2; // Por encima de este cambio relativo se avisa de que conviene mirar el diff.

// Pasa el contenido de un archivo a una lista comparable: las reglas de red tal cual, una entrada
// por línea en los CSS y una por cada pareja de dominio y selector en los JSON de sitios.
function entries(file, text) {
  if (file.endsWith('.css')) return text.split(/\r?\n/).filter((line) => line.trim());
  const data = JSON.parse(text);
  if (Array.isArray(data)) return data;
  return Object.entries(data).flatMap(([domain, selectors]) => selectors.map((selector) => `${domain}##${selector}`));
}

// Los ids se renumeran al regenerar: una regla es la misma si lo demás coincide.
const ruleKey = ({ id, ...rest }) => JSON.stringify(rest);
const key = (rule) => (typeof rule === 'string' ? rule : ruleKey(rule));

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

function isBig(rows) {
  return rows.some(({ before, added, removed }) => before > 0 && (added + removed) / before > BIG_CHANGE);
}

function summary(rows) {
  const lines = ['### Cambios en las listas', '', '| Archivo | Antes | Ahora | Añadidas | Quitadas |', '|---|---:|---:|---:|---:|'];
  for (const { file, before, after, added, removed } of rows) lines.push(`| \`${file}\` | ${before} | ${after} | +${added} | −${removed} |`);
  if (isBig(rows)) lines.push('', '⚠️ Cambio grande (más del 20 % de un archivo): no se sube la rama. Revisa las listas de origen antes de seguir.');
  return lines.join('\n');
}

function previous(file) {
  try {
    const text = execFileSync('git', ['show', `HEAD:extension/${file}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
    return entries(file, text);
  } catch {
    return [];
  }
}

if (require.main === module) {
  const rows = FILES.map((file) => ({
    file,
    ...compare(previous(file), entries(file, fs.readFileSync(path.join(ROOT, 'extension', file), 'utf8'))),
  }));
  console.log(summary(rows));
  if (isBig(rows) && process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, 'grande=si\n');
}

module.exports = { compare, summary, isBig, entries };
