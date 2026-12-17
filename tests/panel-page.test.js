const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, loadScript, tick } = require('./helpers');
const { FakeElement } = require('./fake-dom');
const { fakeSession } = require('./fake-session');

const IDS = ['allowed-box', 'allowed-title', 'allowed-list', 'page-host', 'page-note', 'page-limit', 'page-lists', 'blocked-title', 'blocked-list', 'cookies-title', 'cookies-list'];
const WEB = { id: 7, url: 'https://www.marca.com/futbol?x=1' };

function pagePanel({ record, tab = WEB, debug = false, answer = { ok: true }, allowed = [], search = '', origin } = {}) {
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
  const local = { data: { allowed, consent: true } };
  loadScript('panel/on-this-page.js', {
    location: { search },
    document: { getElementById: (id) => nodes[id], createElement: (tag) => new FakeElement(tag) },
    setTimeout: (fn, ms) => { timeouts.push({ fn, ms }); return 100 + timeouts.length; },
    setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; },
    clearInterval: (id) => cleared.push(id),
    chrome: {
      declarativeNetRequest: debug ? { onRuleMatchedDebug: {} } : {},
      tabs: {
        query: async () => (state.query ? state.query() : (state.tab ? [state.tab] : [])),
        get: async (id) => { if (origin?.id !== id) throw new Error('No tab with id'); return origin; },
        onActivated: on('activated'), onUpdated: on('updated'),
      },
      storage: {
        session: { get: session.get, onChanged: session.onChanged },
        local: { get: async (key) => ({ [key]: local.data[key] }), onChanged: on('localChanged') },
      },
      runtime: { sendMessage: async (message) => { sent.push({ ...message }); return typeof answer === 'function' ? answer() : answer; } },
    },
  });
  return { nodes, session, local, sent, intervals, timeouts, cleared, listeners, state, set: (value) => session.set({ 'page:7': value }) };
}

// Los botones de la fila no cuentan como texto de la fila.
const rowsOf = (list) => list.children.map((row) => row.text + row.children.filter((c) => c.tag !== 'button').map((c) => c.textContent).join(' '));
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

test('abierto como pestaña (Android), muestra la pestaña de partida y no a sí mismo', async () => {
  const own = { id: 9, url: 'moz-extension://uuid/panel/panel.html?tab=7' };
  const { nodes } = pagePanel({ tab: own, origin: WEB, search: '?tab=7', record: record({ 'a.com': { n: 2 } }) });
  await tick();
  assert.strictEqual(nodes['page-host'].textContent, 'www.marca.com');
  assert.deepStrictEqual(rowsOf(nodes['blocked-list']), ['a.com ×2']);
});

test('si la pestaña de partida ya se ha cerrado, pide abrir una página', async () => {
  const { nodes } = pagePanel({ tab: { id: 9 }, search: '?tab=7' });
  await tick();
  assert.strictEqual(nodes['page-note'].textContent, 'Abre una página web para ver qué se bloquea.');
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
  assert.match(html, /<script src="on-this-page\.js">/);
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

test('cada dominio bloqueado tiene un botón «Permitir» que lo permite solo en este sitio; los patrones no', async () => {
  const view = pagePanel({ record: record({ 'a.com': { n: 2 }, 'patrón: /ads/x': { n: 1 } }) });
  await tick();
  const [first, second] = view.nodes['blocked-list'].children;
  const button = first.button('Permitir a.com en www.marca.com');
  assert.ok(button);
  assert.strictEqual(second.find((n) => n.tag === 'button'), null);
  button.click();
  await tick();
  assert.deepStrictEqual(view.sent.filter((m) => m.type === 'allow'), [{ type: 'allow', domain: 'a.com', site: 'www.marca.com', allowed: true, tabId: 7 }]);
});

test('los permitidos en este sitio salen aparte con «Quitar»; los de otros sitios no', async () => {
  const allowed = [{ domain: 'cdn.ads.net', site: 'www.marca.com' }, { domain: 'x.com', site: 'otro.es' }];
  const view = pagePanel({ record: record({ 'a.com': { n: 1 } }), allowed });
  await tick();
  assert.strictEqual(view.nodes['allowed-box'].hidden, false);
  assert.strictEqual(view.nodes['allowed-title'].textContent, 'Permitidos en este sitio (1)');
  assert.deepStrictEqual(rowsOf(view.nodes['allowed-list']), ['cdn.ads.net']);
  view.nodes['allowed-list'].children[0].button('Quitar cdn.ads.net de este sitio').click();
  await tick();
  assert.deepStrictEqual(view.sent.filter((m) => m.type === 'allow'), [{ type: 'allow', domain: 'cdn.ads.net', site: 'www.marca.com', allowed: false, tabId: 7 }]);
});

test('sin permisos el recuadro de permitidos está oculto y se repinta si cambian', async () => {
  const view = pagePanel({ record: record({ 'a.com': { n: 1 } }) });
  await tick();
  assert.strictEqual(view.nodes['allowed-box'].hidden, true);
  view.local.data.allowed = [{ domain: 'a.com', site: 'www.marca.com' }];
  view.listeners.localChanged({ allowed: {} }, 'local');
  await tick();
  assert.strictEqual(view.nodes['allowed-box'].hidden, false);
});

test('aunque no se haya bloqueado nada se ven los permitidos, para poder quitarlos', async () => {
  const view = pagePanel({ record: record({}), allowed: [{ domain: 'a.com', site: 'www.marca.com' }] });
  await tick();
  assert.strictEqual(view.nodes['allowed-box'].hidden, false);
});

test('solo los nombres que son un dominio llevan «Permitir»: ni los grupos, ni «otras reglas», ni los patrones', async () => {
  const names = ['a.com', 'grupo de 48762 dominios', 'otras reglas', 'patrón: /ads/x', '203.0.113.7'];
  const view = pagePanel({ record: record(Object.fromEntries(names.map((name) => [name, { n: 1 }]))) });
  await tick();
  const withButton = view.nodes['blocked-list'].children.filter((row) => row.find((n) => n.tag === 'button')).map((row) => row.children[0].textContent);
  assert.deepStrictEqual(withButton.sort(), ['203.0.113.7', 'a.com']);
});

test('lo marcado como oculto no se ve aunque su clase fije «display»', () => {
  const css = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'extension', 'panel', 'panel.css'), 'utf8');
  assert.match(css, /\[hidden\]\s*\{\s*display:\s*none\s*!important;/);
});

const source = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');

// Cuerpo de la regla cuyo selector es exactamente ese.
function ruleOf(css, selector) {
  const rule = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find((match) => match[1].trim() === selector);
  assert.ok(rule, `falta la regla ${selector}`);
  return rule[2];
}

// Valor de un color del :root en claro y en oscuro.
function themes(css, name) {
  const [light, dark] = css.split('@media (prefers-color-scheme: dark)');
  return [light, dark].map((part) => part.match(new RegExp(`:root\\s*\\{[^}]*${name}:\\s*([^;]+);`))?.[1]);
}

test('el popup y el panel se ajustan al ancho del móvil', () => {
  for (const file of [['popup', 'popup.html'], ['panel', 'panel.html']]) {
    const head = source(...file).split('</head>')[0];
    assert.ok(head.includes('<meta name="viewport" content="width=device-width, initial-scale=1">'), file[1]);
  }
});

test('el color de los controles es el mismo en el panel y en el popup, en claro y en oscuro', () => {
  const panel = themes(source('panel', 'panel.css'), '--control');
  assert.deepStrictEqual(panel, ['#71717a', '#8b8b94']);
  assert.deepStrictEqual(panel, themes(source('popup', 'popup.css'), '--control'));
});

test('los botones del panel llevan borde de control y foco visible', () => {
  const css = source('panel', 'panel.css');
  for (const selector of ['#reset', '.box li button']) {
    assert.match(ruleOf(css, selector), /border: 1px solid var\(--control\);/, selector);
    assert.match(ruleOf(css, `${selector}:focus-visible`), /outline: 2px solid var\(--accent\);/, selector);
  }
  assert.match(ruleOf(css, '#reset'), /min-height: 28px;/);
  // Su texto puede alargarse: el ancho no se fija.
  assert.doesNotMatch(ruleOf(css, '#reset'), /(^|[\s;])(max-)?width:/);
});
