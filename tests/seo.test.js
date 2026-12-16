const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const WEB = path.join(__dirname, '..', 'web');
const read = (file) => fs.readFileSync(path.join(WEB, file), 'utf8');
const html = read('index.html');
const SITE = 'https://adrimartineztorres.github.io/youtube-twitch-ad-blocker/';
const meta = (name) => new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`).exec(html)?.[1];

test('el título y la descripción dicen lo que se busca y caben en Google', () => {
  const title = /<title>([^<]*)<\/title>/.exec(html)[1];
  for (const word of ['Bloqueador de anuncios', 'YouTube', 'Twitch']) assert.ok(title.includes(word), word);
  assert.ok(title.length <= 65, `título de ${title.length}`);
  const description = meta('description');
  assert.ok(/gratis/i.test(description) && description.includes('YouTube'));
  assert.ok(description.length <= 160, `descripción de ${description.length}`);
  assert.strictEqual(html.match(/<h1[ >]/g).length, 1);
});

test('declara su dirección principal y cómo se ve al compartirla', () => {
  assert.match(html, new RegExp(`<link rel="canonical" href="${SITE}">`));
  assert.strictEqual(meta('og:url'), SITE);
  assert.ok(meta('og:title') && meta('og:description'));
  assert.strictEqual(meta('og:image'), `${SITE}icon.png`);
  assert.ok(fs.existsSync(path.join(WEB, 'icon.png')));
  assert.match(html, /<link rel="icon" href="icon\.png">/);
  assert.match(html, /img-src 'self'/);
});

test('los datos para buscadores son válidos y no inventan valoraciones', () => {
  const data = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)[1]);
  assert.strictEqual(data['@type'], 'SoftwareApplication');
  assert.strictEqual(data.url, SITE);
  assert.strictEqual(data.offers.price, '0');
  assert.strictEqual(data.aggregateRating, undefined);
});

test('el mapa del sitio lista las dos páginas', () => {
  const urls = [...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  assert.deepStrictEqual(urls, [SITE, `${SITE}privacy.html`]);
});

test('la extensión y la web usan el mismo nombre visible', () => {
  const read = (file) => require('node:fs').readFileSync(require('node:path').join(__dirname, '..', file), 'utf8');
  const manifest = JSON.parse(read('extension/manifest.json'));
  assert.strictEqual(manifest.name, 'Bloqueador Youtube/Twitch');
  assert.strictEqual(manifest.action.default_title, manifest.name);
  assert.ok(read('README.md').startsWith(`# ${manifest.name}`));
  for (const file of ['web/index.html', 'web/privacy.html']) {
    assert.ok(read(file).includes(manifest.name), file);
    assert.doesNotMatch(read(file), /Multi-Plataforma/, file);
  }
});
