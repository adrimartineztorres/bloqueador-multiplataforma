// Detalles de interfaz y accesibilidad del popup, el panel y la web.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, loadScript, tick } = require('./helpers');
const { FakeElement } = require('./fake-dom');
const { fakeSession } = require('./fake-session');

const leer = (...partes) => fs.readFileSync(path.join(__dirname, '..', ...partes), 'utf8');

async function popup({ store = {}, declarativeNetRequest, ids = [] } = {}) {
  const nodes = Object.fromEntries(ids.map((id) => [id, new FakeElement('div')]));
  const listeners = [];
  const focused = [];
  for (const [id, node] of Object.entries(nodes)) node.focus = () => focused.push(id);
  const local = {
    get: async () => ({ ...store }),
    set: async (values) => {
      Object.assign(store, values);
      const changes = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { newValue: value }]));
      listeners.forEach((fn) => fn(changes, 'local'));
    },
  };
  loadScript('popup/popup.js', {
    document: { querySelectorAll: () => [], getElementById: (id) => nodes[id] || null, createElement: (tag) => new FakeElement(tag) },
    chrome: {
      declarativeNetRequest,
      storage: { onChanged: { addListener: (fn) => listeners.push(fn) }, local },
    },
  });
  await tick();
  const setStore = async (values) => { await local.set(values); await tick(); };
  return { nodes, focused, setStore };
}

const CONSENT = ['consent', 'consent-accept', 'consent-decline', 'consent-off', 'consent-review', 'notice', 'pause'];

test('al aceptar se ofrece recargar la pestaña, para que entren los patrocinios', async () => {
  const { nodes } = await popup({ ids: CONSENT });
  nodes.notice.hidden = true;
  nodes['consent-accept'].click();
  await tick();
  assert.strictEqual(nodes.notice.hidden, false);
});

test('al responder al aviso el foco va a un control que sigue a la vista', async () => {
  for (const boton of ['consent-accept', 'consent-decline']) {
    const { nodes, focused } = await popup({ ids: CONSENT });
    nodes[boton].click();
    await tick();
    assert.deepStrictEqual(focused, ['pause'], boton);
  }
});

test('desde la tienda el filtro no ofrece «Red», que ahí nunca tiene entradas', async () => {
  const ids = ['log', 'today', 'filter', 'filter-network', 'search', 'clear'];
  assert.strictEqual((await popup({ ids, declarativeNetRequest: {} })).nodes['filter-network'].hidden, true);
  const suelta = await popup({ ids, declarativeNetRequest: { onRuleMatchedDebug: {} } });
  assert.strictEqual(suelta.nodes['filter-network'].hidden, false);
});

test('el texto del buscador cabe en el popup', () => {
  const texto = /id="search" placeholder="([^"]+)"/.exec(leer('extension', 'popup', 'popup.html'))[1];
  assert.ok(texto.length <= 8, texto);
});

test('el panel no usa letra de menos de 12 px', () => {
  for (const [, px] of leer('extension', 'panel', 'panel.css').matchAll(/font-size:\s*(\d+)px/g)) {
    assert.ok(Number(px) >= 12, `${px}px`);
  }
});

async function panel(activeElement, consent = true) {
  const ids = ['allowed-box', 'allowed-title', 'allowed-list', 'page-host', 'page-note', 'page-limit', 'page-lists', 'blocked-title', 'blocked-list', 'cookies-title', 'cookies-list'];
  const nodes = Object.fromEntries(ids.map((id) => [id, Object.assign(new FakeElement('ul'), { root: true })]));
  const session = fakeSession();
  session.data.set('page:7', { host: 'marca.com', blocked: { 'a.com': { n: 2 }, 'b.com': { n: 1 } }, cookies: [], matchedUntil: 0 });
  const nada = { addListener() {} };
  loadScript('panel/on-this-page.js', {
    document: { getElementById: (id) => nodes[id], createElement: (tag) => new FakeElement(tag), activeElement },
    setTimeout: () => 1,
    setInterval: () => 1,
    chrome: {
      declarativeNetRequest: { onRuleMatchedDebug: {} },
      tabs: { query: async () => [{ id: 7, url: 'https://marca.com/' }], onActivated: nada, onUpdated: nada },
      storage: {
        session: { get: session.get, onChanged: session.onChanged },
        local: { get: async (key) => (key === 'consent' ? { consent } : {}), onChanged: nada },
      },
      runtime: { sendMessage: async () => ({ ok: true }) },
    },
  });
  await tick();
  return nodes;
}

test('cada «Permitir» dice de qué dominio es', async () => {
  const nodes = await panel();
  const botones = nodes['blocked-list'].querySelectorAll('button');
  assert.deepStrictEqual(botones.map((b) => b.attributes['aria-label']), ['Permitir a.com en marca.com', 'Permitir b.com en marca.com']);
});

test('al repintar, el foco vuelve al botón que lo tenía', async () => {
  const nodes = await panel({ title: 'Permitir b.com en marca.com' });
  assert.strictEqual(nodes['blocked-list'].focused?.title, 'Permitir b.com en marca.com');
});

// El sistema de diseño es solo local (.claude/ no se publica): en GitHub este test se omite.
const sinDiseno = !fs.existsSync(path.join(__dirname, '..', '.claude', 'design', 'tokens.css')) && 'sin .claude/ en este clon';
test('la web usa solo colores del sistema y explica el aviso de datos', { skip: sinDiseno }, () => {
  const tokens = leer('.claude', 'design', 'tokens.css').toLowerCase();
  const html = leer('web', 'index.html');
  const estilos = /<style>([\s\S]*?)<\/style>/.exec(html)[1];
  for (const [color] of estilos.matchAll(/#[0-9a-f]{3,6}\b/gi)) {
    assert.ok(color.toLowerCase() === '#fff' || tokens.includes(color.toLowerCase()), color);
  }
  assert.match(html, /Aceptar/);
  assert.match(html, /privacy\.html/);
});

test('«Retirar permiso» pide confirmación, apaga el consentimiento y borra lo anotado', async () => {
  const store = { consent: true, log: [{ kind: 'sponsor' }], stats: { ads: 1 } };
  const { nodes, focused } = await popup({ store, ids: [...CONSENT, 'data-section', 'consent-revoke', 'back'] });
  assert.strictEqual(nodes['data-section'].hidden, false);
  nodes['consent-revoke'].click();
  await tick();
  assert.strictEqual(store.consent, true);
  assert.match(nodes['consent-revoke'].textContent, /Confirmar/);
  nodes['consent-revoke'].click();
  await tick();
  assert.strictEqual(store.consent, false);
  assert.deepStrictEqual([[...store.log], store.stats], [[], null]);
  assert.strictEqual(nodes['data-section'].hidden, true);
  assert.strictEqual(focused.at(-1), 'back');
});

test('sin permiso, el panel no afirma que no se ha bloqueado nada', async () => {
  const nodes = await panel(undefined, false);
  assert.strictEqual(nodes['page-note'].hidden, true);
  assert.strictEqual(nodes['page-lists'].hidden, true);
});

test('de Chartbeat se borra su cookie, no cualquiera que empiece por «compass_»', () => {
  const { isTrackingCookie } = loadScript('cookies.js');
  assert.strictEqual(isTrackingCookie('compass_uid'), true);
  assert.strictEqual(isTrackingCookie('compass_heading'), false);
});

const LOG_IDS = ['log', 'today', 'filter', 'search', 'clear'];
const clearLabels = ({ clear }) => [clear.textContent, clear.attributes['aria-label']];

test('«Borrar» pide un segundo clic antes de vaciar el registro', async () => {
  const store = { consent: true, log: [{ t: Date.now(), kind: 'sponsor' }] };
  const { nodes } = await popup({ store, ids: LOG_IDS });
  nodes.clear.click();
  await tick();
  assert.strictEqual(store.log.length, 1);
  assert.deepStrictEqual(clearLabels(nodes), ['Confirmar', 'Confirmar borrado del registro']);
  nodes.clear.click();
  await tick();
  assert.strictEqual(store.log.length, 0);
  assert.strictEqual(nodes.log.textContent.trim(), 'Todavía no hay nada anotado.');
  assert.deepStrictEqual(clearLabels(nodes), ['Borrar', 'Borrar registro']);
  store.log = [{ t: Date.now(), kind: 'sponsor' }];
  nodes.clear.click();
  await tick();
  assert.strictEqual(store.log.length, 1, 'tras borrar vuelve a pedir dos clics');
});

test('«Borrar» se cancela al perder el foco', async () => {
  const store = { consent: true, log: [{ t: Date.now(), kind: 'sponsor' }] };
  const { nodes, focused } = await popup({ store, ids: LOG_IDS });
  nodes.clear.click();
  assert.deepStrictEqual(focused, ['clear']);
  nodes.clear.listeners.blur();
  assert.deepStrictEqual(clearLabels(nodes), ['Borrar', 'Borrar registro']);
  nodes.clear.click();
  await tick();
  assert.strictEqual(store.log.length, 1);
});

test('el registro vacío dice si está apagado y cambia con el permiso', async () => {
  const off = 'El registro está apagado. Se activa en la pantalla principal.';
  for (const consent of [undefined, false]) {
    const { nodes, setStore } = await popup({ store: { consent }, ids: LOG_IDS });
    assert.strictEqual(nodes.log.textContent.trim(), off, String(consent));
    await setStore({ consent: true });
    assert.strictEqual(nodes.log.textContent.trim(), 'Todavía no hay nada anotado.');
    await setStore({ consent: false });
    assert.strictEqual(nodes.log.textContent.trim(), off);
  }
});

test('sin permiso, lo ya anotado se sigue viendo y la búsqueda avisa igual', async () => {
  const store = { consent: false, log: [{ t: Date.now(), kind: 'tw-shown' }] };
  const { nodes } = await popup({ store, ids: LOG_IDS });
  assert.match(nodes.log.textContent, /Twitch · Anuncio que no se pudo bloquear/);
  nodes.search.value = 'nada de esto';
  nodes.search.listeners.input();
  assert.strictEqual(nodes.log.textContent.trim(), 'Nada coincide con la búsqueda.');
});

test('los textos de partida de «Borrar» y «Poner a cero» son los del HTML', () => {
  assert.match(leer('extension', 'popup', 'popup.html'), /id="clear" aria-label="Borrar registro">Borrar</);
  assert.match(leer('extension', 'panel', 'panel.html'), /id="reset">Poner a cero</);
});

test('solo las filas de dominio se cortan con puntos suspensivos', () => {
  const css = leer('extension', 'popup', 'popup.css');
  const cut = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, selector, body]) => selector.includes('li') && /nowrap|ellipsis/.test(body))
    .map(([, selector]) => selector.trim());
  assert.deepStrictEqual(cut, ['li.entry.net > span:nth-child(2)']);
});
