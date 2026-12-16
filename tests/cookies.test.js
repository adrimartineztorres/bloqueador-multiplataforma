const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, loadScript, tick } = require('./helpers');
const { fakeSession } = require('./fake-session');

test('se bloquea el sistema de mensajes antibloqueo de Google en cualquier web', () => {
  const rules = JSON.parse(fs.readFileSync(path.join(ROOT, 'rules.json'), 'utf8'));
  const rule = rules.find((r) => r.condition.requestDomains?.includes('fundingchoicesmessages.google.com'));
  assert.ok(rule);
  assert.strictEqual(rule.action.type, 'block');
  assert.ok(rule.condition.resourceTypes.includes('script'));
  assert.strictEqual(rule.condition.initiatorDomains, undefined);
});

const cookie = (name, domain = '.20minutos.es') => ({ name, domain, path: '/', secure: true, storeId: '0' });

function setup(store = {}, jar = [], cookies = {}, tabs = []) {
  store.consent ??= true;
  const listeners = {};
  const removed = [];
  const reloaded = [];
  const on = (name) => ({ addListener: (fn) => { listeners[name] = fn; } });
  const chrome = {
    runtime: { id: 'ext', onInstalled: on('installed'), onStartup: on('startup'), onMessage: on('message') },
    storage: {
      onChanged: on('changed'),
      local: {
        get: async (key) => (key in store ? { [key]: store[key] } : {}),
        set: async (values) => Object.assign(store, values),
      },
      session: fakeSession(),
    },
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
    cookies: {
      onChanged: on('cookie'),
      getAll: async () => jar,
      remove: async (details) => removed.push(details),
      ...cookies,
    },
    tabs: { reload: async (id) => reloaded.push(id), query: async () => tabs },
  };
  const context = loadScript(['cookies.js', 'page-log.js', 'background.js'], { chrome });
  return { listeners, removed, reloaded, PageLog: context.PageLog };
}

test('borra una cookie de rastreo en cuanto se crea', async () => {
  const { listeners, removed } = setup();
  listeners.cookie({ removed: false, cookie: cookie('__gads') });
  await tick();
  assert.deepStrictEqual(removed.map((r) => ({ ...r })), [{ url: 'https://20minutos.es/', name: '__gads', storeId: '0' }]);
});

test('no toca la sesión ni la respuesta al aviso de cookies', async () => {
  const { listeners, removed } = setup();
  for (const name of ['didomi_token', 'euconsent-v2', 'SID', 'sessionid', 'gig_bootstrap', 'gallery', '_garden']) {
    listeners.cookie({ removed: false, cookie: cookie(name) });
  }
  await tick();
  assert.strictEqual(removed.length, 0);
});

test('al instalar barre las cookies de rastreo que ya existían', async () => {
  const { listeners, removed } = setup({}, [cookie('_ga'), cookie('_ga_ABC123'), cookie('didomi_token')]);
  listeners.installed();
  await tick();
  assert.deepStrictEqual(removed.map((r) => r.name), ['_ga', '_ga_ABC123']);
});

test('respeta los sitios en pausa, subdominios incluidos', async () => {
  const { listeners, removed } = setup({ paused: ['20minutos.es'] }, [cookie('_ga')]);
  listeners.installed();
  listeners.cookie({ removed: false, cookie: cookie('_fbp', 'www.20minutos.es') });
  await tick();
  assert.strictEqual(removed.length, 0);
});

test('con el interruptor apagado no borra nada', async () => {
  const { listeners, removed } = setup({ settings: { cookies: false } }, [cookie('_ga')]);
  listeners.installed();
  listeners.cookie({ removed: false, cookie: cookie('_fbp') });
  await tick();
  assert.strictEqual(removed.length, 0);
});

test('ignora los avisos de cookies que se están borrando', async () => {
  const { listeners, removed } = setup();
  listeners.cookie({ removed: true, cookie: cookie('_ga') });
  await tick();
  assert.strictEqual(removed.length, 0);
});

test('borra las cookies particionadas con su partitionKey y sin repetir las demás', async () => {
  const partitionKey = { topLevelSite: 'https://20minutos.es' };
  const chips = { ...cookie('_ga', '.anuncios.com'), partitionKey };
  const { listeners, removed } = setup({}, [], {
    getAll: async (details) => (details.partitionKey ? [cookie('_fbp'), chips] : [cookie('_fbp')]),
  });
  listeners.installed();
  await tick();
  assert.deepStrictEqual(removed.map((r) => ({ ...r, partitionKey: r.partitionKey && { ...r.partitionKey } })), [
    { url: 'https://20minutos.es/', name: '_fbp', storeId: '0', partitionKey: undefined },
    { url: 'https://anuncios.com/', name: '_ga', storeId: '0', partitionKey },
  ]);
  assert.ok(!('partitionKey' in removed[0]));
});

test('si el navegador no admite partitionKey, barre igual las cookies normales', async () => {
  const { listeners, removed } = setup({}, [], {
    getAll: async (details) => {
      if ('partitionKey' in details) throw new Error('Unexpected property: partitionKey');
      return [cookie('_ga')];
    },
  });
  listeners.installed();
  await tick();
  assert.deepStrictEqual(removed.map((r) => r.name), ['_ga']);
});

test('con un subdominio en pausa respeta las cookies de su dominio padre', async () => {
  const { listeners, removed } = setup({ paused: ['tienda.ejemplo.com'] },
    [cookie('_ga', '.ejemplo.com'), cookie('_fbp', 'ejemplo.com'), cookie('_gid', '.otro.com')]);
  listeners.installed();
  listeners.cookie({ removed: false, cookie: cookie('_gcl_au', '.ejemplo.com') });
  await tick();
  // «ejemplo.com» sin punto no llega al subdominio: se borra.
  assert.deepStrictEqual(removed.map((r) => r.name).sort(), ['_fbp', '_gid']);
});

test('un borrado que falla no impide borrar las siguientes', async () => {
  const removed = [];
  const { listeners } = setup({}, [cookie('_ga'), cookie('_fbp')], {
    remove: async (details) => {
      if (details.name === '_ga') throw new Error('No se pudo borrar');
      removed.push(details.name);
    },
  });
  listeners.installed();
  await tick();
  assert.deepStrictEqual(removed, ['_fbp']);
});

test('al pausar recarga la pestaña sin esperar al barrido de cookies', async () => {
  const { listeners, reloaded } = setup({}, [], { getAll: () => new Promise(() => {}) });
  listeners.message({ type: 'pause', host: 'ejemplo.com', paused: true, tabId: 7 }, { id: 'ext', url: 'chrome-extension://ext/popup/popup.html' });
  await tick();
  assert.deepStrictEqual(reloaded, [7]);
});

test('el popup ofrece el interruptor de cookies', () => {
  assert.match(fs.readFileSync(path.join(ROOT, 'popup', 'popup.html'), 'utf8'), /name="cookies"/);
});

// --- Cookies borradas, atribuidas a la página (tarea 4) ---

const names = (record) => (record?.cookies || []).map(({ name, domain, n }) => [name, domain, n]);
const TABS = [{ id: 1, url: 'https://www.marca.com/futbol' }, { id: 2, url: 'https://otra.com/' }];

test('una cookie del sitio se anota en la pestaña de ese sitio y solo en ella', async () => {
  const { listeners, PageLog } = setup({}, [], {}, TABS);
  listeners.cookie({ removed: false, cookie: cookie('_ga', '.marca.com') });
  await tick();
  assert.deepStrictEqual(names(await PageLog.read(1)), [['_ga', 'marca.com', 1]]);
  assert.strictEqual(await PageLog.read(2), null);
});

test('una cookie de un tercero se anota donde ese tercero estaba bloqueado, y no en otras pestañas', async () => {
  const { listeners, PageLog } = setup({}, [], {}, TABS);
  await PageLog.addBlocked(2, 'ads.doubleclick.net', 'script');
  listeners.cookie({ removed: false, cookie: cookie('_gcl_au', '.doubleclick.net') });
  await tick();
  assert.deepStrictEqual(names(await PageLog.read(2)), [['_gcl_au', 'doubleclick.net', 1]]);
  assert.strictEqual(await PageLog.read(1), null);
});

test('lo que no se borra no se anota: cookie no reconocida, interruptor apagado o sitio en pausa', async () => {
  for (const [store, name] of [[{}, 'didomi_token'], [{ settings: { cookies: false } }, '_ga'], [{ paused: ['marca.com'] }, '_ga']]) {
    const { listeners, PageLog } = setup(store, [], {}, TABS);
    listeners.cookie({ removed: false, cookie: cookie(name, '.marca.com') });
    await tick();
    assert.strictEqual(await PageLog.read(1), null, JSON.stringify(store));
  }
});

test('las pestañas sin dirección o que no son web no rompen la atribución', async () => {
  const tabs = [{ id: 3 }, { id: 4, url: 'chrome://extensions/' }, { id: 5, url: 'esto no es una url' }, ...TABS];
  const { listeners, PageLog } = setup({}, [], {}, tabs);
  listeners.cookie({ removed: false, cookie: cookie('_ga', '.marca.com') });
  await tick();
  assert.deepStrictEqual(names(await PageLog.read(1)), [['_ga', 'marca.com', 1]]);
  for (const id of [3, 4, 5]) assert.strictEqual(await PageLog.read(id), null);
});

test('el barrido al instalar borra pero no anota', async () => {
  const { listeners, removed, PageLog } = setup({}, [cookie('_ga', '.marca.com')], {}, TABS);
  listeners.installed();
  await tick();
  assert.strictEqual(removed.length, 1);
  assert.strictEqual(await PageLog.read(1), null);
});

test('solo se guarda el nombre y el dominio de la cookie, nunca su valor', async () => {
  const { listeners, PageLog } = setup({}, [], {}, TABS);
  listeners.cookie({ removed: false, cookie: { ...cookie('_ga', '.marca.com'), value: 'SECRETO-123' } });
  await tick();
  assert.doesNotMatch(JSON.stringify(await PageLog.read(1)), /SECRETO/);
});

test('si el navegador no pudo borrar la cookie, no se anota', async () => {
  const { listeners, PageLog } = setup({}, [], { remove: async () => null }, TABS);
  listeners.cookie({ removed: false, cookie: cookie('_ga', '.marca.com') });
  await tick();
  assert.strictEqual(await PageLog.read(1), null);
});
