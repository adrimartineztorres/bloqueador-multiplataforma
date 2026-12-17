const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { tick } = require('./helpers');

const SOURCE = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
const REPO = 'https://github.com/adrimartineztorres/youtube-twitch-ad-blocker/releases';
const ORIGINAL = `${REPO}/latest`;
const DOWNLOADS = `${REPO}/download/v1.2.3/`;

const asset = (name, url = DOWNLOADS + name) => ({ name, browser_download_url: url, download_count: 2 });

// Ejecuta la página con una red simulada: cualquier dirección no prevista falla.
async function loadPage({ counter = { value: 12345 }, assets = [] } = {}) {
  const elements = {
    visitas: { textContent: '…' },
    version: { textContent: '…' },
    descargar: { href: ORIGINAL },
  };
  const session = new Map();
  const respond = (body) => Promise.resolve({ json: () => Promise.resolve(body) });
  vm.runInNewContext(SOURCE, {
    document: { getElementById: (id) => elements[id] },
    sessionStorage: {
      getItem: (key) => (session.has(key) ? session.get(key) : null),
      setItem: (key, value) => session.set(key, String(value)),
    },
    fetch: (url) => {
      if (url.startsWith('https://abacus.jasoncameron.dev/hit/')) return respond(counter);
      if (url.startsWith('https://api.github.com/repos/')) return respond([{ tag_name: 'v1.2.3', assets }]);
      return Promise.reject(new Error(`Petición no prevista: ${url}`));
    },
  }, { filename: 'web/app.js' });
  await tick();
  return { elements, session };
}

test('la web enlaza al zip de Chrome aunque el de Firefox llegue primero', async () => {
  const { elements } = await loadPage({ assets: [asset('extension-firefox.zip'), asset('extension.zip')] });
  assert.equal(elements.descargar.href, `${DOWNLOADS}extension.zip`);
  assert.equal(elements.version.textContent, 'v1.2.3');
});

test('la web no muestra una cifra de descargas, que no es comparable con las visitas', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
  assert.doesNotMatch(html, /id="descargas"/);
  assert.doesNotMatch(SOURCE, /download_count/);
});

test('si solo está el zip de Firefox, la web conserva el enlace original', async () => {
  const { elements } = await loadPage({ assets: [asset('extension-firefox.zip')] });
  assert.equal(elements.descargar.href, ORIGINAL);
  assert.equal(elements.version.textContent, 'v1.2.3');
});

test('si extension.zip apunta a una dirección ajena, la web conserva el enlace original', async () => {
  const { elements } = await loadPage({ assets: [asset('extension.zip', 'https://example.com/extension.zip')] });
  assert.equal(elements.descargar.href, ORIGINAL);
  assert.equal(elements.version.textContent, 'v1.2.3');
});

test('el contador correcto muestra la cifra y guarda la visita', async () => {
  const { elements, session } = await loadPage({ counter: { value: 12345 } });
  assert.equal(elements.visitas.textContent, '12.345');
  assert.equal(session.get('visita-contada'), '1');
});

test('si el contador responde con un error, se muestra «—» y la visita no se guarda', async () => {
  for (const counter of [{ error: 'Key not found' }, { value: null }]) {
    const { elements, session } = await loadPage({ counter });
    assert.equal(elements.visitas.textContent, '—');
    assert.equal(session.has('visita-contada'), false);
  }
});
