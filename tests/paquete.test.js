const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, loadScript, tick } = require('./helpers');

const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

test('manifest V3 con permisos mínimos y archivos existentes', () => {
  const manifest = JSON.parse(read('manifest.json'));
  assert.strictEqual(manifest.manifest_version, 3);
  assert.deepStrictEqual([...manifest.permissions].sort(), ['cookies', 'declarativeNetRequest', 'declarativeNetRequestFeedback', 'scripting', 'sidePanel', 'storage']);
  const files = [
    manifest.background.service_worker,
    manifest.action.default_popup,
    ...Object.values(manifest.icons),
    ...manifest.declarative_net_request.rule_resources.map((r) => r.path),
  ];
  for (const file of files) assert.ok(fs.existsSync(path.join(ROOT, file)), file);
});

test('las reglas son válidas, con ids únicos, y no bloquean los sitios soportados', () => {
  const rules = JSON.parse(read('rules.json'));
  assert.strictEqual(new Set(rules.map((r) => r.id)).size, rules.length);
  for (const rule of rules) {
    assert.strictEqual(rule.action.type, 'block');
    const { requestDomains, urlFilter, resourceTypes } = rule.condition;
    assert.ok(requestDomains || urlFilter);
    assert.ok(resourceTypes.length > 0);
    for (const domain of requestDomains || []) {
      assert.ok(!/(^|\.)(youtube\.com|googlevideo\.com|twitch\.tv|ttvnw\.net|jtvnw\.net)$/.test(domain), domain);
    }
  }
});

test('existen los scripts y CSS que registra background.js', () => {
  const source = read('background.js');
  const files = [];
  // Rutas citadas en `js: [...]`, `css: [...]` e importScripts(...).
  for (const [, list, args] of source.matchAll(/\b(?:js|css):\s*\[([^\]]*)\]|importScripts\??\.?\(([^)]*)\)/g)) {
    for (const [, file] of (list || args).matchAll(/'([^']+)'/g)) files.push(file);
  }
  assert.ok(files.length >= 7, `pocas rutas encontradas: ${files.length}`);
  for (const file of files) assert.ok(fs.existsSync(path.join(ROOT, file)), file);
});

test('SponsorBlock recibe la versión del manifiesto', () => {
  const { version } = JSON.parse(read('manifest.json'));
  const match = read('content/sponsor-api.js').match(/USER_AGENT\s*=\s*'[^'\/]+\/([^']+)'/);
  assert.ok(match, 'no se encuentra USER_AGENT');
  assert.strictEqual(match[1], version);
});

// Recorre la extensión entera para que un script nuevo no quede fuera.
function listScripts(dir = '') {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const rel = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '_metadata' ? [] : listScripts(rel);
    return entry.name.endsWith('.js') ? [rel] : [];
  });
}

test('sin eval, new Function ni scripts externos', () => {
  const scripts = listScripts();
  for (const file of ['background.js', 'content/youtube-injector.js', 'content/twitch-injector.js', 'content/sponsor-skip.js', 'content/sponsor-api.js', 'content/sponsor-ui.js', 'content/log-bridge.js', 'content/ocultar.js', 'popup/popup.js', 'panel/panel.js']) {
    assert.ok(scripts.includes(file), `falta en el recorrido: ${file}`);
  }
  for (const file of scripts) {
    assert.ok(!/\beval\s*\(|new Function\b/.test(read(file)), file);
  }
  assert.ok(!/<script[^>]+src=["']https?:/.test(read('popup/popup.html')));
});

test('el popup refleja y guarda cada módulo', async () => {
  const store = { settings: { youtube: false } };
  const inputs = ['network', 'youtube', 'twitch', 'sponsor'].map((name) => ({
    name,
    checked: false,
    addEventListener(type, fn) { this.change = fn; },
  }));
  loadScript('popup/popup.js', {
    document: { querySelectorAll: () => inputs, getElementById: () => null },
    chrome: { storage: { local: {
      get: async () => store,
      set: async (values) => Object.assign(store, values),
    } } },
  });
  await tick();
  assert.deepStrictEqual(inputs.map((i) => i.checked), [true, false, true, true]);
  inputs[2].checked = false;
  inputs[2].change();
  await tick();
  assert.deepStrictEqual({ ...store.settings }, { network: true, youtube: false, twitch: false, sponsor: true });
});

const os = require('node:os');
const zlib = require('node:zlib');
const { listFiles, pack } = require('../herramientas/empaquetar');

test('el paquete lleva manifest.json en la raíz y deja fuera _metadata', () => {
  const files = listFiles();
  assert.ok(files.includes('manifest.json'));
  assert.ok(files.includes('content/sponsor-api.js'));
  assert.ok(!files.some((file) => file.split('/').includes('_metadata')), files.join(', '));
});

test('el zip generado se lee y coincide con la carpeta', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'empaquetar-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const output = path.join(dir, 'extension.zip');
  const expected = listFiles();
  assert.strictEqual(pack(output), expected.length);

  // Recorre el directorio central a partir del registro de cierre.
  const zip = fs.readFileSync(output);
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(end >= 0, 'falta el registro de cierre');
  const count = zip.readUInt16LE(end + 10);
  let pos = zip.readUInt32LE(end + 16);
  const names = [];
  for (let i = 0; i < count; i += 1) {
    assert.strictEqual(zip.readUInt32LE(pos), 0x02014b50);
    const method = zip.readUInt16LE(pos + 10);
    const crc = zip.readUInt32LE(pos + 16);
    const size = zip.readUInt32LE(pos + 20);
    const nameLength = zip.readUInt16LE(pos + 28);
    const extraLength = zip.readUInt16LE(pos + 30);
    const commentLength = zip.readUInt16LE(pos + 32);
    const localOffset = zip.readUInt32LE(pos + 42);
    const name = zip.toString('utf8', pos + 46, pos + 46 + nameLength);
    names.push(name);

    assert.strictEqual(zip.readUInt32LE(localOffset), 0x04034b50, name);
    const dataStart = localOffset + 30 + zip.readUInt16LE(localOffset + 26) + zip.readUInt16LE(localOffset + 28);
    const stored = zip.subarray(dataStart, dataStart + size);
    const data = method === 8 ? zlib.inflateRawSync(stored) : stored;
    assert.strictEqual(zlib.crc32(data), crc, name);
    assert.ok(data.equals(fs.readFileSync(path.join(ROOT, name))), name);

    pos += 46 + nameLength + extraLength + commentLength;
  }
  assert.deepStrictEqual(names, expected);
});
