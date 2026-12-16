const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, loadScript, tick } = require('./helpers');
const { FakeElement } = require('./fake-dom');

function background(store = {}) {
  store.consent ??= true;
  const listeners = {};
  const on = (name) => ({ addListener: (fn) => { listeners[name] = fn; } });
  loadScript('background.js', {
    chrome: {
      runtime: { onInstalled: on('installed'), onStartup: on('startup'), onMessage: on('message') },
      storage: { onChanged: on('changed'), local: {
        get: async (key) => (key in store ? { [key]: store[key] } : {}),
        set: async (values) => Object.assign(store, values),
      } },
      scripting: {},
      declarativeNetRequest: { onRuleMatchedDebug: on('matched') },
    },
    setTimeout: (fn) => setTimeout(fn, 0),
  });
  const blocked = (ruleId, host) => listeners.matched({ rule: { ruleId }, request: { url: `https://${host}/x?a=1` } });
  return { store, listeners, blocked };
}

const totals = ({ ads, trackers, youtube, twitch, sponsor }) => ({ ads, trackers, youtube, twitch, sponsor });
const settle = async () => { await tick(); await tick(); };

test('separa anuncios de rastreadores según la regla y suma por dominio', async () => {
  const { store, blocked } = background();
  blocked(1, 'ad.doubleclick.net');
  blocked(1, 'ad.doubleclick.net');
  blocked(2, 'www.google-analytics.com');
  blocked(3, 'popads.net');
  blocked(4, 'www.youtube.com');
  blocked(5, 'www.youtube.com');
  blocked(6, 'www.youtube.com');
  await settle();
  assert.deepStrictEqual(totals(store.stats), { ads: 5, trackers: 2, youtube: 0, twitch: 0, sponsor: 0 });
  assert.strictEqual(store.stats.domains['ad.doubleclick.net'], 2);
  assert.ok(store.stats.since > 0);
});

test('cuenta YouTube, Twitch y patrocinios, pero no el anuncio que no se pudo bloquear', async () => {
  const { store, listeners } = background();
  for (const kind of ['yt-removed', 'yt-skipped', 'tw-replaced', 'tw-stripped', 'tw-shown', 'sponsor']) {
    listeners.message({ type: 'log', kind });
  }
  await settle();
  assert.deepStrictEqual(totals(store.stats), { ads: 0, trackers: 0, youtube: 2, twitch: 2, sponsor: 1 });
});

test('los totales siguen creciendo más allá del límite del registro y sobreviven al reinicio', async () => {
  const first = background();
  for (let i = 0; i < 250; i += 1) first.blocked(2, 'hotjar.com');
  await settle();
  const second = background(first.store); // El service worker se suspende y vuelve.
  second.blocked(2, 'hotjar.com');
  await settle();
  assert.strictEqual(second.store.stats.trackers, 251);
});

test('la tabla de dominios está acotada y conserva los más bloqueados', async () => {
  const { store, blocked } = background();
  blocked(1, 'frecuente.com');
  blocked(1, 'frecuente.com');
  for (let i = 0; i < 150; i += 1) blocked(1, `d${i}.com`);
  await settle();
  assert.strictEqual(Object.keys(store.stats.domains).length, 100);
  assert.strictEqual(store.stats.domains['frecuente.com'], 2);
});

test('con la tabla llena, un dominio nuevo bloqueado en varios lotes suma y aparece', async () => {
  const { store, blocked } = background();
  for (let i = 0; i < 100; i += 1) {
    for (let j = 0; j < 3; j += 1) blocked(1, `d${i}.com`);
  }
  await settle();
  assert.strictEqual(Object.keys(store.stats.domains).length, 100);
  for (let batch = 0; batch < 4; batch += 1) {
    blocked(1, 'tarde.com');
    await settle();
  }
  assert.strictEqual(Object.keys(store.stats.domains).length, 100);
  assert.strictEqual(store.stats.domains['tarde.com'], 4);
  assert.strictEqual(store.stats.ads, 304);
});

function panel(store, declarativeNetRequest) {
  const nodes = Object.fromEntries(
    ['ads', 'trackers', 'youtube', 'twitch', 'sponsor', 'since', 'domains', 'reset'].map((id) => [id, new FakeElement('div')]),
  );
  let changed;
  loadScript('panel/panel.js', {
    document: { getElementById: (id) => nodes[id], createElement: (tag) => new FakeElement(tag) },
    chrome: { declarativeNetRequest, storage: {
      onChanged: { addListener: (fn) => { changed = fn; } },
      local: {
        get: async () => store,
        set: async (values) => {
          Object.assign(store, values);
          changed({ stats: { newValue: values.stats } }, 'local');
        },
      },
    } },
  });
  return { nodes, change: (stats) => changed({ stats: { newValue: stats } }, 'local') };
}

const sample = {
  since: 1, ads: 3, trackers: 7, youtube: 1, twitch: 0, sponsor: 2,
  domains: { 'a.com': 1, 'b.com': 9, 'c.com': 2, 'd.com': 3, 'e.com': 4, 'f.com': 5, 'g.com': 6, 'h.com': 7, 'i.com': 8, 'j.com': 10, 'k.com': 11 },
};

test('el panel pinta los totales y los 10 dominios más bloqueados, en orden', async () => {
  const { nodes } = panel({ stats: sample });
  await tick();
  assert.deepStrictEqual(['ads', 'trackers', 'youtube', 'twitch', 'sponsor'].map((id) => nodes[id].textContent), ['3', '7', '1', '0', '2']);
  const rows = nodes.domains.children.map((row) => row.textContent);
  assert.strictEqual(rows.length, 10);
  assert.strictEqual(rows[0], 'k.com 11');
  assert.ok(!rows.some((row) => row.startsWith('a.com')));
});

test('el panel se actualiza solo y «Poner a cero» borra los totales al segundo clic', async () => {
  const store = {};
  const { nodes, change } = panel(store);
  await tick();
  assert.strictEqual(nodes.ads.textContent, '0');
  change(sample);
  assert.strictEqual(nodes.ads.textContent, '3');
  store.stats = sample;
  nodes.reset.click();
  await tick();
  assert.strictEqual(store.stats, sample);
  assert.strictEqual(nodes.ads.textContent, '3');
  assert.strictEqual(nodes.reset.textContent, 'Confirmar puesta a cero');
  nodes.reset.click();
  await tick();
  assert.strictEqual(store.stats, null);
  assert.strictEqual(nodes.ads.textContent, '0');
  assert.strictEqual(nodes.reset.textContent, 'Poner a cero');
  store.stats = sample;
  nodes.reset.click();
  await tick();
  assert.strictEqual(store.stats, sample, 'tras borrar vuelve a pedir dos clics');
});

test('«Poner a cero» se cancela al perder el foco', async () => {
  const store = { stats: sample };
  const { nodes } = panel(store);
  await tick();
  nodes.reset.click();
  nodes.reset.listeners.blur();
  assert.strictEqual(nodes.reset.textContent, 'Poner a cero');
  nodes.reset.click();
  await tick();
  assert.strictEqual(store.stats, sample);
});

test('instalada desde la tienda, el panel no finge ceros en los bloqueos de red', async () => {
  const { nodes } = panel({ stats: sample }, {});
  await tick();
  assert.deepStrictEqual(['ads', 'trackers', 'youtube', 'twitch', 'sponsor'].map((id) => nodes[id].textContent), ['—', '—', '1', '0', '2']);
  assert.deepStrictEqual(nodes.domains.children.map((row) => row.textContent), ['El navegador no da este dato a las extensiones instaladas.']);
});

test('con el dato de red disponible, ese aviso no aparece', async () => {
  const { nodes } = panel({ stats: sample }, { onRuleMatchedDebug: {} });
  await tick();
  assert.strictEqual(nodes.ads.textContent, '3');
  assert.strictEqual(nodes.domains.children.length, 10);
});

test('sin dominios, la lista lo dice en una sola fila', async () => {
  const { nodes, change } = panel({});
  await tick();
  assert.deepStrictEqual(nodes.domains.children.map((row) => row.textContent), ['Todavía no hay dominios.']);
  change({ ...sample, domains: {} });
  assert.deepStrictEqual(nodes.domains.children.map((row) => row.textContent), ['Todavía no hay dominios.']);
});

test('las cifras, los totales por dominio y la fecha van en formato español', async () => {
  const since = Date.UTC(2026, 0, 2, 10, 30);
  const { nodes } = panel({ stats: { ...sample, ads: 12345, sponsor: 1234567, since, domains: { 'x.com': 23456 } } });
  await tick();
  assert.strictEqual(nodes.ads.textContent, '12.345');
  assert.strictEqual(nodes.sponsor.textContent, '1.234.567');
  assert.strictEqual(nodes.domains.children[0].textContent, 'x.com 23.456');
  assert.strictEqual(nodes.since.textContent, `Desde el ${new Date(since).toLocaleString('es')}`);
});

test('el botón del popup abre el panel lateral de la ventana actual', async () => {
  const button = new FakeElement('button');
  const opened = [];
  loadScript('popup/popup.js', {
    document: { querySelectorAll: () => [], getElementById: (id) => (id === 'stats' ? button : null) },
    chrome: {
      storage: { local: { get: async () => ({}), set: async () => {} } },
      windows: { getCurrent: async () => ({ id: 7 }) },
      sidePanel: { open: async (options) => opened.push(options.windowId) },
    },
  });
  await tick();
  button.click();
  assert.deepStrictEqual(opened, [7]);
});

test('el manifest declara el panel lateral y sus archivos existen', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  assert.ok(manifest.permissions.includes('sidePanel'));
  assert.ok(Number(manifest.minimum_chrome_version) >= 116); // sidePanel.open
  assert.ok(fs.existsSync(path.join(ROOT, manifest.side_panel.default_path)));
});
