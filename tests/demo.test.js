const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const read = (...parts) => fs.readFileSync(path.join(__dirname, '..', ...parts), 'utf8');
const svg = read('web', 'demo.svg');

test('la demostración se reproduce una vez, en menos de 5 s', () => {
  assert.doesNotMatch(svg, /infinite/);
  const animations = [...svg.matchAll(/animation:\w+ ([\d.]+)s [\w-]+(?: ([\d.]+)s)?/g)];
  assert.ok(animations.length >= 6);
  for (const [, duration, delay = 0] of animations) assert.ok(Number(duration) + Number(delay) <= 5);
});

test('la demostración respeta el movimiento reducido y no usa marcas ajenas', () => {
  assert.match(svg, /prefers-reduced-motion: reduce/);
  assert.doesNotMatch(svg, /youtube|twitch/i);
});

test('la web y el README muestran la demostración con texto alternativo', () => {
  const html = read('web', 'index.html');
  assert.match(html, /img-src 'self'/);
  assert.match(html, /<img id="demo" src="demo\.svg"[^>]+alt="[^"]{40,}"/);
  assert.match(read('README.md'), /!\[[^\]]{40,}\]\(web\/demo\.svg\)/);
  assert.match(read('web', 'app.js'), /demo\.svg\?/);
});
