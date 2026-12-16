const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { ROOT, loadScript, tick } = require('./helpers');
const { convert, build } = require('../tools/convert-lists');

const run = (...lines) => convert(['[Adblock Plus 2.0]', '! comentario', ...lines].join('\n'));
const only = (line) => {
  const { rules } = run(line);
  assert.strictEqual(rules.length, 1, line);
  return rules[0];
};

test('agrupa los dominios sueltos en una sola regla por tipo de opciones', () => {
  const { rules } = run('||a.com^', '||b.net^', '||c.com^$third-party', '||d.com^$third-party');
  assert.deepStrictEqual(rules.map((r) => [r.condition.requestDomains, r.condition.domainType]), [
    [['a.com', 'b.net'], undefined],
    [['c.com', 'd.com'], 'thirdParty'],
  ]);
  assert.deepStrictEqual(rules.map((r) => r.id), [1, 2]);
});

test('traduce patrones, tipos, tercero y dominios de origen', () => {
  const rule = only('/banner/ads/*$script,~third-party,domain=uno.com|~sub.uno.com');
  assert.deepStrictEqual(rule, {
    id: 1,
    priority: 1,
    action: { type: 'block' },
    condition: {
      urlFilter: '/banner/ads/*',
      resourceTypes: ['script'],
      domainType: 'firstParty',
      initiatorDomains: ['uno.com'],
      excludedInitiatorDomains: ['sub.uno.com'],
    },
  });
  assert.deepStrictEqual(only('/pixel?$~image,subdocument').condition.resourceTypes, ['sub_frame']);
  assert.deepStrictEqual(only('/pixel?$~image').condition.excludedResourceTypes, ['image', 'main_frame']);
});

test('un bloqueo con solo tipos excluidos no cierra la página entera; una excepción, igual que antes', () => {
  assert.deepStrictEqual(only('.br/ads/$~image').condition.excludedResourceTypes, ['image', 'main_frame']);
  assert.deepStrictEqual(only('/pixel?$~document,~image').condition.excludedResourceTypes, ['main_frame', 'image']);
  const allow = only('@@||ok.com/ads.js$~script');
  assert.strictEqual(allow.action.type, 'allow');
  assert.deepStrictEqual(allow.condition.excludedResourceTypes, ['script']);
});

test('las excepciones permiten, con más prioridad; las de documento, la página entera', () => {
  assert.deepStrictEqual([only('@@||ok.com/ads.js').action.type, only('@@||ok.com/ads.js').priority], ['allow', 2]);
  assert.ok(only('@@||ok.com/ads.js').id > 1000000); // Para no contarlas como bloqueo.
  const page = only('@@||banco.com^$document');
  assert.deepStrictEqual([page.action.type, page.priority], ['allowAllRequests', 3]);
  assert.deepStrictEqual(page.condition.resourceTypes, ['main_frame', 'sub_frame']);
});

test('descarta lo que Chrome no puede expresar en vez de bloquear de más', () => {
  const { rules } = run(
    '/ads[0-9]+/', '||a.com^$popup', '||b.com^$csp=script-src', '||c.com^$redirect=noop.js',
    '||d.com^$domain=google.*', '||ñ.com/x', '||*ads', 'x$badfilter', '||e.com^$desconocida',
  );
  assert.deepStrictEqual(rules, []);
  // popup acompañado de otro tipo conserva ese tipo.
  assert.deepStrictEqual(only('||f.com^$popup,script').condition.resourceTypes, ['script']);
});

test('separa las reglas de ocultar: genéricas, por sitio y excepciones', () => {
  const result = run(
    '##.anuncio', '##.banner', '##.perdonado', 'uno.com#@#.perdonado',
    'uno.com,dos.com##.lateral', '~tres.com##.raro', 'cuatro.*##.raro2',
    'uno.com#?#div:-abp-has(.x)', '##div:-abp-contains(a)', '##.mala{color:red}',
    '@@||limpio.com^$generichide', '@@||nada.com^$elemhide',
  );
  assert.deepStrictEqual(result.generic, ['.anuncio', '.banner']);
  assert.deepStrictEqual(result.sites, { 'uno.com': ['.lateral'], 'dos.com': ['.lateral'] });
  assert.deepStrictEqual(result.noGeneric, ['limpio.com', 'nada.com']);
  assert.deepStrictEqual(result.rules, []);
});

test('las excepciones de ocultar solo aceptan dominios bien formados', () => {
  assert.deepStrictEqual(run('@@||music.amazon.^$generichide').noGeneric, []);
  assert.deepStrictEqual(run('@@||music.amazon.^$generichide', '@@||music.amazon.es^$generichide').noGeneric, ['music.amazon.es']);
});

test('los archivos generados están dentro de los límites de Chrome y no tocan el vídeo', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  let total = 0;
  for (const { id, path: file } of manifest.declarative_net_request.rule_resources) {
    const rules = JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    assert.strictEqual(new Set(rules.map((r) => r.id)).size, rules.length, id);
    total += rules.length;
    for (const rule of rules.filter((r) => r.action.type === 'block')) {
      for (const domain of rule.condition.requestDomains || []) {
        assert.ok(!/^(youtube\.com|googlevideo\.com|twitch\.tv|ttvnw\.net|jtvnw\.net)$/.test(domain), domain);
      }
    }
  }
  assert.deepStrictEqual(manifest.declarative_net_request.rule_resources.map((r) => r.id), ['bloqueo', 'anuncios', 'privacidad']);
  assert.ok(total > 1000 && total <= 30000, `reglas: ${total}`);
});

// Carpeta temporal con las listas de entrada y una salida vacía; se borra al acabar la prueba.
function workspace(t, lists) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'convertir-lista-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const source = path.join(dir, 'listas');
  const out = path.join(dir, 'salida');
  fs.mkdirSync(source);
  fs.mkdirSync(out);
  for (const [name, text] of Object.entries(lists)) fs.writeFileSync(path.join(source, `${name}.txt`), text);
  return { source, out };
}

const EASYLIST = '[Adblock Plus 2.0]\n! Version: 202612080000\n||anuncio.com^\n##.banner\nuno.com##.lateral\n@@||limpio.com^$generichide\n';
const EASYPRIVACY = '[Adblock Plus 2.0]\n! Version: 202612080001\n||rastreo.com^\n/pixel?$image\n';
const COOKIES = '[Adblock Plus 2.0]\n! Version: 202612080002\n##.cookie-banner\nuno.com###consent\n||ignorada.com^\n';

test('el conversor sin listas válidas no escribe nada', (t) => {
  const cases = [
    [{ easylist: EASYLIST }, /easyprivacy\.txt/],
    [{ easyprivacy: EASYPRIVACY }, /easylist\.txt/],
    [{ easylist: EASYLIST, easyprivacy: '', cookies: COOKIES }, /no es una lista Adblock/],
    [{ easylist: '<!DOCTYPE html><html><body>Error</body></html>', easyprivacy: EASYPRIVACY, cookies: COOKIES }, /no es una lista Adblock/],
    [{ easylist: EASYLIST, easyprivacy: '[Adblock Plus 2.0]\n! solo comentarios\n', cookies: COOKIES }, /ninguna regla/],
    [{ easylist: EASYLIST, easyprivacy: EASYPRIVACY }, /cookies\.txt/],
    [{ easylist: EASYLIST, easyprivacy: EASYPRIVACY, cookies: '<!DOCTYPE html><html></html>' }, /no es una lista Adblock/],
    [{ easylist: EASYLIST, easyprivacy: EASYPRIVACY, cookies: '[Adblock Plus 2.0]\n||solo-red.com^\n' }, /ningún selector/],
  ];
  for (const [lists, message] of cases) {
    const { source, out } = workspace(t, lists);
    assert.throws(() => build(source, out), message);
    assert.deepStrictEqual(fs.readdirSync(out), [], Object.keys(lists).join(', '));
  }
  assert.throws(() => build(undefined, os.tmpdir()), /^Error: Uso: /);
});

test('el conversor con listas válidas escribe las reglas, la ocultación y el aviso', (t) => {
  const { source, out } = workspace(t, { easylist: EASYLIST, easyprivacy: EASYPRIVACY, cookies: COOKIES });
  t.mock.method(console, 'log', () => {});
  build(source, out);
  const read = (file) => fs.readFileSync(path.join(out, file), 'utf8');
  assert.deepStrictEqual(fs.readdirSync(out).sort(), ['cosmetic', 'rules']);
  assert.deepStrictEqual(fs.readdirSync(path.join(out, 'rules')).sort(), ['NOTICE.txt', 'ads.json', 'privacy.json']);
  assert.deepStrictEqual(fs.readdirSync(path.join(out, 'cosmetic')).sort(), ['banner-sites.json', 'banners.css', 'exceptions.js', 'generic.css', 'sites.json']);
  assert.deepStrictEqual(JSON.parse(read('rules/ads.json')), convert(EASYLIST).rules);
  assert.deepStrictEqual(JSON.parse(read('rules/privacy.json')), convert(EASYPRIVACY).rules);
  assert.strictEqual(read('cosmetic/generic.css'), '.banner{display:none!important}\n');
  assert.deepStrictEqual(JSON.parse(read('cosmetic/sites.json')), { 'uno.com': ['.lateral'] });
  assert.strictEqual(read('cosmetic/exceptions.js'), 'self.NO_GENERIC = ["limpio.com"];\n');
  // Los avisos de cookies solo se ocultan: sus reglas de red no se usan.
  assert.strictEqual(read('cosmetic/banners.css'), '.cookie-banner{display:none!important}\n');
  assert.deepStrictEqual(JSON.parse(read('cosmetic/banner-sites.json')), { 'uno.com': ['#consent'] });
  assert.match(read('rules/NOTICE.txt'), /Versiones: easylist 202612080000, easyprivacy 202612080001, cookies 202612080002/);
});

function background({ store = {}, sites = {} } = {}) {
  store.consent ??= true;
  const listeners = {};
  const on = (name) => ({ addListener: (fn) => { listeners[name] = fn; } });
  const registered = new Map();
  const rulesets = new Set();
  const inserted = [];
  loadScript('background.js', {
    importScripts: () => {},
    NO_GENERIC: ['limpio.com'],
    fetch: async () => ({ json: async () => sites }),
    setTimeout: (fn) => setTimeout(fn, 0),
    chrome: {
      runtime: { onInstalled: on('installed'), onStartup: on('startup'), onMessage: on('message'), getURL: (p) => p },
      storage: { onChanged: on('changed'), local: {
        get: async (key) => (key in store ? { [key]: store[key] } : {}),
        set: async (values) => Object.assign(store, values),
      } },
      scripting: {
        getRegisteredContentScripts: async () => [...registered.values()],
        registerContentScripts: async (scripts) => scripts.forEach((s) => registered.set(s.id, s)),
        unregisterContentScripts: async ({ ids }) => ids.forEach((id) => registered.delete(id)),
        insertCSS: async (options) => inserted.push(options),
      },
      declarativeNetRequest: {
        updateEnabledRulesets: async ({ enableRulesetIds = [], disableRulesetIds = [] }) => {
          enableRulesetIds.forEach((id) => rulesets.add(id));
          disableRulesetIds.forEach((id) => rulesets.delete(id));
        },
        setExtensionActionOptions: async () => {},
        updateDynamicRules: async () => {},
        onRuleMatchedDebug: on('matched'),
      },
    },
  });
  return { store, listeners, registered, rulesets, inserted };
}

test('con la red activada enciende las tres listas y la ocultación; apagada, nada', async () => {
  const { store, listeners, registered, rulesets } = background();
  listeners.installed();
  await tick();
  assert.deepStrictEqual([...rulesets], ['bloqueo', 'anuncios', 'privacidad']);
  assert.deepStrictEqual([...registered.get('ocultar').css], ['cosmetic/generic.css']);
  assert.deepStrictEqual([...registered.get('ocultar').excludeMatches], ['*://*.limpio.com/*']);
  assert.ok(registered.has('sitios'));
  store.settings = { network: false, avisos: false };
  listeners.changed({ settings: {} }, 'local');
  await tick();
  assert.strictEqual(rulesets.size, 0);
  assert.strictEqual(registered.has('ocultar') || registered.has('sitios'), false);
});

test('inyecta en cada marco solo los selectores de su sitio y sus dominios padre', async () => {
  const { listeners, inserted } = background({ sites: { 'uno.com': ['.a'], 'www.uno.com': ['.b'], 'otro.com': ['.c'] } });
  listeners.message({ type: 'cosmetic' }, { url: 'https://www.uno.com/x', tab: { id: 4 }, frameId: 2 });
  listeners.message({ type: 'cosmetic' }, { url: 'https://sin-reglas.com/', tab: { id: 5 }, frameId: 0 });
  await tick();
  assert.strictEqual(inserted.length, 1);
  assert.deepStrictEqual([inserted[0].target.tabId, [...inserted[0].target.frameIds]], [4, [2]]);
  assert.strictEqual(inserted[0].css, '.b{display:none!important}\n.a{display:none!important}');
});

test('cuenta por lista: privacidad es rastreador y las excepciones no son bloqueos', async () => {
  const { store, listeners } = background();
  const hit = (rulesetId, ruleId) => listeners.matched({ rule: { rulesetId, ruleId }, request: { url: 'https://x.com/' } });
  hit('anuncios', 1);
  hit('privacidad', 1);
  hit('bloqueo', 2);
  hit('bloqueo', 1);
  hit('anuncios', 1000001);
  hit('_dynamic', 1);
  await tick();
  await tick();
  assert.deepStrictEqual([store.stats.ads, store.stats.trackers], [2, 2]);
});

test('una excepción de ocultar sin dominio también quita el selector de los sitios', () => {
  assert.deepStrictEqual(run('uno.com##.lateral', 'uno.com##.otro', '#@#.lateral').sites, { 'uno.com': ['.otro'] });
});

test('una excepción de un subdominio quita el selector del dominio padre y de sus subdominios, en cualquier orden', () => {
  const esperado = {
    'ejemplo.com': ['.otro'], 'foro.ejemplo.com': [], 'a.foro.ejemplo.com': [], 'otroejemplo.com': ['.x'],
  };
  const reglas = ['ejemplo.com##.x', 'ejemplo.com##.otro', 'a.foro.ejemplo.com##.x', 'otroejemplo.com##.x', 'foro.ejemplo.com##.x'];
  assert.deepStrictEqual(run(...reglas, 'foro.ejemplo.com#@#.x').sites, esperado);
  assert.deepStrictEqual(run('foro.ejemplo.com#@#.x', ...reglas).sites, esperado);
});

test('el conversor no escribe nada si las reglas no caben en Chrome', (t) => {
  const many = Array.from({ length: 30001 }, (_, i) => `/anuncio-${i}/*`).join('\n');
  const { source, out } = workspace(t, { easylist: `[Adblock Plus 2.0]\n${many}\n`, easyprivacy: EASYPRIVACY, cookies: COOKIES });
  assert.throws(() => build(source, out), /límite de Chrome/);
  assert.deepStrictEqual(fs.readdirSync(out), []);
});

test('un selector repetido en las dos listas se guarda una sola vez', (t) => {
  const { source, out } = workspace(t, { easylist: EASYLIST, easyprivacy: `${EASYPRIVACY}uno.com##.lateral\n`, cookies: COOKIES });
  t.mock.method(console, 'log', () => {});
  build(source, out);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(out, 'cosmetic/sites.json'), 'utf8')), { 'uno.com': ['.lateral'] });
});

test('el resumen cuenta reglas añadidas y quitadas sin fiarse de los ids', () => {
  const { compare, summary } = require('../tools/summarize-lists');
  const block = (id, urlFilter) => ({ id, priority: 1, action: { type: 'block' }, condition: { urlFilter } });
  const antes = [block(1, 'a'), block(2, 'b'), block(3, 'c')];
  const ahora = [block(1, 'b'), block(2, 'c'), block(3, 'd')]; // ids renumerados: a sale, d entra
  assert.deepStrictEqual(compare(antes, ahora), { before: 3, after: 3, added: 1, removed: 1 });
  assert.match(summary([{ file: 'x.json', before: 3, after: 3, added: 1, removed: 1 }]), /\| `x\.json` \| 3 \| 3 \| \+1 \| −1 \|/);
  assert.match(summary([{ file: 'x.json', before: 10, after: 10, added: 3, removed: 0 }]), /Cambio grande/);
  assert.doesNotMatch(summary([{ file: 'x.json', before: 100, after: 101, added: 1, removed: 0 }]), /Cambio grande/);
});

test('un cambio de más del 20 % marca la actualización como grande y el workflow no sube la rama', () => {
  const { isBig } = require('../tools/summarize-lists');
  assert.strictEqual(isBig([{ before: 100, added: 21, removed: 0 }]), true);
  assert.strictEqual(isBig([{ before: 100, added: 10, removed: 10 }]), false);
  assert.strictEqual(isBig([{ before: 0, added: 50, removed: 0 }]), false); // sin reglas previas no hay con qué comparar
  const wf = fs.readFileSync(path.join(__dirname, '..', '.github/workflows/lists.yml'), 'utf8');
  const parar = wf.indexOf("steps.resumen.outputs.grande == 'si'");
  const subir = wf.indexOf('Sube la rama');
  assert.ok(parar > 0 && parar < subir, 'el paso que para debe ir antes de subir la rama');
});

// Compara dos versiones del mismo archivo como hace el resumen.
function change(file, before, after) {
  const { compare, entries, isBig } = require('../tools/summarize-lists');
  const row = compare(entries(file, before), entries(file, after));
  return { ...row, big: isBig([row]) };
}

const css = (selectors) => `${selectors.map((selector) => `${selector}{display:none!important}`).join('\n')}\n`;
const numbered = (n) => Array.from({ length: n }, (_, i) => `.aviso-${i}`);

test('el resumen marca como grande una hoja de ocultar que pierde la mayoría de sus selectores', () => {
  const before = css(numbered(10));
  for (const file of ['cosmetic/banners.css', 'cosmetic/generic.css']) {
    assert.deepStrictEqual(change(file, before, css(numbered(2))), { before: 10, after: 2, added: 0, removed: 8, big: true });
    assert.deepStrictEqual(change(file, before, '\n'), { before: 10, after: 0, added: 0, removed: 10, big: true });
  }
});

test('el resumen marca como grande un JSON de sitios recortado, aunque conserve todos los dominios', () => {
  const before = JSON.stringify({ 'uno.com': numbered(9), 'dos.com': ['.aviso-0'] });
  for (const file of ['cosmetic/sites.json', 'cosmetic/banner-sites.json']) {
    const after = JSON.stringify({ 'uno.com': ['.aviso-0'], 'dos.com': ['.aviso-0'] });
    assert.deepStrictEqual(change(file, before, after), { before: 10, after: 2, added: 0, removed: 8, big: true });
    // El mismo selector en otro dominio es otra entrada.
    const moved = JSON.stringify({ 'uno.com': numbered(9), 'tres.com': ['.aviso-0'] });
    assert.deepStrictEqual(change(file, before, moved), { before: 10, after: 10, added: 1, removed: 1, big: false });
  }
});

test('un cambio pequeño en lo que se oculta no se marca como grande', () => {
  const small = { before: 10, after: 9, added: 0, removed: 1, big: false };
  assert.deepStrictEqual(change('cosmetic/banners.css', css(numbered(10)), css(numbered(9))), small);
  const sites = (n) => JSON.stringify({ 'uno.com': numbered(n) });
  assert.deepStrictEqual(change('cosmetic/sites.json', sites(10), sites(9)), small);
});

test('el mismo contenido en otro orden o con otros saltos de línea no cuenta como cambio', () => {
  const same = { before: 4, after: 4, added: 0, removed: 0, big: false };
  const reordered = css(numbered(4).reverse());
  assert.deepStrictEqual(change('cosmetic/generic.css', css(numbered(4)), reordered), same);
  assert.deepStrictEqual(change('cosmetic/generic.css', css(numbered(4)), reordered.replaceAll('\n', '\r\n')), same);
  const before = JSON.stringify({ 'uno.com': ['.a', '.b'], 'dos.com': ['.c', '.d'] });
  const after = JSON.stringify({ 'dos.com': ['.d', '.c'], 'uno.com': ['.b', '.a'] });
  assert.deepStrictEqual(change('cosmetic/sites.json', before, after), same);
});

test('el resumen incluye los seis archivos que regenera la actualización', () => {
  // Sin GITHUB_OUTPUT: en la actualización semanal, la prueba no debe escribir en la salida del paso.
  const { GITHUB_OUTPUT, ...env } = process.env;
  const output = execFileSync(process.execPath, [path.join(__dirname, '../tools/summarize-lists.js')], { encoding: 'utf8', env });
  assert.deepStrictEqual([...output.matchAll(/^\| `([^`]+)`/gm)].map((match) => match[1]), [
    'rules/ads.json', 'rules/privacy.json',
    'cosmetic/generic.css', 'cosmetic/banners.css', 'cosmetic/sites.json', 'cosmetic/banner-sites.json',
  ]);
});
