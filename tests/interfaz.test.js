const test = require('node:test');
const assert = require('node:assert');
const { loadScript, tick } = require('./helpers');
const { FakeElement } = require('./fake-dom');

function background(store = {}) {
  store.consent ??= true;
  const listeners = {};
  const on = (name) => ({ addListener: (fn) => { listeners[name] = fn; } });
  const dynamic = new Map();
  const registered = new Map();
  const reloaded = [];
  loadScript('background.js', {
    chrome: {
      runtime: { id: 'ext', onInstalled: on('installed'), onStartup: on('startup'), onMessage: on('message') },
      storage: { onChanged: on('changed'), local: {
        get: async (key) => (key in store ? { [key]: store[key] } : {}),
        set: async (values) => Object.assign(store, values),
      } },
      scripting: {
        getRegisteredContentScripts: async () => [...registered.values()],
        registerContentScripts: async (scripts) => scripts.forEach((s) => registered.set(s.id, s)),
        unregisterContentScripts: async ({ ids }) => ids.forEach((id) => registered.delete(id)),
      },
      declarativeNetRequest: {
        updateEnabledRulesets: async () => {},
        setExtensionActionOptions: async () => {},
        updateDynamicRules: async ({ removeRuleIds = [], addRules = [] }) => {
          removeRuleIds.forEach((id) => dynamic.delete(id));
          addRules.forEach((rule) => dynamic.set(rule.id, rule));
        },
      },
      tabs: { reload: async (id) => reloaded.push({ id, rules: dynamic.size, paused: dynamic.has(1) }) },
    },
  });
  const pause = async (host, paused) => {
    listeners.message({ type: 'pause', host, paused, tabId: 3 }, { id: 'ext', url: 'chrome-extension://ext/popup/popup.html' });
    await tick();
  };
  return { store, dynamic, registered, reloaded, pause };
}

test('pausar un sitio permite sus peticiones, excluye los scripts y recarga la pestaña', async () => {
  const { store, dynamic, registered, reloaded, pause } = background();
  await pause('youtube.com', true);
  assert.deepStrictEqual([...store.paused], ['youtube.com']);
  const rule = dynamic.get(1);
  assert.strictEqual(rule.action.type, 'allowAllRequests');
  assert.deepStrictEqual([...rule.condition.requestDomains], ['youtube.com']);
  assert.ok(rule.priority > 1);
  assert.deepStrictEqual([...registered.get('youtube').excludeMatches], ['*://*.youtube.com/*']);
  assert.deepStrictEqual(reloaded, [{ id: 3, rules: dynamic.size, paused: true }]); // Recarga con la regla ya puesta.
});

test('reanudar quita la regla y las exclusiones', async () => {
  const { store, dynamic, registered, pause } = background({ paused: ['marca.com'] });
  await pause('marca.com', false);
  assert.deepStrictEqual([...store.paused], []);
  assert.strictEqual(dynamic.has(1), false);
  assert.strictEqual(registered.get('youtube').excludeMatches, undefined);
});

test('reanudar en un subdominio quita la pausa del dominio que lo cubre', async () => {
  const { store, dynamic, pause } = background({ paused: ['marca.com', 'otro.es'] });
  await pause('foro.marca.com', false);
  assert.deepStrictEqual([...store.paused], ['otro.es']);
  assert.deepStrictEqual([...dynamic.get(1).condition.requestDomains], ['otro.es']);
});

test('una dirección IP se excluye sin comodín, que Chrome rechazaría', async () => {
  const { registered, pause } = background();
  await pause('192.168.1.1', true);
  assert.deepStrictEqual([...registered.get('twitch').excludeMatches], ['*://192.168.1.1/*']);
});

async function popup({ url = 'https://www.marca.com/futbol', badge = '23', store = {}, declarativeNetRequest } = {}) {
  const nodes = Object.fromEntries(['host', 'page', 'total', 'total-label', 'pause', 'gear', 'options', 'state', 'status'].map((id) => [id, new FakeElement('div')]));
  nodes.options.hidden = true;
  const sent = [];
  let changed;
  loadScript('popup/popup.js', {
    document: { querySelectorAll: () => [], getElementById: (id) => nodes[id] || null },
    chrome: {
      tabs: { query: async () => [{ id: 3, url }] },
      declarativeNetRequest,
      action: { getBadgeText: async () => badge },
      runtime: { sendMessage: async (message) => sent.push({ ...message }) },
      storage: {
        onChanged: { addListener: (fn) => { changed = fn; } },
        local: { get: async () => store, set: async () => {} },
      },
    },
  });
  await tick();
  return { nodes, sent, change: (next) => {
    Object.assign(store, next);
    changed(Object.fromEntries(Object.keys(next).map((key) => [key, {}])), 'local');
  } };
}

test('muestra el sitio, los bloqueos de esta página y el total, y se actualiza', async () => {
  const { nodes, change } = await popup({ store: { stats: { ads: 1400, trackers: 82 } } });
  assert.strictEqual(nodes.host.textContent, 'marca.com');
  assert.strictEqual(nodes.page.textContent, '23');
  assert.strictEqual(nodes.total.textContent, (1482).toLocaleString('es'));
  change({ stats: { ads: 1401, trackers: 82 } });
  await tick();
  assert.strictEqual(nodes.total.textContent, (1483).toLocaleString('es'));
});

test('sin bloqueos enseña cero, y el botón pide pausar este sitio', async () => {
  const { nodes, sent } = await popup({ badge: '' });
  assert.strictEqual(nodes.page.textContent, '0');
  assert.strictEqual(nodes.pause.textContent, 'Pausar en este sitio');
  nodes.pause.click();
  assert.deepStrictEqual(sent, [{ type: 'pause', host: 'marca.com', paused: true, tabId: 3 }]);
});

test('en un sitio pausado lo dice y el botón reanuda', async () => {
  const { nodes, sent } = await popup({ store: { paused: ['marca.com'] } });
  assert.strictEqual(nodes.pause.textContent, 'Reanudar en este sitio');
  nodes.pause.click();
  assert.strictEqual(sent[0].paused, false);
});

test('en un subdominio de un sitio pausado lo dice y el botón reanuda', async () => {
  const { nodes, sent } = await popup({ url: 'https://foro.marca.com/', store: { paused: ['marca.com'] } });
  assert.strictEqual(nodes.pause.textContent, 'Reanudar en este sitio');
  nodes.pause.click();
  assert.deepStrictEqual(sent, [{ type: 'pause', host: 'foro.marca.com', paused: false, tabId: 3 }]);
});

test('un dominio que solo termina igual no cuenta como pausado', async () => {
  const { nodes } = await popup({ url: 'https://nomarca.com/', store: { paused: ['marca.com'] } });
  assert.strictEqual(nodes.pause.textContent, 'Pausar en este sitio');
});

test('instalada desde la tienda, el total enseña una raya en vez de un 0 fijo', async () => {
  const { nodes } = await popup({ store: { stats: { ads: 0, trackers: 0 } }, declarativeNetRequest: {} });
  assert.strictEqual(nodes.total.textContent, '—');
  assert.strictEqual(nodes.total.title, 'Chrome no da este dato a las extensiones instaladas');
});

test('cargada descomprimida, el total sigue enseñando la cifra', async () => {
  const dnr = { onRuleMatchedDebug: { addListener: () => {} } };
  const { nodes } = await popup({ store: { stats: { ads: 5, trackers: 2 } }, declarativeNetRequest: dnr });
  assert.strictEqual(nodes.total.textContent, (7).toLocaleString('es'));
  assert.strictEqual(nodes['total-label'].textContent, 'en total');
});

test('sin dato de red, el rótulo bajo la raya dice que el total no está disponible', async () => {
  const { nodes } = await popup({ declarativeNetRequest: {} });
  assert.strictEqual(nodes['total-label'].textContent, 'total no disponible');
});

test('en un sitio pausado, el nombre del sitio lo indica', async () => {
  const { nodes } = await popup({ store: { paused: ['marca.com'] } });
  assert.strictEqual(nodes.host.textContent, 'marca.com');
  assert.strictEqual(nodes.state.textContent, 'En pausa');
  assert.strictEqual(nodes.status.attributes['data-state'], 'paused');
});

test('con el bloqueo de anuncios apagado lo indica, y se repinta al cambiar los ajustes', async () => {
  const { nodes, change } = await popup({ store: { settings: { network: false } } });
  assert.strictEqual(nodes.state.textContent, 'Desactivado');
  change({ settings: { network: true } });
  await tick();
  assert.strictEqual(nodes.state.textContent, 'Protegido');
});

test('el host se muestra sin «www.» ni punto final, y así se pausa', async () => {
  const { nodes, sent } = await popup({ url: 'https://www.marca.com./futbol' });
  assert.strictEqual(nodes.host.textContent, 'marca.com');
  nodes.pause.click();
  assert.strictEqual(sent[0].host, 'marca.com');
});

test('las opciones de cada categoría de patrocinios se entienden solas', async () => {
  const container = new FakeElement('div');
  const created = [];
  loadScript('popup/popup.js', {
    SponsorAPI: { CATEGORIES: { sponsor: { label: 'Patrocinio', color: '#0d0' } }, DEFAULT_MODES: {} },
    document: {
      querySelectorAll: () => [],
      getElementById: (id) => (id === 'categories' ? container : null),
      createElement: (tag) => {
        const node = new FakeElement(tag);
        node.add = (option) => created.push(option.text);
        return node;
      },
    },
    Option: function Option(text, value) { this.text = text; this.value = value; },
    chrome: { storage: { local: { get: async () => ({}), set: async () => {} } } },
  });
  await tick();
  assert.deepStrictEqual(created, ['Saltar sin preguntar', 'Preguntar antes', 'No saltar']);
});

function panel(declarativeNetRequest, withNote = true) {
  const ids = ['ads', 'trackers', 'youtube', 'twitch', 'sponsor', 'since', 'domains', 'reset'];
  if (withNote) ids.push('network-note');
  const nodes = Object.fromEntries(ids.map((id) => [id, new FakeElement('div')]));
  if (withNote) nodes['network-note'].hidden = true;
  loadScript('panel/panel.js', {
    document: { getElementById: (id) => nodes[id] || null, createElement: (tag) => new FakeElement(tag) },
    chrome: { declarativeNetRequest, storage: {
      onChanged: { addListener: () => {} },
      local: { get: async () => ({ stats: { since: 1, ads: 3, trackers: 7 } }), set: async () => {} },
    } },
  });
  return nodes;
}

test('sin dato de red, el panel explica la raya junto a las tarjetas', async () => {
  const nodes = panel({});
  await tick();
  assert.strictEqual(nodes.ads.textContent, '—');
  assert.strictEqual(nodes['network-note'].hidden, false);
});

test('con el dato de red, el panel no enseña esa explicación', async () => {
  const nodes = panel({ onRuleMatchedDebug: {} });
  await tick();
  assert.strictEqual(nodes['network-note'].hidden, true);
});

test('el panel funciona aunque falte la línea de explicación', async () => {
  const nodes = panel({}, false);
  await tick();
  assert.strictEqual(nodes.trackers.textContent, '—');
});

test('en una página del navegador no se puede pausar', async () => {
  const { nodes } = await popup({ url: 'chrome://extensions/' });
  assert.strictEqual(nodes.pause.disabled, true);
});

test('el engranaje muestra y oculta los ajustes', async () => {
  const { nodes } = await popup();
  nodes.gear.click();
  assert.strictEqual(nodes.options.hidden, false);
  nodes.gear.click();
  assert.strictEqual(nodes.options.hidden, true);
});

test('en una página del navegador el estado dice que no está disponible', async () => {
  const { nodes } = await popup({ url: 'chrome://extensions/' });
  assert.strictEqual(nodes.state.textContent, 'No disponible aquí');
  assert.strictEqual(nodes.host.textContent, 'Página del navegador');
});

test('al cambiar un interruptor ofrece recargar la pestaña, y al pulsar la recarga', async () => {
  const input = new FakeElement('input');
  input.name = 'youtube';
  const nodes = { notice: new FakeElement('div'), reload: new FakeElement('button') };
  nodes.notice.hidden = true;
  let reloads = 0;
  loadScript('popup/popup.js', {
    document: { querySelectorAll: () => [input], getElementById: (id) => nodes[id] || null },
    chrome: {
      tabs: { reload: async () => { reloads += 1; } },
      storage: { local: { get: async () => ({}), set: async () => {} } },
    },
  });
  await tick();
  assert.strictEqual(nodes.notice.hidden, true);
  input.listeners.change();
  await tick();
  assert.strictEqual(nodes.notice.hidden, false);
  nodes.reload.click();
  assert.strictEqual(reloads, 1);
  assert.strictEqual(nodes.notice.hidden, true);
});

test('cada interruptor se anuncia como tal, con su nombre y su explicación', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { ROOT } = require('./helpers');
  const html = fs.readFileSync(path.join(ROOT, 'popup', 'popup.html'), 'utf8');
  const inputs = html.match(/<input[^>]+type="checkbox"[^>]*>/g);
  assert.strictEqual(inputs.length, 6);
  assert.ok(inputs.some((input) => /name="avisos"/.test(input)));
  for (const input of inputs) {
    assert.match(input, /role="switch"/);
    for (const [, ids] of input.matchAll(/aria-(?:labelledby|describedby)="([^"]+)"/g)) {
      assert.ok(html.includes(`id="${ids}"`), ids);
    }
    assert.match(input, /aria-labelledby=/);
  }
  assert.match(html, /role="status"/);
});
