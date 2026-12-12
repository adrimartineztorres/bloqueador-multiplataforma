// Hasta que se acepta el aviso del popup no se anota nada, no se borran cookies ni se usa SponsorBlock.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, loadScript, tick } = require('./helpers');
const { FakeElement } = require('./fake-dom');
const { fakeSession } = require('./fake-session');

function background(store = {}) {
  const listeners = {};
  const on = (name) => ({ addListener: (fn) => { listeners[name] = fn; } });
  const registered = new Map();
  const removed = [];
  const context = loadScript(['cookies.js', 'pagina.js', 'background.js'], {
    chrome: {
      runtime: { id: 'ext', onInstalled: on('installed'), onStartup: on('startup'), onMessage: on('message') },
      tabs: { onUpdated: on('tab'), onRemoved: on('closed'), query: async () => [] },
      cookies: {
        onChanged: on('cookie'),
        getAll: async () => [{ name: '_ga', domain: '.a.com', path: '/' }],
        remove: async (details) => { removed.push(details.name); return details; },
      },
      storage: {
        onChanged: on('changed'),
        session: fakeSession(),
        local: {
          get: async (key) => (key in store ? { [key]: store[key] } : {}),
          set: async (values) => Object.assign(store, values),
        },
      },
      scripting: {
        getRegisteredContentScripts: async () => [...registered.values()],
        registerContentScripts: async (scripts) => scripts.forEach((s) => registered.set(s.id, s)),
        unregisterContentScripts: async ({ ids }) => ids.forEach((id) => registered.delete(id)),
      },
      declarativeNetRequest: {
        updateEnabledRulesets: async () => {},
        setExtensionActionOptions: async () => {},
        updateDynamicRules: async () => {},
        onRuleMatchedDebug: on('matched'),
      },
    },
    setTimeout: (fn) => setTimeout(fn, 0),
  });
  async function use() {
    listeners.installed();
    await tick();
    listeners.tab(1, { status: 'loading', url: 'https://marca.com/' });
    listeners.matched({ rule: { ruleId: 1 }, request: { tabId: 1, type: 'script', url: 'https://ads.example.com/x' } });
    listeners.cookie({ removed: false, cookie: { name: '_gid', domain: '.a.com', path: '/' } });
    listeners.message({ type: 'log', kind: 'yt-skipped' });
    await tick();
    await tick();
  }
  return { store, listeners, registered, removed, use, PageLog: context.PageLog };
}

for (const [nombre, store] of [['sin responder', {}], ['tras decir que no', { consent: false }]]) {
  test(`${nombre}: bloquea, pero no anota, ni borra cookies, ni usa SponsorBlock`, async () => {
    const { store: saved, registered, removed, use, PageLog } = background({ ...store });
    await use();
    assert.ok(registered.has('youtube') && registered.has('twitch') && registered.has('ocultar'));
    assert.strictEqual(registered.has('sponsor'), false);
    assert.deepStrictEqual(removed, []);
    assert.strictEqual(saved.log, undefined);
    assert.strictEqual(saved.stats, undefined);
    assert.strictEqual(await PageLog.read(1), null);
  });
}

test('al aceptar se activan sin reiniciar el registro, las cookies y los patrocinios', async () => {
  const { store, listeners, registered, removed, use, PageLog } = background();
  await use();
  store.consent = true;
  listeners.changed({ consent: {} }, 'local');
  await use();
  assert.ok(registered.has('sponsor'));
  assert.ok(removed.includes('_ga'));
  assert.ok(store.log.length);
  assert.ok(store.stats);
  assert.ok((await PageLog.read(1)).blocked['ads.example.com']);
});

async function popup(store = {}) {
  const ids = ['consent', 'consent-accept', 'consent-decline', 'consent-off', 'consent-review'];
  const nodes = Object.fromEntries(ids.map((id) => [id, new FakeElement('div')]));
  const inputs = ['network', 'cookies', 'sponsor'].map((name) => Object.assign(new FakeElement('input'), { name }));
  let changed;
  loadScript('popup/popup.js', {
    document: { querySelectorAll: () => inputs, getElementById: (id) => nodes[id] || null },
    chrome: { storage: {
      onChanged: { addListener: (fn) => { const before = changed; changed = (...args) => { before?.(...args); fn(...args); }; } },
      local: {
        get: async () => ({ ...store }),
        set: async (values) => {
          Object.assign(store, values);
          changed?.(Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { newValue: v }])), 'local');
        },
      },
    } },
  });
  await tick();
  return { store, nodes, inputs: Object.fromEntries(inputs.map((input) => [input.name, input])) };
}

test('el popup pregunta, y mientras tanto los interruptores que dependen de ello están desactivados', async () => {
  const { nodes, inputs } = await popup();
  assert.strictEqual(nodes.consent.hidden, false);
  assert.strictEqual(nodes['consent-off'].hidden, true);
  assert.deepStrictEqual([inputs.network, inputs.cookies, inputs.sponsor].map((input) => Boolean(input.disabled)), [false, true, true]);
  assert.deepStrictEqual([inputs.cookies.checked, inputs.sponsor.checked], [false, false]);
});

test('«Aceptar» lo guarda, quita el aviso y activa los interruptores', async () => {
  const { store, nodes, inputs } = await popup();
  nodes['consent-accept'].click();
  await tick();
  assert.strictEqual(store.consent, true);
  assert.strictEqual(nodes.consent.hidden, true);
  assert.strictEqual(nodes['consent-off'].hidden, true);
  assert.deepStrictEqual([inputs.cookies.disabled, inputs.cookies.checked, inputs.sponsor.checked], [false, true, true]);
});

test('«No, gracias» lo guarda y deja cómo volver a verlo', async () => {
  const { store, nodes } = await popup();
  nodes['consent-decline'].click();
  await tick();
  assert.strictEqual(store.consent, false);
  assert.strictEqual(nodes.consent.hidden, true);
  assert.strictEqual(nodes['consent-off'].hidden, false);
  nodes['consent-review'].click();
  assert.strictEqual(nodes.consent.hidden, false);
});

test('cambiar otro interruptor no apaga los que están esperando el consentimiento', async () => {
  const { store, inputs } = await popup();
  inputs.network.checked = false;
  inputs.network.listeners.change();
  await tick();
  assert.deepStrictEqual({ ...store.settings }, { network: false, cookies: true, sponsor: true });
});

test('el aviso dice qué datos se usan, a quién se envían y enlaza la política', () => {
  const html = fs.readFileSync(path.join(ROOT, 'popup', 'popup.html'), 'utf8');
  const aviso = html.slice(html.indexOf('id="consent"'), html.indexOf('id="consent-off"'));
  for (const texto of [/dominios bloqueados/, /cookies/, /sponsor\.ajay\.app/, /identificador aleatorio/]) assert.match(aviso, texto);
  assert.match(aviso, /href="https:\/\/adrimartineztorres\.github\.io\/bloqueador-multiplataforma\/privacidad\.html"/);
});

test('la política de privacidad publicada cubre los datos y declara el uso limitado', () => {
  const pagina = fs.readFileSync(path.join(__dirname, '..', 'web', 'privacidad.html'), 'utf8');
  for (const texto of [/sponsor\.ajay\.app/, /cookies/, /dominios/, /identificador aleatorio/, /Limited Use/, /Twitch/]) {
    assert.match(pagina, texto);
  }
});
