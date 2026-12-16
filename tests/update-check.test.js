const test = require('node:test');
const assert = require('node:assert');
const { loadScript } = require('./helpers');

const REPO = 'https://github.com/adrimartineztorres/bloqueador-multiplataforma';

function setup({ installType = 'development', version = '1.9.0', store = {}, release, ok = true, now = 1_000_000_000_000 } = {}) {
  const fetched = [];
  const { Actualizar } = loadScript('update-check.js', {
    Date: { now: () => now },
    chrome: {
      runtime: { getManifest: () => ({ version }) },
      management: { getSelf: async () => ({ installType }) },
      storage: { local: {
        get: async (keys) => Object.fromEntries([].concat(keys).filter((key) => key in store).map((key) => [key, store[key]])),
        set: async (values) => Object.assign(store, values),
        remove: async (key) => { delete store[key]; },
      } },
    },
    fetch: async (url) => {
      fetched.push(url);
      if (release instanceof Error) throw release;
      return { ok, json: async () => release };
    },
  });
  return { Actualizar, store, fetched, now };
}

const RELEASE = { tag_name: 'v1.9.1', html_url: `${REPO}/releases/tag/v1.9.1` };

test('isNewer compara los números de versión uno a uno', () => {
  const { Actualizar } = setup();
  assert.strictEqual(Actualizar.isNewer('1.9.1', '1.9.0'), true);
  assert.strictEqual(Actualizar.isNewer('1.10.0', '1.9.9'), true);
  assert.strictEqual(Actualizar.isNewer('2.0', '1.9.9'), true);
  assert.strictEqual(Actualizar.isNewer('1.9.0', '1.9.0'), false);
  assert.strictEqual(Actualizar.isNewer('1.9', '1.9.0'), false);
  assert.strictEqual(Actualizar.isNewer('1.8.9', '1.9.0'), false);
  assert.strictEqual(Actualizar.isNewer('abc', '1.9.0'), false);
  assert.strictEqual(Actualizar.isNewer(undefined, '1.9.0'), false);
});

test('instalada desde la tienda (no descomprimida) no consulta nada', async () => {
  const { Actualizar, fetched, store } = setup({ installType: 'normal', release: RELEASE });
  await Actualizar.check();
  assert.deepStrictEqual(fetched, []);
  assert.deepStrictEqual(store, {});
});

test('descomprimida: consulta la última versión de GitHub y guarda el aviso si es mayor', async () => {
  const { Actualizar, fetched, store, now } = setup({ release: RELEASE });
  await Actualizar.check();
  assert.deepStrictEqual(fetched, ['https://api.github.com/repos/adrimartineztorres/bloqueador-multiplataforma/releases/latest']);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(store.update)), { version: '1.9.1', url: RELEASE.html_url });
  assert.strictEqual(store.updateCheckedAt, now);
});

test('no vuelve a consultar antes de 24 horas', async () => {
  const now = 1_000_000_000_000;
  const { Actualizar, fetched } = setup({ release: RELEASE, store: { updateCheckedAt: now - 3600_000 }, now });
  await Actualizar.check();
  assert.deepStrictEqual(fetched, []);
});

test('si ya tiene esa versión o una mayor, quita el aviso', async () => {
  const { Actualizar, store } = setup({ release: { ...RELEASE, tag_name: 'v1.9.0' }, store: { update: { version: '1.9.1', url: RELEASE.html_url } } });
  await Actualizar.check();
  assert.strictEqual(store.update, undefined);
});

test('un aviso viejo se borra aunque aún no toque consultar', async () => {
  const now = 1_000_000_000_000;
  const { Actualizar, store, fetched } = setup({ version: '1.9.1', now, store: { updateCheckedAt: now - 1000, update: { version: '1.9.1', url: RELEASE.html_url } } });
  await Actualizar.check();
  assert.strictEqual(store.update, undefined);
  assert.deepStrictEqual(fetched, []);
});

test('ignora respuestas raras: etiqueta que no es versión, enlace de otro sitio, error de red o de GitHub', async () => {
  for (const release of [
    { tag_name: 'nightly', html_url: RELEASE.html_url },
    { tag_name: 'v9.9.9', html_url: 'https://malo.example/descarga' },
    { tag_name: 'v9.9.9' },
    null,
    new Error('sin red'),
  ]) {
    const { Actualizar, store } = setup({ release });
    await Actualizar.check();
    assert.strictEqual(store.update, undefined, JSON.stringify(release));
  }
  const { Actualizar, store } = setup({ release: RELEASE, ok: false });
  await Actualizar.check();
  assert.strictEqual(store.update, undefined);
});

test('un aviso guardado con un enlace ajeno se borra al momento, sin esperar al día siguiente', async () => {
  const now = 1_000_000_000_000;
  const { Actualizar, store, fetched } = setup({ now, store: { updateCheckedAt: now - 1000, update: { version: '99.0', url: 'https://phishing.example/' } } });
  await Actualizar.check();
  assert.strictEqual(store.update, undefined);
  assert.deepStrictEqual(fetched, []);
});
