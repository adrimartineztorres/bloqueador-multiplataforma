const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const { loadScript, tick } = require('./helpers');

function background() {
  const store = { consent: true };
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
  return { store, listeners };
}

test('anota los avisos, agrupa los repetidos y descarta los desconocidos', async () => {
  const { store, listeners } = background();
  listeners.message({ type: 'log', kind: 'yt-skipped' });
  listeners.message({ type: 'log', kind: 'yt-skipped' });
  listeners.message({ type: 'log', kind: 'sponsor', detail: 'x'.repeat(500) });
  listeners.message({ type: 'log', kind: 'inventado' });
  listeners.message({ type: 'otra' });
  await tick();
  assert.deepStrictEqual([...store.log].map((e) => [e.kind, e.count]), [['yt-skipped', 2], ['sponsor', 1]]);
  assert.strictEqual(store.log[1].detail.length, 80);
});

test('el registro nunca pasa de 200 entradas', async () => {
  const { store, listeners } = background();
  for (let i = 0; i < 250; i += 1) listeners.message({ type: 'log', kind: 'sponsor', detail: `n${i}` });
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.strictEqual(store.log.length, 200);
  assert.strictEqual(store.log.at(-1).detail, 'n249');
});

test('anota las peticiones bloqueadas solo con el dominio', async () => {
  const { store, listeners } = background();
  const match = { request: { url: 'https://www.google-analytics.com/collect?secreto=1' } };
  listeners.matched(match);
  listeners.matched(match);
  await tick();
  await tick();
  assert.deepStrictEqual([...store.log].map((e) => [e.kind, e.detail, e.count]), [['network', 'www.google-analytics.com', 2]]);
});

function bridge() {
  const sent = [];
  let listener;
  const context = loadScript('content/log-bridge.js', {
    addEventListener: (_, fn) => { listener = fn; },
    chrome: { runtime: { sendMessage: async (m) => sent.push(m) } },
  });
  const own = vm.runInContext('window', context);
  return { sent, send: (data, source = own) => listener({ data, source }) };
}

test('el puente solo reenvía avisos conocidos de la propia ventana, sin texto de la página', () => {
  const { sent, send } = bridge();
  send({ bloqueador: 'yt-removed', detail: 'texto inyectado' });
  send({ bloqueador: 'sponsor' });
  send({ bloqueador: 'yt-removed' }, {});
  send(null);
  assert.deepStrictEqual(sent.map((m) => ({ ...m })), [{ type: 'log', kind: 'yt-removed' }]);
});

test('el puente limita los avisos por segundo para que una página no inunde el registro', () => {
  const { sent, send } = bridge();
  for (let i = 0; i < 500; i += 1) send({ bloqueador: 'yt-skipped' });
  assert.strictEqual(sent.length, 20);
});
