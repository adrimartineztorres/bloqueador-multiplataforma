const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, loadScript, tick } = require('./helpers');
const { FakeElement } = require('./fake-dom');
const { fakeSession } = require('./fake-session');

const IDS = ['page-host', 'page-note', 'page-limit', 'page-lists', 'blocked-title', 'blocked-list', 'cookies-title', 'cookies-list'];
const WEB = { id: 7, url: 'https://www.marca.com/futbol?x=1' };

function pagePanel({ record, tab = WEB, debug = false, answer = { ok: true } } = {}) {
  const nodes = Object.fromEntries(IDS.map((id) => [id, new FakeElement(id.endsWith('list') || id === 'page-lists' ? 'ul' : 'div')]));
  const session = fakeSession();
  if (record) session.data.set('page:7', record);
  const sent = [];
  const intervals = [];
  const timeouts = [];
  const cleared = [];
  const listeners = {};
  const on = (name) => ({ addListener: (fn) => { listeners[name] = fn; } });
  const state = { tab };
  loadScript('panel/enpagina.js', {
    document: { getElementById: (id) => nodes[id], createElement: (tag) => new FakeElement(tag) },
    setTimeout: (fn, ms) => { timeouts.push({ fn, ms }); return 100 + timeouts.length; },
    setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; },
    clearInterval: (id) => cleared.push(id),
    chrome: {
      declarativeNetRequest: debug ? { onRuleMatchedDebug: {} } : {},
      tabs: {
        query: async () => (state.query ? state.query() : (state.tab ? [state.tab] : [])),
        onActivated: on('activated'), onUpdated: on('updated'),
      },
      storage: { session: { get: session.get, onChanged: session.onChanged } },
      runtime: { sendMessage: async (message) => { sent.push({ ...message }); return typeof answer === 'function' ? answer() : answer; } },
    },
  });
  return { nodes, session, sent, intervals, timeouts, cleared, listeners, state, set: (value) => session.set({ 'page:7': value }) };
}

const rowsOf = (list) => list.children.map((row) => row.textContent);
const record = (blocked, cookies = []) => ({ host: 'www.marca.com', blocked, cookies, matchedUntil: 0 });

test('muestra el sitio y las dos listas con su cuenta, de más a menos', async () => {
  const blocked = Object.fromEntries(Array.from({ length: 14 }, (_, i) => [`d${i}.com`, { n: i + 1 }]));
  const cookies = Array.from({ length: 5 }, (_, i) => ({ name: `c${i}`, domain: 'marca.com', n: 1 }));
  const { nodes } = pagePanel({ record: record(blocked, cookies) });
  await tick();
  assert.strictEqual(nodes['page-host'].textContent, 'www.marca.com');
  assert.strictEqual(nodes['blocked-title'].textContent, 'Scripts y peticiones bloqueados (14)');
  assert.strictEqual(nodes['cookies-title'].textContent, 'Cookies borradas (5)');
  assert.strictEqual(nodes['blocked-list'].children.length, 14);
  assert.strictEqual(rowsOf(nodes['blocked-list'])[0], 'd13.com ×14');
  assert.strictEqual(nodes['page-lists'].hidden, false);
  assert.strictEqual(nodes['page-note'].hidden, true);
});

test('el tipo solo sale en la fila si se conoce', async () => {
  const { nodes } = pagePanel({ record: record({ 'a.com': { n: 6, type: 'script' }, 'b.com': { n: 2 } }, [{ name: '_ga', domain: 'marca.com', n: 3 }]) });
  await tick();
  assert.deepStrictEqual(rowsOf(nodes['blocked-list']), ['a.com script ×6', 'b.com ×2']);
  assert.deepStrictEqual(rowsOf(nodes['cookies-list']), ['_ga marca.com ×3']);
});

test('una pestaña que no es web o no hay pestaña: mensaje y sin listas', async () => {
  for (const tab of [null, { id: 7, url: 'chrome://extensions/' }, { id: 7 }]) {
    const { nodes } = pagePanel({ tab });
    await tick();
    assert.strictEqual(nodes['page-note'].textContent, 'Abre una página web para ver qué se bloquea.');
    assert.strictEqual(nodes['page-note'].hidden, false);
    assert.strictEqual(nodes['page-lists'].hidden, true);
    assert.strictEqual(nodes['page-host'].textContent, '');
  }
});

test('una página sin nada bloqueado lo dice, tenga registro vacío o no lo tenga', async () => {
  for (const rec of [undefined, record({})]) {
    const { nodes } = pagePanel({ record: rec });
    await tick();
    assert.strictEqual(nodes['page-note'].textContent, 'Todavía no se ha bloqueado nada en esta página.');
    assert.strictEqual(nodes['page-lists'].hidden, true);
    assert.strictEqual(nodes['page-host'].textContent, 'www.marca.com');
  }
});

test('se repinta al cambiar el registro de la pestaña activa y no con el de otra', async () => {
  const view = pagePanel({ record: record({}) });
  await tick();
  await view.set(record({ 'a.com': { n: 1 } }));
  await tick();
  assert.deepStrictEqual(rowsOf(view.nodes['blocked-list']), ['a.com ×1']);
  await view.session.set({ 'page:99': record({ 'otra.com': { n: 1 } }) });
  await tick();
  assert.deepStrictEqual(rowsOf(view.nodes['blocked-list']), ['a.com ×1']);
});

test('al cambiar de pestaña activa sigue a la nueva', async () => {
  const view = pagePanel({ record: record({ 'a.com': { n: 1 } }) });
  await tick();
  view.state.tab = { id: 8, url: 'https://otra.com/' };
  view.session.data.set('page:8', { host: 'otra.com', blocked: { 'b.com': { n: 4 } }, cookies: [], matchedUntil: 0 });
  view.listeners.activated({ tabId: 8 });
  await tick();
  assert.strictEqual(view.nodes['page-host'].textContent, 'otra.com');
  assert.deepStrictEqual(rowsOf(view.nodes['blocked-list']), ['b.com ×4']);
});

test('instalada desde la tienda consulta las reglas cada cierto tiempo para la pestaña activa', async () => {
  const view = pagePanel({ record: record({}) });
  await tick();
  assert.deepStrictEqual(view.sent, [{ type: 'page-poll', tabId: 7 }]);
  assert.strictEqual(view.intervals.length, 1);
  // Chrome deja 20 consultas cada 10 minutos (medido): una cada 35 s, más la inicial, no las pasa.
  assert.strictEqual(view.intervals[0].ms, 35000);
  await view.intervals[0].fn();
  assert.strictEqual(view.sent.length, 2);
});

test('con el depurador de reglas no consulta nada', async () => {
  const view = pagePanel({ record: record({}), debug: true });
  await tick();
  assert.deepStrictEqual(view.sent, []);
  assert.strictEqual(view.intervals.length, 0);
});

test('si Chrome rechaza la consulta, la deja y lo explica', async () => {
  const view = pagePanel({ record: record({}), answer: { ok: false } });
  await tick();
  assert.deepStrictEqual(view.cleared, [1]);
  assert.strictEqual(view['nodes']['page-limit'].hidden, false);
  assert.strictEqual(view.nodes['page-limit'].textContent, 'Chrome limita esta consulta en la versión instalada.');
  assert.strictEqual(view.sent.length, 1);
});

test('el panel carga los dos scripts, con los totales plegados en un <details> y sin pestañas sueltas', () => {
  const html = fs.readFileSync(path.join(ROOT, 'panel', 'panel.html'), 'utf8');
  assert.match(html, /<script src="panel\.js">/);
  assert.match(html, /<script src="enpagina\.js">/);
  assert.match(html, /<details>[\s\S]*id="ads"[\s\S]*<\/details>/);
  assert.doesNotMatch(html, /<details open/);
  for (const id of IDS) assert.ok(html.includes(`id="${id}"`), id);
});

test('tras un rechazo reintenta pasados unos minutos, no se rinde para siempre', async () => {
  let ok = false;
  const view = pagePanel({ record: record({}), answer: () => ({ ok }) });
  await tick();
  assert.strictEqual(view.nodes['page-limit'].hidden, false);
  assert.strictEqual(view.timeouts.length, 1);
  assert.strictEqual(view.timeouts[0].ms, 300000);
  ok = true; // Chrome ya deja consultar.
  await view.timeouts[0].fn();
  await tick();
  assert.strictEqual(view.nodes['page-limit'].hidden, true);
  assert.strictEqual(view.intervals.length, 2);
  assert.strictEqual(view.sent.length, 2);
});

test('una respuesta lenta de la pestaña anterior no pisa a la nueva', async () => {
  const view = pagePanel({ record: record({ 'a.com': { n: 1 } }) });
  await tick();
  view.session.data.set('page:8', { host: 'otra.com', blocked: { 'b.com': { n: 4 } }, cookies: [], matchedUntil: 0 });
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let calls = 0;
  // La primera consulta de pestañas tarda y trae la pestaña vieja; la segunda es rápida y trae la nueva.
  view.state.query = async () => {
    calls += 1;
    if (calls === 1) { await gate; return [{ id: 7, url: 'https://www.marca.com/' }]; }
    return [{ id: 8, url: 'https://otra.com/' }];
  };
  view.listeners.activated({});
  view.listeners.activated({});
  await tick();
  release();
  await tick();
  assert.strictEqual(view.nodes['page-host'].textContent, 'otra.com');
  assert.deepStrictEqual(rowsOf(view.nodes['blocked-list']), ['b.com ×4']);
  // Y la pestaña activa sigue siendo la nueva: sus cambios se pintan.
  await view.session.set({ 'page:8': { host: 'otra.com', blocked: { 'b.com': { n: 9 } }, cookies: [], matchedUntil: 0 } });
  await tick();
  assert.deepStrictEqual(rowsOf(view.nodes['blocked-list']), ['b.com ×9']);
});

test('una lista sin nada lo dice en una fila en vez de quedar como un hueco', async () => {
  const onlyBlocked = pagePanel({ record: record({ 'a.com': { n: 2, type: 'script' } }) });
  await tick();
  assert.deepStrictEqual(rowsOf(onlyBlocked.nodes['cookies-list']), ['Ninguna cookie borrada en esta página.']);
  assert.strictEqual(onlyBlocked.nodes['cookies-title'].textContent, 'Cookies borradas (0)');
  const onlyCookies = pagePanel({ record: record({}, [{ name: '_ga', domain: 'marca.com', n: 1 }]) });
  await tick();
  assert.deepStrictEqual(rowsOf(onlyCookies.nodes['blocked-list']), ['Nada bloqueado en la red en esta página.']);
  assert.strictEqual(onlyCookies.nodes['blocked-title'].textContent, 'Scripts y peticiones bloqueados (0)');
});
