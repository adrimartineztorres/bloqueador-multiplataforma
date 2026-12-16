const test = require('node:test');
const assert = require('node:assert');
const { loadScript, tick } = require('./helpers');
const { fakeSession } = require('./fake-session');

const OWN = { id: 'ext', url: 'chrome-extension://ext/popup/popup.html' }; // Remitente: el popup o el panel.

function fakeChrome(initial = {}) {
  const store = { consent: true, ...initial };
  const registered = new Map();
  const rulesets = new Set(['bloqueo']);
  const listeners = {};
  const on = (name) => ({ addListener: (fn) => { listeners[name] = fn; } });
  return {
    store, registered, rulesets, listeners,
    chrome: {
      runtime: { id: 'ext', onInstalled: on('installed'), onStartup: on('startup'), onMessage: on('message'), getURL: (path) => path },
      tabs: { onUpdated: on('tabUpdated'), onRemoved: on('tabRemoved') },
      storage: {
        onChanged: on('changed'),
        session: fakeSession(),
        local: {
          get: async (key) => (key in store ? { [key]: store[key] } : {}),
          set: async (values) => Object.assign(store, values),
        },
      },
      scripting: {
        getRegisteredContentScripts: async () => [...registered.values()],
        registerContentScripts: async (scripts) => {
          for (const s of scripts) {
            if (registered.has(s.id)) throw new Error('Duplicate script ID');
            registered.set(s.id, s);
          }
        },
        unregisterContentScripts: async ({ ids }) => ids.forEach((id) => registered.delete(id)),
      },
      declarativeNetRequest: {
        updateEnabledRulesets: async ({ enableRulesetIds = [], disableRulesetIds = [] }) => {
          enableRulesetIds.forEach((id) => rulesets.add(id));
          disableRulesetIds.forEach((id) => rulesets.delete(id));
        },
        setExtensionActionOptions: async () => {},
        updateDynamicRules: async () => {},
      },
    },
  };
}

test('al instalar registra YouTube y Twitch en MAIN y document_start', async () => {
  const fake = fakeChrome();
  loadScript('background.js', { chrome: fake.chrome });
  fake.listeners.installed();
  await tick();
  assert.deepStrictEqual([...fake.registered.keys()].sort(), ['avisos', 'log', 'ocultar', 'sitios', 'sponsor', 'twitch', 'youtube']);
  for (const script of [fake.registered.get('youtube'), fake.registered.get('twitch')]) {
    assert.strictEqual(script.world, 'MAIN');
    assert.strictEqual(script.runAt, 'document_start');
  }
  assert.ok(fake.rulesets.has('bloqueo'));
});

test('desactivar un módulo lo desregistra y desactivar la red quita las reglas', async () => {
  const fake = fakeChrome();
  loadScript('background.js', { chrome: fake.chrome });
  fake.listeners.installed();
  await tick();
  fake.store.settings = { network: false, youtube: false, twitch: true };
  fake.listeners.changed({ settings: {} }, 'local');
  await tick();
  // Los avisos de cookies tienen su propio interruptor y siguen activos.
  assert.deepStrictEqual([...fake.registered.keys()].sort(), ['avisos', 'log', 'sitios', 'sponsor', 'twitch']);
  assert.strictEqual(fake.rulesets.has('bloqueo'), false);
});

test('eventos simultáneos no duplican registros', async () => {
  const fake = fakeChrome();
  const errors = [];
  loadScript('background.js', { chrome: fake.chrome, console: { warn: (...a) => errors.push(a) } });
  fake.listeners.installed();
  fake.listeners.startup();
  await tick();
  assert.deepStrictEqual(errors, []);
  assert.strictEqual(fake.registered.size, 7);
});

test('una entrada de NO_GENERIC acabada en punto no genera patrón de exclusión', async () => {
  const fake = fakeChrome();
  loadScript('background.js', { chrome: fake.chrome, NO_GENERIC: ['music.amazon.', 'marca.com', 'a..b'] });
  fake.listeners.installed();
  await tick();
  assert.deepStrictEqual([...fake.registered.get('ocultar').excludeMatches], ['*://*.marca.com/*']);
});

test('un sitio pausado acabado en punto o mal formado no genera patrones inválidos', async () => {
  const fake = fakeChrome({ paused: ['ejemplo.com.', 'a..b', '.', '', 'marca.com'] });
  loadScript('background.js', { chrome: fake.chrome, NO_GENERIC: [] });
  fake.listeners.installed();
  await tick();
  assert.strictEqual(fake.registered.size, 7);
  for (const script of fake.registered.values()) {
    assert.deepStrictEqual([...script.excludeMatches], ['*://*.ejemplo.com/*', '*://*.marca.com/*']);
  }
});

test('al pausar un sitio acabado en punto se guarda sin el punto y no se duplica', async () => {
  const fake = fakeChrome({ paused: ['ejemplo.com'] });
  fake.chrome.tabs = { reload: async () => {} };
  loadScript('background.js', { chrome: fake.chrome });
  fake.listeners.message({ type: 'pause', host: 'ejemplo.com.', paused: true, tabId: 1 }, OWN);
  await tick();
  assert.deepStrictEqual([...fake.store.paused], ['ejemplo.com']);
  fake.listeners.message({ type: 'pause', host: 'ejemplo.com.', paused: false, tabId: 1 }, OWN);
  await tick();
  assert.deepStrictEqual([...fake.store.paused], []);
});

test('los patrocinios están activados por defecto y se apagan aparte', async () => {
  const fake = fakeChrome();
  loadScript('background.js', { chrome: fake.chrome });
  fake.listeners.installed();
  await tick();
  assert.strictEqual(fake.registered.get('sponsor').world, 'ISOLATED');
  fake.store.settings = { sponsor: false };
  fake.listeners.changed({ settings: {} }, 'local');
  await tick();
  assert.strictEqual(fake.registered.has('sponsor'), false);
});

test('la hoja genérica de ocultación va solo en el marco principal; el resto de scripts, en todos', async () => {
  const fake = fakeChrome();
  loadScript('background.js', { chrome: fake.chrome });
  fake.listeners.installed();
  await tick();
  assert.strictEqual(fake.registered.get('ocultar').allFrames, false);
  assert.strictEqual(fake.registered.get('sitios').allFrames, true);
});

// --- Qué se bloquea en cada página (tarea 3) ---

function withPageLog({ debug = false, matched = [], rules = {} } = {}) {
  const fake = fakeChrome();
  const debugListeners = [];
  if (debug) fake.chrome.declarativeNetRequest.onRuleMatchedDebug = { addListener: (fn) => debugListeners.push(fn) };
  fake.chrome.declarativeNetRequest.getMatchedRules = async ({ tabId, minTimeStamp = 0 }) => ({
    rulesMatchedInfo: matched.filter((info) => info.tabId === tabId && info.timeStamp >= minTimeStamp),
  });
  const fetched = [];
  const context = loadScript(['page-log.js', 'background.js'], {
    chrome: fake.chrome,
    fetch: async (url) => { fetched.push(url); return { json: async () => rules[url] || [] }; },
  });
  // Si el mensaje no se atiende, la prueba falla en medio segundo en vez de colgarse.
  const ask = (message) => Promise.race([
    // Se copia la respuesta: nace en el contexto aislado del script y no es del mismo reino.
    new Promise((resolve) => { fake.listeners.message(message, OWN, (answer) => resolve(JSON.parse(JSON.stringify(answer)))); }),
    new Promise((resolve) => setTimeout(() => resolve('sin respuesta'), 500)),
  ]);
  return { ...fake, context, debugListeners, fetched, ask, PageLog: context.PageLog };
}

test('con el depurador de reglas anota el dominio y el tipo, sin la ruta', async () => {
  const { debugListeners, PageLog } = withPageLog({ debug: true });
  debugListeners[0]({ rule: { ruleId: 1, rulesetId: 'bloqueo' }, request: { tabId: 7, type: 'script', url: 'https://ad.doubleclick.net/x/y?id=9' } });
  await tick();
  const record = await PageLog.read(7);
  assert.deepStrictEqual(Object.keys(record.blocked), ['ad.doubleclick.net']);
  assert.strictEqual(record.blocked['ad.doubleclick.net'].type, 'script');
  assert.doesNotMatch(JSON.stringify(record), /\/x|id=9/);
});

test('las peticiones sin pestaña no crean registro', async () => {
  const { debugListeners, chrome } = withPageLog({ debug: true });
  debugListeners[0]({ rule: { ruleId: 1 }, request: { tabId: -1, type: 'script', url: 'https://a.com/' } });
  debugListeners[0]({ rule: { ruleId: 1 }, request: { type: 'script', url: 'https://a.com/' } });
  await tick();
  assert.strictEqual(chrome.storage.session.data.size, 0);
});

test('las excepciones y las reglas dinámicas no cuentan como bloqueo de la página', async () => {
  const { debugListeners, PageLog } = withPageLog({ debug: true });
  debugListeners[0]({ rule: { ruleId: 1000001, rulesetId: 'anuncios' }, request: { tabId: 7, type: 'script', url: 'https://a.com/' } });
  debugListeners[0]({ rule: { ruleId: 100, rulesetId: '_dynamic' }, request: { tabId: 7, type: 'script', url: 'https://b.com/' } });
  await tick();
  assert.strictEqual(await PageLog.read(7), null);
});

test('domainOfRule saca el dominio de requestDomains o de «||host^» y si no, devuelve null', () => {
  const { context } = withPageLog();
  assert.strictEqual(context.domainOfRule({ condition: { requestDomains: ['ads.example.com'] } }), 'ads.example.com');
  assert.strictEqual(context.domainOfRule({ condition: { urlFilter: '||ads.example.com^' } }), 'ads.example.com');
  assert.strictEqual(context.domainOfRule({ condition: { urlFilter: '||tracker.net/pixel.gif' } }), 'tracker.net');
  assert.strictEqual(context.domainOfRule({ condition: { regexFilter: '^https://x\\.com/' } }), null);
  assert.strictEqual(context.domainOfRule({ condition: { urlFilter: '||ads.*' } }), null);
  assert.strictEqual(context.domainOfRule(undefined), null);
});

const RULES = { 'rules/ads.json': [
  { id: 10, condition: { urlFilter: '||ads.example.com^' } },
  { id: 11, condition: { regexFilter: '^https://x\\.com/' } },
] };

test('labelOfRule: dominio si lo hay y si no, el trozo de dirección que bloquea la regla', () => {
  const { context } = withPageLog();
  assert.strictEqual(context.labelOfRule({ condition: { urlFilter: '||ads.example.com^' } }), 'ads.example.com');
  assert.strictEqual(context.labelOfRule({ condition: { urlFilter: '&ev=PageView&' } }), 'patrón: &ev=PageView&');
  assert.strictEqual(context.labelOfRule({ condition: { urlFilter: '|http://*.track/pixel^' } }), 'patrón: http://*.track/pixel');
  assert.strictEqual(context.labelOfRule({ condition: { regexFilter: '^https://x\\.com/' } }), 'patrón: ^https://x\\.com/');
  assert.strictEqual(context.labelOfRule({ condition: { urlFilter: '/' + 'a'.repeat(80) } }), 'patrón: /' + 'a'.repeat(39) + '…');
  assert.strictEqual(context.labelOfRule({ condition: {} }), null);
  assert.strictEqual(context.labelOfRule(undefined), null);
});

test('page-poll, sin depurador: cuenta las reglas que saltaron con el dominio de su regla', async () => {
  const matched = [
    { tabId: 7, timeStamp: 100, rule: { ruleId: 10, rulesetId: 'anuncios' } },
    { tabId: 7, timeStamp: 200, rule: { ruleId: 10, rulesetId: 'anuncios' } },
    { tabId: 7, timeStamp: 300, rule: { ruleId: 11, rulesetId: 'anuncios' } },
  ];
  const { ask, PageLog } = withPageLog({ matched, rules: RULES });
  await PageLog.reset(7, 'marca.com');
  await PageLog.setMatchedUntil(7, 0);
  assert.deepStrictEqual(await ask({ type: 'page-poll', tabId: 7 }), { ok: true });
  const record = await PageLog.read(7);
  assert.strictEqual(record.blocked['ads.example.com'].n, 2);
  assert.strictEqual(record.blocked['patrón: ^https://x\\.com/'].n, 1);
  assert.strictEqual(record.blocked['otras reglas'], undefined);
  assert.strictEqual(record.matchedUntil, 300);
});

test('page-poll dos veces con las mismas coincidencias no las cuenta de nuevo', async () => {
  const matched = [{ tabId: 7, timeStamp: 100, rule: { ruleId: 10, rulesetId: 'anuncios' } }];
  const { ask, PageLog } = withPageLog({ matched, rules: RULES });
  await PageLog.reset(7, 'marca.com');
  await PageLog.setMatchedUntil(7, 0);
  await ask({ type: 'page-poll', tabId: 7 });
  await ask({ type: 'page-poll', tabId: 7 });
  assert.strictEqual((await PageLog.read(7)).blocked['ads.example.com'].n, 1);
});

test('page-poll no vuelve a leer el archivo de reglas para una regla ya resuelta', async () => {
  const matched = [{ tabId: 7, timeStamp: 100, rule: { ruleId: 10, rulesetId: 'anuncios' } }];
  const { ask, PageLog, fetched } = withPageLog({ matched, rules: RULES });
  await PageLog.reset(7, 'marca.com');
  await PageLog.setMatchedUntil(7, 0);
  await ask({ type: 'page-poll', tabId: 7 });
  matched.push({ tabId: 7, timeStamp: 200, rule: { ruleId: 10, rulesetId: 'anuncios' } });
  await ask({ type: 'page-poll', tabId: 7 });
  assert.strictEqual(fetched.length, 1);
});

test('page-poll con depurador de reglas no consulta nada y dice que va bien', async () => {
  const matched = [{ tabId: 7, timeStamp: 100, rule: { ruleId: 10, rulesetId: 'anuncios' } }];
  const { ask, PageLog } = withPageLog({ debug: true, matched, rules: RULES });
  assert.deepStrictEqual(await ask({ type: 'page-poll', tabId: 7 }), { ok: true });
  assert.strictEqual(await PageLog.read(7), null);
});

test('page-poll responde ok:false si Chrome rechaza la consulta, sin excepción sin capturar', async () => {
  const { ask, chrome } = withPageLog();
  chrome.declarativeNetRequest.getMatchedRules = async () => { throw new Error('quota'); };
  assert.deepStrictEqual(await ask({ type: 'page-poll', tabId: 7 }), { ok: false });
});

test('al empezar a cargar una pestaña se reinicia su registro con el sitio nuevo', async () => {
  const { listeners, PageLog } = withPageLog();
  await PageLog.addBlocked(7, 'a.com');
  await PageLog.addCookie(7, '_ga', 'a.com');
  listeners.tabUpdated(7, { status: 'loading', url: 'https://www.marca.com/x?y=1' }, { url: 'https://www.marca.com/x?y=1' });
  await tick();
  const record = await PageLog.read(7);
  assert.strictEqual(record.host, 'www.marca.com');
  assert.deepStrictEqual([Object.keys(record.blocked), record.cookies], [[], []]);
});

test('una pestaña que no es web se reinicia con el sitio vacío', async () => {
  const { listeners, PageLog } = withPageLog();
  listeners.tabUpdated(7, { status: 'loading', url: 'chrome://extensions/' }, { url: 'chrome://extensions/' });
  listeners.tabUpdated(8, { status: 'loading', url: 'no es una url' }, {});
  await tick();
  assert.strictEqual((await PageLog.read(7)).host, '');
  assert.strictEqual((await PageLog.read(8)).host, '');
});

test('otros cambios de la pestaña no reinician su registro', async () => {
  const { listeners, PageLog } = withPageLog();
  await PageLog.addBlocked(7, 'a.com');
  // Un iframe que carga tarde vuelve a poner la pestaña en «loading» sin cambiar su dirección.
  listeners.tabUpdated(7, { status: 'loading' }, { url: 'https://www.marca.com/' });
  listeners.tabUpdated(7, { status: 'complete' }, { url: 'https://www.marca.com/' });
  listeners.tabUpdated(7, { title: 'Marca' }, { url: 'https://www.marca.com/' });
  await tick();
  assert.strictEqual((await PageLog.read(7)).blocked['a.com'].n, 1);
});

// --- Pausar o permitir vacía la lista de la pestaña antes de recargarla ---

// Pestañas 7 y 8 con bloqueos anotados. Guarda cómo estaba el registro de la pestaña al recargarla.
async function withReload() {
  const page = withPageLog();
  const reloads = [];
  const writes = [];
  const warnings = [];
  page.context.console = { warn: (...args) => warnings.push(args) };
  page.chrome.tabs.reload = async (tabId) => { reloads.push({ tabId, record: await page.PageLog.read(tabId) }); };
  for (const [tabId, host] of [[7, 'www.marca.com'], [8, 'otra.com']]) {
    await page.PageLog.reset(tabId, host);
    await page.PageLog.addBlocked(tabId, 'ads.example.com');
    await page.PageLog.addCookie(tabId, '_ga', host);
  }
  page.chrome.storage.session.onChanged.addListener((changes) => writes.push(...Object.keys(changes)));
  const order = async (message) => { page.listeners.message(message, OWN); await tick(); };
  return { ...page, reloads, writes, warnings, order };
}

const ALLOW = { type: 'allow', domain: 'ads.example.com', site: 'www.marca.com', allowed: true };
const PAUSE = { type: 'pause', host: 'www.marca.com', paused: true };
const RESUME = { ...PAUSE, paused: false };

for (const [name, message] of [['permitir un dominio', ALLOW], ['pausar', PAUSE], ['reanudar', RESUME]]) {
  test(`al ${name}, la lista de la pestaña ya está vacía y con su sitio cuando se recarga`, async () => {
    const { store, PageLog, reloads, writes, warnings, order } = await withReload();
    if (message === RESUME) store.paused = ['www.marca.com'];
    await order({ ...message, tabId: 7 });
    assert.strictEqual(reloads.length, 1);
    const [{ tabId, record }] = reloads;
    assert.strictEqual(tabId, 7);
    assert.strictEqual(record.host, 'www.marca.com');
    assert.deepStrictEqual([Object.keys(record.blocked), record.cookies.length], [[], 0]);
    // Solo se escribe el registro de esa pestaña: la otra conserva lo suyo.
    assert.deepStrictEqual(writes, ['page:7']);
    assert.strictEqual((await PageLog.read(8)).blocked['ads.example.com'].n, 1);
    assert.deepStrictEqual(warnings, []);
  });

  test(`al ${name} sin pestaña no se recarga ni se escribe ningún registro`, async () => {
    const { store, reloads, writes, order } = await withReload();
    if (message === RESUME) store.paused = ['www.marca.com'];
    await order(message);
    assert.ok(store[message.type === 'allow' ? 'allowed' : 'paused']); // La orden sí se ha aplicado.
    assert.deepStrictEqual([reloads, writes], [[], []]);
  });

  test(`al ${name} sin haber aceptado el aviso se recarga sin escribir ningún registro`, async () => {
    const { store, reloads, writes, order } = await withReload();
    store.consent = false;
    await order({ ...message, tabId: 7 });
    assert.deepStrictEqual(reloads.map(({ tabId }) => tabId), [7]);
    assert.deepStrictEqual(writes, []);
  });

  test(`al ${name}, si no se puede vaciar la lista se avisa y se recarga igualmente`, async () => {
    const { PageLog, reloads, warnings, order } = await withReload();
    PageLog.reset = async () => { throw new Error('sin espacio'); };
    await order({ ...message, tabId: 7 });
    assert.deepStrictEqual(reloads.map(({ tabId }) => tabId), [7]);
    assert.strictEqual(warnings.length, 1);
    assert.strictEqual(warnings[0][1].message, 'sin espacio');
  });
}

test('una pestaña sin registro se recarga sin crearle uno', async () => {
  const { PageLog, reloads, writes, order } = await withReload();
  await order({ ...ALLOW, tabId: 9 });
  assert.deepStrictEqual(reloads, [{ tabId: 9, record: null }]);
  assert.deepStrictEqual(writes, []);
  assert.strictEqual(await PageLog.read(9), null);
});

test('al cerrar la pestaña se borra su registro', async () => {
  const { listeners, PageLog } = withPageLog();
  await PageLog.addBlocked(7, 'a.com');
  listeners.tabRemoved(7);
  await tick();
  assert.strictEqual(await PageLog.read(7), null);
});

test('dos consultas solapadas no cuentan dos veces lo mismo', async () => {
  const matched = [{ tabId: 7, timeStamp: 100, rule: { ruleId: 10, rulesetId: 'anuncios' } }];
  const { ask, PageLog } = withPageLog({ matched, rules: RULES });
  await PageLog.reset(7, 'marca.com');
  await PageLog.setMatchedUntil(7, 0);
  await Promise.all([ask({ type: 'page-poll', tabId: 7 }), ask({ type: 'page-poll', tabId: 7 })]);
  assert.strictEqual((await PageLog.read(7)).blocked['ads.example.com'].n, 1);
});

test('una consulta en vuelo no mete en la página nueva lo de la anterior', async () => {
  const matched = [{ tabId: 7, timeStamp: 100, rule: { ruleId: 10, rulesetId: 'anuncios' } }];
  const { ask, PageLog, chrome, listeners } = withPageLog({ matched, rules: RULES });
  await PageLog.reset(7, 'marca.com');
  await PageLog.setMatchedUntil(7, 0);
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const original = chrome.declarativeNetRequest.getMatchedRules;
  chrome.declarativeNetRequest.getMatchedRules = async (query) => { await gate; return original(query); };
  const pending = ask({ type: 'page-poll', tabId: 7 });
  listeners.tabUpdated(7, { status: 'loading', url: 'https://otra.com/' }, { url: 'https://otra.com/' });
  await tick();
  release();
  await pending;
  const record = await PageLog.read(7);
  assert.strictEqual(record.host, 'otra.com');
  assert.deepStrictEqual(Object.keys(record.blocked), []);
});

test('busca versión nueva al instalar, al arrancar y cuando el popup lo pide', async () => {
  const fake = fakeChrome();
  let calls = 0;
  loadScript('background.js', { chrome: fake.chrome, Actualizar: { check: async () => { calls += 1; } } });
  fake.listeners.installed();
  fake.listeners.startup();
  fake.listeners.message({ type: 'check-update' }, OWN);
  await tick();
  assert.strictEqual(calls, 3);
});

test('si la consulta de versión falla, el resto de la extensión sigue', async () => {
  const fake = fakeChrome();
  loadScript('background.js', { chrome: fake.chrome, Actualizar: { check: async () => { throw new Error('sin red'); } } });
  fake.listeners.installed();
  await tick();
  assert.ok(fake.registered.has('youtube'));
});

test('los avisos de cookies llevan su propia hoja, solo en el marco principal, y se apagan con su interruptor', async () => {
  const fake = fakeChrome();
  loadScript('background.js', { chrome: fake.chrome });
  fake.listeners.installed();
  await tick();
  const script = fake.registered.get('avisos');
  assert.deepStrictEqual([...script.css], ['cosmetic/banners.css']);
  assert.strictEqual(script.allFrames, false);
  assert.strictEqual(script.runAt, 'document_start');
  fake.store.settings = { avisos: false };
  fake.listeners.changed({ settings: {} }, 'local');
  await tick();
  assert.strictEqual(fake.registered.has('avisos'), false);
  assert.ok(fake.registered.has('ocultar'));
});

test('los avisos de cookies funcionan aunque se apague el bloqueo de anuncios, y la hoja de anuncios no', async () => {
  const fake = fakeChrome({ settings: { network: false } });
  loadScript('background.js', { chrome: fake.chrome });
  fake.listeners.installed();
  await tick();
  assert.ok(fake.registered.has('avisos'));
  assert.ok(fake.registered.has('sitios')); // Trae los selectores propios de cada sitio.
  assert.strictEqual(fake.registered.has('ocultar'), false);
});

test('los sitios en pausa tampoco ocultan avisos de cookies', async () => {
  const fake = fakeChrome({ paused: ['marca.com'] });
  loadScript('background.js', { chrome: fake.chrome });
  fake.listeners.installed();
  await tick();
  assert.deepStrictEqual([...fake.registered.get('avisos').excludeMatches], ['*://*.marca.com/*']);
});

function cosmetic({ settings, sites, banners }) {
  const fake = fakeChrome({ settings });
  const inserted = [];
  fake.chrome.scripting.insertCSS = async (options) => inserted.push(options);
  loadScript('background.js', {
    chrome: fake.chrome,
    fetch: async (url) => ({ json: async () => (url.includes('banner-sites') ? banners : sites) }),
  });
  const run = async (url) => { fake.listeners.message({ type: 'cosmetic' }, { url, tab: { id: 4 }, frameId: 0 }); await tick(); };
  return { inserted, run };
}

test('los selectores de avisos de cookies de cada sitio se suman a los de anuncios, sin repetir', async () => {
  const { inserted, run } = cosmetic({ sites: { 'uno.com': ['.a', '#x'] }, banners: { 'uno.com': ['#cookies', '#x'], 'otro.com': ['#z'] } });
  await run('https://www.uno.com/');
  assert.strictEqual(inserted.length, 1);
  assert.strictEqual(inserted[0].css, '.a{display:none!important}\n#x{display:none!important}\n#cookies{display:none!important}');
});

test('con los avisos apagados no se leen ni se aplican sus selectores de sitio', async () => {
  const { inserted, run } = cosmetic({ settings: { avisos: false }, sites: { 'uno.com': ['.a'] }, banners: { 'uno.com': ['#cookies'] } });
  await run('https://uno.com/');
  assert.strictEqual(inserted[0].css, '.a{display:none!important}');
});

test('con el bloqueo de anuncios apagado solo se aplican los selectores de avisos', async () => {
  const { inserted, run } = cosmetic({ settings: { network: false }, sites: { 'uno.com': ['.a'] }, banners: { 'uno.com': ['#cookies'] } });
  await run('https://uno.com/');
  assert.strictEqual(inserted[0].css, '#cookies{display:none!important}');
});

// --- Hallazgo 3: una regla con muchos dominios no es de un dominio ---
test('una regla que agrupa varios dominios no da el primero como si fuera el bloqueado', () => {
  const { context } = withPageLog();
  assert.strictEqual(context.domainOfRule({ condition: { requestDomains: ['a.com', 'b.com'] } }), null);
  assert.strictEqual(context.labelOfRule({ condition: { requestDomains: ['a.com', 'b.com', 'c.com'] } }), 'grupo de 3 dominios');
  assert.strictEqual(context.labelOfRule({ condition: { requestDomains: ['a.com'] } }), 'a.com');
});
