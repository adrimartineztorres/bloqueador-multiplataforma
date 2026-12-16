const test = require('node:test');
const assert = require('node:assert');
const { loadScript } = require('./helpers');
const { fakeSession } = require('./fake-session');

function setup(session = fakeSession()) {
  const { PageLog } = loadScript('page-log.js', { chrome: { storage: { session } } });
  return { PageLog, session };
}

test('addBlocked suma por dominio y conserva el tipo', async () => {
  const { PageLog } = setup();
  await PageLog.addBlocked(7, 'doubleclick.net', 'script');
  await PageLog.addBlocked(7, 'doubleclick.net', 'script');
  const record = await PageLog.read(7);
  assert.strictEqual(record.blocked['doubleclick.net'].n, 2);
  assert.strictEqual(record.blocked['doubleclick.net'].type, 'script');
});

test('addBlocked conserva entera una etiqueta «patrón: …» y no la recorta como un dominio', async () => {
  const { PageLog } = setup();
  await PageLog.addBlocked(7, 'patrón: /ads/banner?x=1');
  const record = await PageLog.read(7);
  assert.strictEqual(record.blocked['patrón: /ads/banner?x=1'].n, 1);
});

test('addBlocked sobre una pestaña sin registro lo crea sin sitio', async () => {
  const { PageLog } = setup();
  assert.strictEqual(await PageLog.read(7), null);
  await PageLog.addBlocked(7, 'a.com');
  const record = await PageLog.read(7);
  assert.strictEqual(record.host, '');
  assert.strictEqual(record.blocked['a.com'].type, undefined);
});

test('addCookie agrupa por nombre y dominio', async () => {
  const { PageLog } = setup();
  await PageLog.addCookie(7, '_ga', 'marca.com');
  await PageLog.addCookie(7, '_ga', 'marca.com');
  await PageLog.addCookie(7, '_ga', 'otra.com');
  const { cookies } = await PageLog.read(7);
  assert.deepStrictEqual(cookies.map(({ name, domain, n }) => [name, domain, n]), [['_ga', 'marca.com', 2], ['_ga', 'otra.com', 1]]);
});

test('reset vacía el registro y fija el sitio; remove lo borra', async () => {
  const { PageLog } = setup();
  await PageLog.addBlocked(7, 'a.com');
  await PageLog.addCookie(7, '_ga', 'a.com');
  await PageLog.reset(7, 'www.marca.com');
  const record = await PageLog.read(7);
  assert.strictEqual(record.host, 'www.marca.com');
  assert.deepStrictEqual([Object.keys(record.blocked), record.cookies], [[], []]);
  assert.strictEqual(typeof record.matchedUntil, 'number');
  await PageLog.remove(7);
  assert.strictEqual(await PageLog.read(7), null);
});

test('30 anotaciones a la vez suman 30, sin perder ninguna', async () => {
  const { PageLog } = setup();
  await Promise.all(Array.from({ length: 30 }, () => PageLog.addBlocked(7, 'a.com')));
  assert.strictEqual((await PageLog.read(7)).blocked['a.com'].n, 30);
});

test('un fallo del almacenamiento no bloquea las anotaciones siguientes', async () => {
  const session = fakeSession();
  const set = session.set;
  let failed = false;
  session.set = async (values) => {
    if (!failed) { failed = true; throw new Error('cuota'); }
    return set(values);
  };
  const { PageLog } = setup(session);
  await assert.rejects(PageLog.addBlocked(7, 'a.com'));
  await PageLog.addBlocked(7, 'b.com');
  assert.deepStrictEqual(Object.keys((await PageLog.read(7)).blocked), ['b.com']);
});

test('con más de 100 dominios se va el de menos cuenta, el más antiguo si empatan', async () => {
  const { PageLog } = setup();
  for (let i = 0; i < 5; i += 1) await PageLog.addBlocked(7, 'fijo.com');
  for (let i = 0; i < 100; i += 1) await PageLog.addBlocked(7, `d${i}.com`);
  const domains = Object.keys((await PageLog.read(7)).blocked);
  assert.strictEqual(domains.length, 100);
  assert.ok(domains.includes('fijo.com'));
  assert.ok(!domains.includes('d0.com'));
  assert.ok(domains.includes('d99.com'));
});

test('con más de 100 cookies se va la de menos cuenta, la más antigua si empatan', async () => {
  const { PageLog } = setup();
  for (let i = 0; i < 5; i += 1) await PageLog.addCookie(7, '_ga', 'fijo.com');
  for (let i = 0; i < 100; i += 1) await PageLog.addCookie(7, `c${i}`, 'a.com');
  const { cookies } = await PageLog.read(7);
  assert.strictEqual(cookies.length, 100);
  assert.ok(cookies.some((c) => c.name === '_ga'));
  assert.ok(!cookies.some((c) => c.name === 'c0'));
  assert.ok(cookies.some((c) => c.name === 'c99'));
});

test('solo se guarda el nombre de host: sin esquema, ruta, consulta ni punto inicial', async () => {
  const { PageLog } = setup();
  await PageLog.addBlocked(7, 'https://ads.example.com/p/x?id=123#a', 'script');
  await PageLog.addCookie(7, '_ga', '.marca.com/ruta');
  const record = await PageLog.read(7);
  assert.deepStrictEqual(Object.keys(record.blocked), ['ads.example.com']);
  assert.strictEqual(record.cookies[0].domain, 'marca.com');
  assert.doesNotMatch(JSON.stringify(record), /[/?#]|:\/\//);
});

test('setMatchedUntil guarda la marca de tiempo sin tocar lo demás', async () => {
  const { PageLog } = setup();
  await PageLog.addBlocked(7, 'a.com');
  await PageLog.setMatchedUntil(7, 12345);
  const record = await PageLog.read(7);
  assert.strictEqual(record.matchedUntil, 12345);
  assert.strictEqual(record.blocked['a.com'].n, 1);
});
