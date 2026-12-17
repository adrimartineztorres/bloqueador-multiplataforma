const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { ROOT, loadScript, tick } = require('./helpers');
const { FakeElement } = require('./fake-dom');
const { firefoxManifest, buildZip, listFiles } = require('../tools/package');

const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const chromeManifest = () => JSON.parse(read('manifest.json'));

test('Firefox: el manifiesto arranca con scripts, en el orden que carga background.js', () => {
  const manifest = firefoxManifest(chromeManifest());
  const [, args] = read('background.js').match(/importScripts\?\.\(([^)]*)\)/);
  const imported = [...args.matchAll(/'([^']+)'/g)].map((match) => match[1]);
  assert.deepStrictEqual(manifest.background, { scripts: [...imported, 'background.js'] });
});

test('Firefox: barra lateral, sin permisos de Chrome y con sus ajustes propios', () => {
  const manifest = firefoxManifest(chromeManifest());
  assert.strictEqual(manifest.side_panel, undefined);
  assert.strictEqual(manifest.minimum_chrome_version, undefined);
  assert.strictEqual(manifest.sidebar_action.default_panel, 'panel/panel.html');
  assert.strictEqual(manifest.sidebar_action.open_at_install, false);
  assert.deepStrictEqual([...manifest.permissions].sort(), ['cookies', 'declarativeNetRequest', 'scripting', 'storage']);
  assert.deepStrictEqual(manifest.browser_specific_settings, {
    gecko: {
      id: 'bloqueador-multiplataforma@adrimartineztorres',
      strict_min_version: '140.0',
      data_collection_permissions: { required: ['browsingActivity'] },
    },
    gecko_android: { strict_min_version: '142.0' },
  });
});

test('Firefox: derivar el manifiesto no toca el de Chrome', () => {
  const original = chromeManifest();
  firefoxManifest(original);
  assert.deepStrictEqual(original, chromeManifest());
});

test('Firefox: el zip lleva los mismos archivos y el manifiesto derivado', () => {
  const zip = buildZip(undefined, { firefox: true });
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.strictEqual(zip.readUInt16LE(end + 10), listFiles().length);
  let pos = zip.readUInt32LE(end + 16);
  let manifest;
  for (let i = 0; i < listFiles().length; i += 1) {
    const size = zip.readUInt32LE(pos + 20);
    const nameLength = zip.readUInt16LE(pos + 28);
    const local = zip.readUInt32LE(pos + 42);
    if (zip.toString('utf8', pos + 46, pos + 46 + nameLength) === 'manifest.json') {
      const start = local + 30 + zip.readUInt16LE(local + 26);
      manifest = JSON.parse(zlib.inflateRawSync(zip.subarray(start, start + size)));
    }
    pos += 46 + nameLength;
  }
  assert.deepStrictEqual(manifest, firefoxManifest(chromeManifest()));
});

// Arranca background.js con lo mínimo y devuelve cómo mandarle mensajes.
function loadBackground(dnr, ownUrl) {
  const listeners = {};
  const store = {};
  const calls = { matched: 0, registered: [] };
  const on = (name) => ({ addListener: (fn) => { listeners[name] = fn; } });
  loadScript('background.js', {
    chrome: {
      runtime: { id: 'ext@x', onInstalled: on('installed'), onStartup: on('startup'), onMessage: on('message'), getURL: (file) => `${ownUrl}${file}` },
      storage: {
        local: { get: async () => ({ ...store }), set: async (values) => Object.assign(store, values) },
        onChanged: on('changed'),
      },
      declarativeNetRequest: { updateEnabledRulesets: async () => {}, updateDynamicRules: async () => {}, ...dnr },
      scripting: {
        getRegisteredContentScripts: async () => [],
        registerContentScripts: async (scripts) => calls.registered.push(...scripts),
        unregisterContentScripts: async () => {},
      },
    },
  });
  return { listeners, store, calls };
}

test('Firefox: sin contador en el icono, el arranque registra los scripts igual', async () => {
  const { listeners, calls } = loadBackground({}, 'moz-extension://uuid/');
  listeners.installed();
  await tick();
  assert.ok(calls.registered.some((script) => script.id === 'youtube'));
});

test('Firefox: el popup puede pausar un sitio desde moz-extension y una web no', async () => {
  const { listeners, store } = loadBackground({}, 'moz-extension://uuid/');
  listeners.message({ type: 'pause', host: 'web.es', paused: true }, { id: 'ext@x', url: 'https://web.es/' }, () => {});
  await tick();
  assert.strictEqual(store.paused, undefined);
  listeners.message({ type: 'pause', host: 'web.es', paused: true }, { id: 'ext@x', url: 'moz-extension://uuid/popup/popup.html' }, () => {});
  await tick();
  assert.deepStrictEqual([...store.paused], ['web.es']);
});

test('Firefox: sin consulta de reglas coincidentes, la petición del panel responde sin fallar', async () => {
  const { listeners, store } = loadBackground({}, 'moz-extension://uuid/');
  store.consent = true;
  let answer;
  listeners.message({ type: 'page-poll', tabId: 1 }, { id: 'ext@x', url: 'moz-extension://uuid/panel/panel.html' }, (value) => { answer = value; });
  await tick();
  assert.deepStrictEqual({ ...answer }, { ok: true });
});

// Carga el popup solo con el botón de estadísticas.
async function statsButton(chrome, close) {
  const button = new FakeElement('button');
  loadScript('popup/popup.js', {
    document: { querySelectorAll: () => [], getElementById: (id) => (id === 'stats' ? button : null) },
    chrome: { storage: { local: { get: async () => ({}), set: async () => {} } }, ...chrome },
    close,
  });
  await tick();
  return button;
}

test('Firefox de ordenador: «Estadísticas» abre la barra lateral', async () => {
  let opened = 0;
  const button = await statsButton({ sidebarAction: { open: async () => { opened += 1; } } });
  button.click();
  assert.strictEqual(opened, 1);
});

test('Android: sin panel ni barra lateral ni ventanas, «Estadísticas» abre una pestaña', async () => {
  const steps = [];
  const button = await statsButton({
    runtime: { getURL: (file) => `moz-extension://uuid/${file}` },
    tabs: { query: async () => [{ id: 7 }], create: async (options) => steps.push(options.url) },
  }, () => steps.push('cierra el popup'));
  button.click();
  await tick();
  // Lleva el número de la pestaña de partida y cierra el popup, que en el móvil la tapa entera.
  assert.deepStrictEqual(steps, ['moz-extension://uuid/panel/panel.html?tab=7', 'cierra el popup']);
});

test('Android: sin pestaña de partida, «Estadísticas» abre el panel igualmente', async () => {
  const tabs = [];
  const button = await statsButton({
    runtime: { getURL: (file) => `moz-extension://uuid/${file}` },
    tabs: { query: async () => [], create: async (options) => tabs.push(options.url) },
  }, () => {});
  button.click();
  await tick();
  assert.deepStrictEqual(tabs, ['moz-extension://uuid/panel/panel.html']);
});

// Pinta la vista principal del popup con un navegador que no da el número de la pestaña.
test('sin contador del icono, la cifra «en esta página» se oculta en vez de mostrar 0', async () => {
  const nodes = {};
  const byId = (id) => (nodes[id] ??= new FakeElement('div'));
  loadScript('popup/popup.js', {
    document: { querySelectorAll: () => [], getElementById: (id) => (['page', 'page-card', 'total', 'total-card', 'host', 'pause', 'state', 'status', 'gear', 'options'].includes(id) ? byId(id) : null) },
    chrome: {
      storage: { local: { get: async () => ({}), set: async () => {} }, onChanged: { addListener: () => {} } },
      tabs: { query: async () => [{ id: 1, url: 'https://web.es/' }] },
      action: { getBadgeText: async () => '' },
      declarativeNetRequest: {},
      runtime: {},
    },
  });
  await tick();
  assert.strictEqual(byId('page-card').hidden, true);
  assert.strictEqual(byId('total-card').hidden, true);
});

test('el popup tiene el contenedor que oculta la cifra «en esta página»', () => {
  assert.match(read('popup/popup.html'), /<div id="page-card"><strong id="page">/);
});

test('la release publica los dos zips', () => {
  const workflow = fs.readFileSync(path.join(ROOT, '..', '.github', 'workflows', 'release.yml'), 'utf8');
  assert.match(workflow, /package\.js --firefox/);
  assert.match(workflow, /gh release create [^\n]*extension\.zip extension-firefox\.zip/);
});
