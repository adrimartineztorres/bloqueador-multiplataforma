const test = require('node:test');
const assert = require('node:assert');
const { loadScript, tick } = require('./helpers');
const { FakeElement } = require('./fake-dom');

async function popup(ids, store = {}, url = 'https://www.marca.com/') {
  const nodes = Object.fromEntries(ids.map((id) => [id, new FakeElement('div')]));
  const sent = [];
  let changed = [];
  loadScript('popup/popup.js', {
    document: {
      querySelectorAll: () => [],
      getElementById: (id) => nodes[id] || null,
      createElement: (tag) => new FakeElement(tag),
    },
    chrome: {
      tabs: { query: async () => [{ id: 3, url }] },
      action: { getBadgeText: async () => '0' },
      runtime: { sendMessage: async (message) => sent.push({ ...message }) },
      storage: {
        onChanged: { addListener: (fn) => changed.push(fn) },
        local: { get: async () => store, set: async (values) => Object.assign(store, values) },
      },
    },
  });
  await tick();
  const change = async (next) => {
    Object.assign(store, next);
    const changes = Object.fromEntries(Object.keys(next).map((key) => [key, { newValue: next[key] }]));
    changed.forEach((fn) => fn(changes, 'local'));
    await tick();
  };
  return { nodes, sent, store, change };
}

const LOG_IDS = ['log', 'clear', 'search', 'filter', 'today'];
const now = Date.now();
const LOG = [
  { t: now - 3000, kind: 'network', detail: 'doubleclick.net', count: 2 },
  { t: now - 2000, kind: 'yt-removed', detail: '', count: 1 },
  { t: now - 1000, kind: 'sponsor', detail: 'Patrocinio 0:10–0:40', count: 1 },
];
const rows = (list) => list.children.filter((li) => li.className !== 'day').map((li) => li.textContent);

test('el registro agrupa por día y pone lo más reciente arriba, con su explicación', async () => {
  const { nodes } = await popup(LOG_IDS, { log: LOG });
  assert.strictEqual(nodes.log.children[0].textContent, 'Hoy');
  const [first, second, third] = rows(nodes.log);
  assert.match(first, /Patrocinio 0:10–0:40/);
  assert.match(second, /YouTube · Anuncios eliminados/);
  assert.match(third, /doubleclick\.net.*×2/);
});

test('el filtro deja solo su tipo y el contador de hoy suma todo lo anotado', async () => {
  const { nodes } = await popup(LOG_IDS, { log: LOG });
  assert.strictEqual(nodes.today.textContent, '4');
  for (const [value, expected] of [['network', /doubleclick/], ['video', /YouTube/], ['sponsor', /Patrocinio/]]) {
    nodes.filter.value = value;
    nodes.filter.listeners.change();
    assert.strictEqual(rows(nodes.log).length, 1, value);
    assert.match(rows(nodes.log)[0], expected);
  }
  nodes.filter.value = 'all';
  nodes.filter.listeners.change();
  assert.strictEqual(rows(nodes.log).length, 3);
});

test('cada fila lleva el tinte de su tipo', async () => {
  const { nodes } = await popup(LOG_IDS, { log: LOG });
  const classes = nodes.log.children.filter((li) => li.className !== 'day').map((li) => li.className);
  assert.deepStrictEqual(classes, ['entry spo', 'entry vid', 'entry net']);
});

test('la búsqueda se combina con el filtro y avisa si no hay coincidencias', async () => {
  const { nodes, change } = await popup(LOG_IDS, { log: LOG });
  nodes.search.value = 'DOUBLE';
  nodes.search.listeners.input();
  assert.strictEqual(rows(nodes.log).length, 1);
  nodes.filter.value = 'video';
  nodes.filter.listeners.change();
  assert.deepStrictEqual(rows(nodes.log), ['Nada coincide con la búsqueda.']);
  // Al llegar algo nuevo se mantienen el filtro y la búsqueda.
  await change({ log: [...LOG, { t: now, kind: 'network', detail: 'otro.com', count: 1 }] });
  assert.deepStrictEqual(rows(nodes.log), ['Nada coincide con la búsqueda.']);
});

test('sin anotaciones lo dice', async () => {
  const { nodes } = await popup(LOG_IDS, { consent: true });
  assert.deepStrictEqual(rows(nodes.log), ['Todavía no hay nada anotado.']);
});

test('lista los sitios en pausa y «Reanudar» los quita sin recargar otra pestaña', async () => {
  const { nodes, sent, change } = await popup(['paused'], { paused: ['marca.com', 'otro.es'] });
  const buttons = nodes.paused.querySelectorAll('button');
  assert.strictEqual(buttons.length, 2);
  assert.strictEqual(buttons[1].attributes['aria-label'], 'Reanudar otro.es');
  buttons[1].click();
  buttons[0].click();
  assert.deepStrictEqual(sent, [
    { type: 'pause', host: 'otro.es', paused: false, tabId: undefined },
    { type: 'pause', host: 'marca.com', paused: false, tabId: 3 },
  ]);
  await change({ paused: [] });
  assert.match(nodes.paused.textContent, /No hay sitios en pausa/);
});

test('«Registro y ajustes» sustituye a la vista principal y «Volver» la recupera', async () => {
  const { nodes } = await popup(['page', 'host', 'total', 'pause', 'gear', 'options', 'back', 'view-main', 'status']);
  nodes.options.hidden = true;
  nodes.gear.click();
  assert.deepStrictEqual([nodes.options.hidden, nodes['view-main'].hidden, nodes.status.hidden], [false, true, true]);
  nodes.back.click();
  assert.deepStrictEqual([nodes.options.hidden, nodes['view-main'].hidden, nodes.status.hidden], [true, false, false]);
});

test('las pestañas muestran un solo panel y se recorren con las flechas', async () => {
  const { nodes } = await popup(['tab-log', 'tab-settings', 'panel-log', 'panel-settings']);
  nodes['tab-settings'].click();
  assert.deepStrictEqual([nodes['panel-log'].hidden, nodes['panel-settings'].hidden], [true, false]);
  assert.strictEqual(nodes['tab-settings'].attributes['aria-selected'], 'true');
  assert.strictEqual(nodes['tab-log'].tabIndex, -1);
  nodes['tab-settings'].listeners.keydown({ key: 'ArrowLeft', preventDefault() {} });
  assert.deepStrictEqual([nodes['panel-log'].hidden, nodes['panel-settings'].hidden], [false, true]);
  assert.strictEqual(nodes['tab-log'].attributes['aria-selected'], 'true');
});

test('reanudar desde la lista no intenta recargar si no hay pestaña', async () => {
  const listeners = {};
  const on = (name) => ({ addListener: (fn) => { listeners[name] = fn; } });
  const reloaded = [];
  const store = { paused: ['otro.es'] };
  loadScript('background.js', {
    chrome: {
      runtime: { id: 'ext', onInstalled: on('installed'), onStartup: on('startup'), onMessage: on('message') },
      storage: { onChanged: on('changed'), local: {
        get: async (key) => (key in store ? { [key]: store[key] } : {}),
        set: async (values) => Object.assign(store, values),
      } },
      scripting: {
        getRegisteredContentScripts: async () => [],
        registerContentScripts: async () => {},
        unregisterContentScripts: async () => {},
      },
      declarativeNetRequest: {
        updateEnabledRulesets: async () => {},
        setExtensionActionOptions: async () => {},
        updateDynamicRules: async () => {},
      },
      tabs: { reload: async (id) => reloaded.push(id) },
    },
  });
  listeners.message({ type: 'pause', host: 'otro.es', paused: false }, { id: 'ext', url: 'chrome-extension://ext/popup/popup.html' });
  await tick();
  assert.deepStrictEqual([...store.paused], []);
  assert.deepStrictEqual(reloaded, []);
});

test('el popup pide comprobar si hay versión nueva y muestra el aviso con su enlace', async () => {
  const update = { version: '1.9.1', url: 'https://github.com/adrimartineztorres/youtube-twitch-ad-blocker/releases/tag/v1.9.1' };
  const { nodes, sent, change } = await popup(['update'], {});
  assert.ok(sent.some((m) => m.type === 'check-update'));
  assert.strictEqual(nodes.update.hidden, true);
  await change({ update });
  assert.strictEqual(nodes.update.hidden, false);
  assert.strictEqual(nodes.update.href, update.url);
  assert.match(nodes.update.textContent, /1\.9\.1/);
  await change({ update: undefined });
  assert.strictEqual(nodes.update.hidden, true);
});

test('con un aviso ya guardado se ve nada más abrir el popup', async () => {
  const update = { version: '2.0.0', url: 'https://github.com/adrimartineztorres/youtube-twitch-ad-blocker/releases/tag/v2.0.0' };
  const { nodes } = await popup(['update'], { update });
  assert.strictEqual(nodes.update.hidden, false);
});

test('el aviso de versión solo se pinta si el enlace es del repositorio del proyecto', async () => {
  const repo = 'https://github.com/adrimartineztorres/youtube-twitch-ad-blocker/releases/tag/v2.0.0';
  for (const url of ['https://phishing.example/descarga', 'javascript:alert(1)', 'https://github.com/otro/repo/releases', undefined]) {
    const { nodes } = await popup(['update'], { update: { version: '99.0', url } });
    assert.strictEqual(nodes.update.hidden, true, String(url));
  }
  const { nodes } = await popup(['update'], { update: { version: '2.0.0', url: repo } });
  assert.strictEqual(nodes.update.hidden, false);
});
