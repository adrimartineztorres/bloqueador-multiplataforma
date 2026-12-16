const test = require('node:test');
const assert = require('node:assert');
const { loadScript, tick } = require('./helpers');

const OWN = { id: 'abc', url: 'chrome-extension://abc/popup/popup.html' };
const CONTENT = { id: 'abc', url: 'https://evil.com/', tab: { id: 1 } };

function background({ store = {}, slowStorage = false } = {}) {
  store.consent ??= true;
  const listeners = {};
  const on = (name) => ({ addListener: (fn) => { listeners[name] = fn; } });
  const dynamic = new Map();
  const reloaded = [];
  let checks = 0;
  const wait = () => (slowStorage ? new Promise((resolve) => setTimeout(resolve, 5)) : Promise.resolve());
  loadScript('background.js', {
    Actualizar: { check: async () => { checks += 1; } },
    setTimeout: (fn) => setTimeout(fn, 0),
    chrome: {
      runtime: { id: 'abc', onInstalled: on('installed'), onStartup: on('startup'), onMessage: on('message'), getURL: (path) => `chrome-extension://abc/${path}` },
      storage: { onChanged: on('changed'), local: {
        get: async (key) => { await wait(); return key in store ? { [key]: JSON.parse(JSON.stringify(store[key])) } : {}; },
        set: async (values) => { await wait(); Object.assign(store, JSON.parse(JSON.stringify(values))); },
      } },
      scripting: {
        getRegisteredContentScripts: async () => [],
        registerContentScripts: async () => {},
        unregisterContentScripts: async () => {},
      },
      declarativeNetRequest: {
        updateEnabledRulesets: async () => {},
        setExtensionActionOptions: async () => {},
        updateDynamicRules: async ({ removeRuleIds = [], addRules = [] }) => {
          removeRuleIds.forEach((id) => dynamic.delete(id));
          addRules.forEach((rule) => dynamic.set(rule.id, JSON.parse(JSON.stringify(rule))));
        },
      },
      tabs: { reload: async (id) => reloaded.push(id) },
    },
  });
  const send = async (message, sender) => { listeners.message(message, sender); await tick(); };
  return { store, dynamic, reloaded, listeners, send, checks: () => checks };
}

// --- Hallazgo 1: solo el popup y el panel pueden dar órdenes ---
test('las órdenes pause, allow y check-update de un content script se ignoran', async () => {
  const { store, reloaded, send, checks } = background();
  await send({ type: 'pause', host: 'marca.com', paused: true, tabId: 1 }, CONTENT);
  await send({ type: 'allow', domain: 'doubleclick.net', site: 'evil.com', allowed: true, tabId: 1 }, CONTENT);
  await send({ type: 'check-update' }, CONTENT);
  assert.strictEqual(store.paused, undefined);
  assert.strictEqual(store.allowed, undefined);
  assert.strictEqual(checks(), 0);
  assert.deepStrictEqual(reloaded, []);
});

test('esas mismas órdenes desde el popup o el panel sí se atienden', async () => {
  const { store, send, checks } = background();
  await send({ type: 'pause', host: 'marca.com', paused: true }, OWN);
  await send({ type: 'allow', domain: 'a.com', site: 'marca.com', allowed: true }, OWN);
  await send({ type: 'check-update' }, OWN);
  assert.deepStrictEqual(store.paused, ['marca.com']);
  assert.deepStrictEqual(store.allowed, [{ domain: 'a.com', site: 'marca.com' }]);
  assert.strictEqual(checks(), 1);
});

test('una página de la extensión abierta en una pestaña también cuenta como propia', async () => {
  const { store, send } = background();
  await send({ type: 'pause', host: 'marca.com', paused: true }, { ...OWN, tab: { id: 9 } });
  assert.deepStrictEqual(store.paused, ['marca.com']);
});

test('un mensaje sin remitente o de otra extensión no cuenta como del popup', async () => {
  const { store, send } = background();
  await send({ type: 'pause', host: 'marca.com', paused: true }, undefined);
  await send({ type: 'pause', host: 'marca.com', paused: true }, { id: 'otra', url: 'chrome-extension://otra/x.html' });
  assert.strictEqual(store.paused, undefined);
});

test('page-poll de un content script no se contesta', async () => {
  const { listeners } = background();
  let answered = false;
  const keep = listeners.message({ type: 'page-poll', tabId: 1 }, CONTENT, () => { answered = true; });
  await tick();
  assert.notStrictEqual(keep, true);
  assert.strictEqual(answered, false);
});

test('el tipo «network» no se puede anotar por mensaje', async () => {
  const { store, send } = background();
  await send({ type: 'log', kind: 'network', detail: 'falso.com' }, CONTENT);
  await send({ type: 'log', kind: 'sponsor', detail: 'ok' }, CONTENT);
  assert.deepStrictEqual([...store.log].map((e) => e.kind), ['sponsor']);
});

// --- Hallazgo 2: un sitio mal formado no puede romper las reglas ---
test('no guarda como pausa un sitio mal formado', async () => {
  const { store, send } = background();
  for (const host of ['a b', 'ñ.com', 'a/b', 'a..b', '', '-x.com', 'x.com/ruta', 'a_b.com', undefined, 5]) {
    await send({ type: 'pause', host, paused: true }, OWN);
  }
  assert.strictEqual(store.paused, undefined);
});

test('guarda el sitio en minúsculas y sin punto final', async () => {
  const { store, send } = background();
  await send({ type: 'pause', host: 'MARCA.com.', paused: true }, OWN);
  assert.deepStrictEqual(store.paused, ['marca.com']);
});

test('un valor raro ya guardado se descarta al aplicar y no tumba las demás reglas', async () => {
  const { dynamic, listeners } = background({ store: { paused: ['a b', 'ñ.com', 'marca.com'], allowed: [{ domain: 'a b', site: 'x.com' }, { domain: 'ok.com', site: 'x.com' }] } });
  listeners.installed();
  await tick();
  assert.deepStrictEqual(dynamic.get(1).condition.requestDomains, ['marca.com']);
  const allow = [...dynamic.values()].filter((r) => r.action.type === 'allow');
  assert.deepStrictEqual(allow.map((r) => r.condition.requestDomains), [['ok.com']]);
  assert.ok(dynamic.has(2) && dynamic.has(3));
});

// --- Hallazgo 5: sitios con punto final ---
test('permitir en un sitio con punto final lo guarda sin el punto', async () => {
  const { store, send } = background();
  await send({ type: 'allow', domain: 'a.com.', site: 'EJEMPLO.com.', allowed: true }, OWN);
  assert.deepStrictEqual(store.allowed, [{ domain: 'a.com', site: 'ejemplo.com' }]);
});

// --- Hallazgo 6: dos cambios seguidos no se pisan ---
test('reanudar dos sitios seguidos no deja ninguno en pausa otra vez', async () => {
  const { store, send, listeners } = background({ store: { paused: ['a.com', 'b.com'] }, slowStorage: true });
  listeners.message({ type: 'pause', host: 'a.com', paused: false }, OWN);
  listeners.message({ type: 'pause', host: 'b.com', paused: false }, OWN);
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.deepStrictEqual(store.paused, []);
});

test('permitir dos dominios seguidos guarda los dos', async () => {
  const { store, listeners } = background({ slowStorage: true });
  listeners.message({ type: 'allow', domain: 'a.com', site: 'x.com', allowed: true }, OWN);
  listeners.message({ type: 'allow', domain: 'b.com', site: 'x.com', allowed: true }, OWN);
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.strictEqual(store.allowed.length, 2);
});
