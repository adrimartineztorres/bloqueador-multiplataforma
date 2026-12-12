const test = require('node:test');
const assert = require('node:assert');
const { loadScript, tick } = require('./helpers');

function background(store = {}) {
  store.consent ??= true;
  const listeners = {};
  const on = (name) => ({ addListener: (fn) => { listeners[name] = fn; } });
  const dynamic = new Map();
  const reloaded = [];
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
        updateDynamicRules: async ({ removeRuleIds = [], addRules = [] }) => {
          removeRuleIds.forEach((id) => dynamic.delete(id));
          addRules.forEach((rule) => dynamic.set(rule.id, JSON.parse(JSON.stringify(rule))));
        },
      },
      tabs: { reload: async (id) => reloaded.push({ id, allow: [...dynamic.values()].filter((r) => r.action.type === 'allow').length }) },
    },
  });
  const start = async () => { listeners.installed(); await tick(); };
  const send = async (message) => { listeners.message(message, { id: 'ext', url: 'chrome-extension://ext/panel/panel.html' }); await tick(); };
  return { store, dynamic, reloaded, listeners, start, send };
}

test('con la red activada quita los parámetros de rastreo de las páginas que se abren', async () => {
  const { dynamic, start } = background();
  await start();
  const rule = dynamic.get(2);
  assert.strictEqual(rule.action.type, 'redirect');
  const params = rule.action.redirect.transform.queryTransform.removeParams;
  for (const name of ['utm_source', 'utm_campaign', 'fbclid', 'gclid']) assert.ok(params.includes(name), name);
  assert.deepStrictEqual(rule.condition.resourceTypes, ['main_frame']);
  assert.strictEqual(rule.priority, 1); // La pausa (100) la anula.
  // Sin regexFilter: la lista de nombres pasa de los 2 KB que Chrome admite y rechazaría todas las reglas
  // dinámicas (la pausa incluida). Chrome no redirige a la misma dirección, así que las limpias no dan vueltas.
  assert.strictEqual(rule.condition.regexFilter, undefined);
});

test('envía la señal «no me rastrees» (Sec-GPC: 1) en todas las peticiones', async () => {
  const { dynamic, start } = background();
  await start();
  const rule = dynamic.get(3);
  assert.strictEqual(rule.action.type, 'modifyHeaders');
  assert.deepStrictEqual(rule.action.requestHeaders, [{ header: 'Sec-GPC', operation: 'set', value: '1' }]);
  assert.ok(rule.condition.resourceTypes.includes('main_frame'));
  assert.ok(rule.condition.resourceTypes.includes('xmlhttprequest'));
  assert.strictEqual(rule.priority, 1);
});

test('con la red apagada no se limpian enlaces ni se envía la señal', async () => {
  const { dynamic, start } = background({ settings: { network: false } });
  await start();
  assert.strictEqual(dynamic.has(2), false);
  assert.strictEqual(dynamic.has(3), false);
});

test('permitir un dominio en un sitio crea una regla «allow» solo para ese sitio y recarga con ella puesta', async () => {
  const { store, dynamic, reloaded, start, send } = background();
  await start();
  await send({ type: 'allow', domain: 'cdn.ads.net', site: 'marca.com', allowed: true, tabId: 5 });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(store.allowed)), [{ domain: 'cdn.ads.net', site: 'marca.com' }]);
  const rule = [...dynamic.values()].find((r) => r.action.type === 'allow');
  assert.deepStrictEqual(rule.condition.requestDomains, ['cdn.ads.net']);
  assert.deepStrictEqual(rule.condition.initiatorDomains, ['marca.com']);
  assert.ok(rule.priority > 1 && rule.priority < 100);
  assert.ok(rule.id >= 10 && rule.id !== 1000000);
  assert.deepStrictEqual(reloaded, [{ id: 5, allow: 1 }]);
});

test('quitar el permiso borra la regla y no repite entradas', async () => {
  const { store, dynamic, start, send } = background();
  await start();
  const add = { type: 'allow', domain: 'cdn.ads.net', site: 'marca.com', allowed: true, tabId: 5 };
  await send(add);
  await send(add);
  assert.strictEqual(store.allowed.length, 1);
  await send({ ...add, allowed: false });
  assert.strictEqual(store.allowed.length, 0);
  assert.strictEqual([...dynamic.values()].filter((r) => r.action.type === 'allow').length, 0);
});

test('no acepta dominios mal formados ni etiquetas «patrón: …»', async () => {
  const { store, reloaded, start, send } = background();
  await start();
  for (const domain of ['patrón: /ads/', 'a..b', '', undefined]) {
    await send({ type: 'allow', domain, site: 'marca.com', allowed: true, tabId: 5 });
  }
  await send({ type: 'allow', domain: 'ok.com', site: '', allowed: true, tabId: 5 });
  assert.strictEqual(store.allowed, undefined);
  assert.strictEqual(reloaded.length, 0);
});

test('los permisos se guardan hasta un máximo y se vuelven a aplicar al arrancar', async () => {
  const many = Array.from({ length: 100 }, (_, i) => ({ domain: `d${i}.com`, site: 'marca.com' }));
  const { store, dynamic, start, send } = background({ allowed: many });
  await start();
  assert.strictEqual([...dynamic.values()].filter((r) => r.action.type === 'allow').length, 100);
  await send({ type: 'allow', domain: 'extra.com', site: 'marca.com', allowed: true, tabId: 5 });
  assert.strictEqual(store.allowed.length, 100);
  assert.ok(!store.allowed.some((item) => item.domain === 'extra.com'));
});
