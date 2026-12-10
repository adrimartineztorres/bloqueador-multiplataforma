// Convierte listas en formato Adblock (EasyList, EasyPrivacy, Cookie List) a reglas de Chrome y CSS.
// Ante la duda se descarta el filtro: es mejor dejar pasar un anuncio que romper una web.
// Uso: node herramientas/convertir-lista.js <carpeta con easylist.txt, easyprivacy.txt y cookies.txt>
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const MAX_RULES = 30000; // Reglas estáticas que Chrome garantiza a una extensión.
const ALLOW_ID = 1000000; // Las excepciones llevan ids altos para no contarlas como bloqueos.
const TYPES = {
  script: 'script', image: 'image', stylesheet: 'stylesheet', object: 'object',
  xmlhttprequest: 'xmlhttprequest', subdocument: 'sub_frame', ping: 'ping', media: 'media',
  font: 'font', websocket: 'websocket', other: 'other', document: 'main_frame',
};
const COSMETIC = /^([^/|@"^$]*?)#([@?$])?#(.+)$/;
const OPTIONS = /\$(~?[\w-]+(?:=[^,]*)?(?:,~?[\w-]+(?:=[^,]*)?)*)$/;
const HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const PROCEDURAL = /:-abp-|:has-text|:contains|:xpath|:matches-css|:style\(|:remove\(|\+js\(|[{}]|\/\*|^\^/;

function validSelector(selector) {
  if (PROCEDURAL.test(selector)) return false;
  // Un paréntesis o una comilla sin cerrar se tragaría las reglas siguientes.
  const bare = selector.replace(/\\./g, '').replace(/"[^"]*"|'[^']*'/g, '');
  const count = (char) => bare.split(char).length;
  return !/["']/.test(bare) && count('(') === count(')') && count('[') === count(']');
}

function parseNetwork(line) {
  const allow = line.startsWith('@@');
  let pattern = allow ? line.slice(2) : line;
  const match = OPTIONS.exec(pattern);
  if (match) pattern = pattern.slice(0, match.index);

  const condition = {};
  const include = [];
  const exclude = [];
  let popup = false;
  let hide = false;
  for (const option of match ? match[1].split(',') : []) {
    const negated = option.startsWith('~');
    const [name, value] = option.slice(negated ? 1 : 0).split('=');
    if (TYPES[name]) (negated ? exclude : include).push(TYPES[name]);
    else if (name === 'third-party') condition.domainType = negated ? 'firstParty' : 'thirdParty';
    else if (name === 'match-case') condition.isUrlFilterCaseSensitive = true;
    else if (name === 'popup') popup = true;
    else if (allow && (name === 'generichide' || name === 'elemhide')) hide = true;
    else if (name === 'domain' && value) {
      const wanted = [];
      const unwanted = [];
      for (const domain of value.split('|')) {
        const not = domain.startsWith('~');
        const host = not ? domain.slice(1) : domain;
        if (HOST.test(host)) (not ? unwanted : wanted).push(host);
        else if (not) return {}; // Perder una exclusión bloquearía de más.
      }
      if (!wanted.length && !unwanted.length) return {};
      if (!wanted.length && value.split('|').some((d) => !d.startsWith('~'))) return {};
      if (wanted.length) condition.initiatorDomains = wanted;
      if (unwanted.length) condition.excludedInitiatorDomains = unwanted;
    } else if (name !== 'important') return {};
  }

  const host = /^\|\|([a-z0-9.-]+)\^?$/.exec(pattern)?.[1];
  const hidden = allow && host && HOST.test(host) && (hide || include.includes('main_frame')) ? host : null;
  if ((hide || popup) && !include.length && !exclude.length) return { hidden };

  // Solo ASCII; se descartan las expresiones regulares y los patrones que lo abarcan todo.
  if (!/^[\x21-\x7e]{3,}$/.test(pattern) || pattern.startsWith('||*') || /^\/.*\/$/.test(pattern)) return { hidden };

  let action = allow ? 'allow' : 'block';
  let priority = allow ? 2 : 1;
  if (allow && include.includes('main_frame')) {
    action = 'allowAllRequests';
    priority = 3;
    condition.resourceTypes = ['main_frame', 'sub_frame'];
  } else if (include.length) condition.resourceTypes = include;
  else if (exclude.length) {
    // Sin resourceTypes Chrome incluye main_frame: un bloqueo así cerraría la página entera.
    condition.excludedResourceTypes = allow || exclude.includes('main_frame') ? exclude : [...exclude, 'main_frame'];
  }

  const domain = /^\|\|([a-z0-9.-]+)\^$/.exec(pattern)?.[1];
  const groupable = domain && HOST.test(domain) && !condition.initiatorDomains && !condition.excludedInitiatorDomains;
  return { hidden, action, priority, condition, ...(groupable ? { domain } : { pattern }) };
}

function convert(text) {
  const rules = [];
  const groups = new Map();
  const generic = new Set();
  const excepted = new Set();
  const siteExceptions = [];
  const sites = {};
  const noGeneric = new Set();
  let blocks = 0;
  let allows = 0;

  const add = (action, priority, condition) => {
    const id = action === 'block' ? ++blocks : ALLOW_ID + ++allows;
    rules.push({ id, priority, action: { type: action }, condition });
  };

  for (const line of text.split('\n').map((item) => item.trim())) {
    if (!line || line.startsWith('!') || line.startsWith('[')) continue;
    const cosmetic = COSMETIC.exec(line);
    if (cosmetic) {
      const [, domains, kind, selector] = cosmetic;
      const list = domains ? domains.split(',') : [];
      if (kind === '@') {
        excepted.add(selector);
        siteExceptions.push([list, selector]);
      } else if (!kind && validSelector(selector)) {
        if (!list.length) generic.add(selector);
        else if (list.every((domain) => HOST.test(domain))) {
          for (const domain of list) (sites[domain] ||= []).push(selector);
        }
      }
      continue;
    }

    const parsed = parseNetwork(line);
    if (parsed.hidden) noGeneric.add(parsed.hidden);
    if (!parsed.action) continue;
    const { action, priority, condition, domain, pattern } = parsed;
    if (pattern) {
      add(action, priority, { urlFilter: pattern, ...condition });
      continue;
    }
    // Los dominios sueltos con las mismas opciones caben en una sola regla.
    const key = JSON.stringify([action, priority, condition]);
    if (!groups.has(key)) {
      const requestDomains = [];
      groups.set(key, requestDomains);
      add(action, priority, { requestDomains, ...condition });
    }
    groups.get(key).push(domain);
  }

  // La extensión suma en cada página los selectores de sus dominios padre. Una excepción de
  // un dominio quita el selector también de sus padres y de sus subdominios: si no, seguiría oculto.
  const related = (a, b) => a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`);
  for (const [domains, selector] of siteExceptions) {
    // Sin dominio, la excepción vale para todos los sitios.
    for (const domain of Object.keys(sites)) {
      if (domains.length && !domains.some((item) => related(domain, item))) continue;
      sites[domain] = sites[domain].filter((item) => item !== selector);
    }
  }

  return {
    rules,
    generic: [...generic].filter((selector) => !excepted.has(selector)),
    sites,
    noGeneric: [...noGeneric],
  };
}

const hideCss = (selectors) => selectors.map((selector) => `${selector}{display:none!important}`).join('\n');

const USAGE = 'Uso: node herramientas/convertir-lista.js <carpeta con easylist.txt, easyprivacy.txt y cookies.txt>';

// Lee y comprueba una lista. Si algo falla lanza un error y no se escribe nada.
// La lista de avisos de cookies solo aporta selectores para ocultar: sus reglas de red no se usan.
function readList(source, list, { cosmeticOnly = false } = {}) {
  const file = path.join(source, `${list}.txt`);
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    throw new Error(`No se puede leer ${file}. Descarga ${list}.txt en esa carpeta.`);
  }
  if (!text.replace(/^﻿/, '').trimStart().startsWith('[Adblock')) {
    throw new Error(`${list}.txt no es una lista Adblock (debe empezar por «[Adblock»). ¿La descarga falló?`);
  }
  const result = convert(text);
  if (cosmeticOnly) {
    if (!result.generic.length && !Object.keys(result.sites).length) throw new Error(`${list}.txt no da ningún selector. ¿La descarga está incompleta?`);
  } else if (!result.rules.length) {
    throw new Error(`${list}.txt no da ninguna regla. ¿La descarga está incompleta?`);
  }
  return { text, result };
}

function build(source, root = path.join(__dirname, '..', 'extension-bloqueadora')) {
  if (!source) throw new Error(USAGE);
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  };
  const generic = new Set();
  const sites = {};
  const noGeneric = new Set();
  const versions = [];

  // Primero se leen y convierten las dos listas; solo después se escribe.
  const lists = [['easylist', 'anuncios'], ['easyprivacy', 'privacidad']]
    .map(([list, name]) => ({ list, name, ...readList(source, list) }));
  const cookies = { list: 'cookies', ...readList(source, 'cookies', { cosmeticOnly: true }) };

  const own = path.join(__dirname, '..', 'extension-bloqueadora', 'rules.json');
  const total = lists.reduce((sum, { result }) => sum + result.rules.length, JSON.parse(fs.readFileSync(own, 'utf8')).length);
  if (total > MAX_RULES) throw new Error(`Salen ${total} reglas y el límite de Chrome es ${MAX_RULES}.`);

  for (const { list, name, text, result } of lists) {
    write(`rules/${name}.json`, JSON.stringify(result.rules));
    result.generic.forEach((selector) => generic.add(selector));
    for (const [domain, selectors] of Object.entries(result.sites)) (sites[domain] ||= []).push(...selectors);
    result.noGeneric.forEach((domain) => noGeneric.add(domain));
    versions.push(`${list} ${/^! Version: (\S+)/m.exec(text)?.[1] || '?'}`);
    console.log(`${list}: ${result.rules.length} reglas`);
  }

  // Avisos de cookies: aparte, para poder apagarlos y no cargar su hoja si no se quieren.
  write('cosmetic/avisos.css', `${hideCss(cookies.result.generic)}\n`);
  write('cosmetic/avisos-sitios.json', JSON.stringify(Object.fromEntries(
    Object.entries(cookies.result.sites).map(([domain, selectors]) => [domain, [...new Set(selectors)]]),
  )));
  versions.push(`cookies ${/^! Version: (\S+)/m.exec(cookies.text)?.[1] || '?'}`);
  console.log(`avisos de cookies: ${cookies.result.generic.length} genéricos, ${Object.keys(cookies.result.sites).length} sitios`);

  write('cosmetic/generico.css', `${hideCss([...generic])}\n`);
  for (const domain of Object.keys(sites)) sites[domain] = [...new Set(sites[domain])];
  write('cosmetic/sitios.json', JSON.stringify(sites));
  write('cosmetic/excepciones.js', `self.NO_GENERIC = ${JSON.stringify([...noGeneric])};\n`);
  write('rules/AVISO.txt', `Las reglas de anuncios.json, privacidad.json y la carpeta cosmetic/ se generan a partir de
EasyList y EasyPrivacy, (c) The EasyList authors, https://easylist.to/
Licencia CC BY-SA 3.0: https://creativecommons.org/licenses/by-sa/3.0/
Los avisos de cookies (avisos.css y avisos-sitios.json) salen de la Easylist Cookie List,
(c) The EasyList authors, licencia CC BY 3.0: https://creativecommons.org/licenses/by/3.0/
Se han convertido al formato de Chrome y se han omitido los filtros que no se pueden expresar.
Versiones: ${versions.join(', ')}
`);
  console.log(`ocultar: ${generic.size} genéricos, ${Object.keys(sites).length} sitios`);
}

module.exports = { convert, build };
if (require.main === module) {
  if (!process.argv[2]) {
    console.error(USAGE);
    process.exit(1);
  }
  try {
    build(process.argv[2]);
  } catch (error) {
    console.error(`No se ha escrito nada: ${error.message}`);
    process.exit(1);
  }
}
