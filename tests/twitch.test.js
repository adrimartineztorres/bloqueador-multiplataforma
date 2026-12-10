const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const { loadScript } = require('./helpers');

const MASTER_URL = 'https://usher.ttvnw.net/api/channel/hls/canal.m3u8?sig=a&token=b&p=1';
const MEDIA_URL = 'https://video-weaver.x.hls.ttvnw.net/v1/playlist/main.m3u8';
const BACKUP_URL = 'https://video-weaver.x.hls.ttvnw.net/v1/playlist/backup.m3u8';

const master = (variant) => [
  '#EXTM3U',
  '#EXT-X-STREAM-INF:BANDWIDTH=100,RESOLUTION=1280x720,FRAME-RATE=60.000',
  variant,
].join('\n');

const clean = [
  '#EXTM3U', '#EXT-X-MEDIA-SEQUENCE:10',
  '#EXTINF:2.000,live', 'https://cdn/limpio.ts',
].join('\n');

const mixed = [
  '#EXTM3U', '#EXT-X-MEDIA-SEQUENCE:10',
  '#EXT-X-DATERANGE:ID="stitched-ad-1",CLASS="twitch-stitched-ad",START-DATE="2026-01-01T00:00:00.000Z",DURATION=2.0',
  '#EXT-X-PROGRAM-DATE-TIME:2026-01-01T00:00:00.000Z',
  '#EXTINF:2.000,Amazon|123', 'https://cdn/anuncio.ts',
  '#EXT-X-PROGRAM-DATE-TIME:2026-01-01T00:00:02.000Z',
  '#EXTINF:2.000,live', 'https://cdn/real.ts',
  '#EXT-X-TWITCH-PREFETCH:https://cdn/prefetch.ts',
].join('\n');

const onlyAds = [
  '#EXTM3U', '#EXT-X-MEDIA-SEQUENCE:10',
  '#EXT-X-DATERANGE:ID="stitched-ad-1",CLASS="twitch-stitched-ad"',
  '#EXTINF:2.000,Amazon|123', 'https://cdn/anuncio.ts',
].join('\n');

// Red de Twitch simulada: `media` es lo que devuelve el stream principal.
function network({ media, backup = null }) {
  const calls = [];
  const fetch = async (input) => {
    const url = typeof input === 'string' ? input : input.url;
    calls.push(url);
    if (url.startsWith('https://gql.twitch.tv/')) {
      return backup
        ? new Response(JSON.stringify({ data: { streamPlaybackAccessToken: { value: 'v', signature: 's' } } }))
        : new Response('{}', { status: 403 });
    }
    if (url === MASTER_URL) return new Response(master(MEDIA_URL));
    if (url.startsWith('https://usher.ttvnw.net/')) return new Response(master(BACKUP_URL));
    if (url === BACKUP_URL) return new Response(backup);
    if (url === MEDIA_URL) return new Response(media());
    return new Response('otro');
  };
  const count = (prefix) => calls.filter((u) => u.startsWith(prefix)).length;
  return { fetch, count };
}

async function play(net) {
  const context = loadScript('content/twitch-injector.js', { fetch: net.fetch });
  await context.fetch(MASTER_URL);
  return async () => (await context.fetch(MEDIA_URL)).text();
}

test('un manifiesto sin anuncios llega intacto y sin peticiones extra', async () => {
  const net = network({ media: () => clean });
  const poll = await play(net);
  assert.strictEqual(await poll(), clean);
  assert.strictEqual(net.count('https://gql.twitch.tv/'), 0);
});

test('con anuncios usa un flujo alternativo limpio', async () => {
  const net = network({ media: () => mixed, backup: clean });
  const poll = await play(net);
  assert.strictEqual(await poll(), clean);
  assert.strictEqual(await poll(), clean);
  assert.strictEqual(net.count('https://gql.twitch.tv/'), 1, 'el flujo alternativo se reutiliza');
});

test('sin alternativa filtra los segmentos de anuncio y ajusta la secuencia', async () => {
  const poll = await play(network({ media: () => mixed }));
  const result = await poll();
  assert.ok(!result.includes('anuncio.ts'));
  assert.ok(!result.includes('PREFETCH'));
  assert.ok(result.includes('real.ts'));
  assert.ok(result.includes('#EXT-X-MEDIA-SEQUENCE:11'));
});

test('si todo es anuncio y no hay alternativa, no vacía el manifiesto', async () => {
  const poll = await play(network({ media: () => onlyAds }));
  assert.strictEqual(await poll(), onlyAds);
});

test('no reintenta en bucle cuando la alternativa falla', async () => {
  const net = network({ media: () => onlyAds });
  const poll = await play(net);
  for (let i = 0; i < 20; i += 1) await poll();
  assert.ok(net.count('https://gql.twitch.tv/') <= 3);
});

test('una alternativa que también trae anuncios se descarta', async () => {
  const net = network({ media: () => mixed, backup: onlyAds });
  const poll = await play(net);
  assert.ok((await poll()).includes('real.ts'));
});

// Plazo simulado de 20 ms en lugar de 3 s para que la prueba no tarde.
const shortTimeout = { timeout: () => AbortSignal.timeout(20) };

test('una petición de respaldo colgada no deja al reproductor sin respuesta', { timeout: 2000 }, async () => {
  const net = network({ media: () => mixed });
  const fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input.url;
    if (!url.startsWith('https://gql.twitch.tv/')) return net.fetch(input, init);
    // Solo termina si se aborta.
    return new Promise((_, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal.reason));
    });
  };
  const context = loadScript('content/twitch-injector.js', { fetch, AbortSignal: shortTimeout });
  await context.fetch(MASTER_URL);
  const result = await (await context.fetch(MEDIA_URL)).text();
  assert.ok(!result.includes('anuncio.ts'));
  assert.ok(result.includes('real.ts'));
});

test('con peticiones lentas responde al llegar al tope y usa después el respaldo hallado', { timeout: 2000 }, async () => {
  const net = network({ media: () => mixed, backup: clean });
  const fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.url;
    // La búsqueda tarda 300 ms, mucho más que el tope simulado.
    if (url.startsWith('https://gql.twitch.tv/')) await new Promise((resolve) => setTimeout(resolve, 300));
    return net.fetch(input, init);
  };
  // Temporizadores 100 veces más rápidos: el tope de 4 s pasa a 40 ms.
  const fastTimeout = (callback, ms, ...args) => setTimeout(callback, ms / 100, ...args);
  const context = loadScript('content/twitch-injector.js', { fetch, setTimeout: fastTimeout });
  await context.fetch(MASTER_URL);

  const started = Date.now();
  const first = await (await context.fetch(MEDIA_URL)).text();
  const elapsed = Date.now() - started;
  assert.ok(elapsed >= 30 && elapsed < 200, `respondió en ${elapsed} ms`);
  assert.ok(!first.includes('anuncio.ts'), 'sin respaldo a tiempo, se quitan los anuncios');
  assert.ok(first.includes('real.ts'));

  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.strictEqual(await (await context.fetch(MEDIA_URL)).text(), clean);
  assert.strictEqual(net.count('https://gql.twitch.tv/'), 1, 'la búsqueda no se repite');
});

test('las peticiones propias llevan plazo y conservan sus opciones', async () => {
  const net = network({ media: () => mixed, backup: clean });
  const own = [];
  const fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url !== MASTER_URL && url !== MEDIA_URL) own.push({ url, init });
    return net.fetch(input, init);
  };
  const context = loadScript('content/twitch-injector.js', { fetch, AbortSignal });
  await context.fetch(MASTER_URL);
  assert.strictEqual(await (await context.fetch(MEDIA_URL)).text(), clean);
  assert.strictEqual(own.length, 3);
  for (const { init } of own) assert.ok(init.signal instanceof AbortSignal);
  const gql = own.find(({ url }) => url.startsWith('https://gql.twitch.tv/')).init;
  assert.strictEqual(gql.method, 'POST');
  assert.strictEqual(gql.headers['Client-ID'], 'kimne78kx3ncx6brgo4mv6wki5h1ko');
});

test('las demás peticiones devuelven la respuesta original', async () => {
  const original = new Response('x');
  const context = loadScript('content/twitch-injector.js', { fetch: async () => original });
  assert.strictEqual(await context.fetch('https://www.twitch.tv/api'), original);
});

function workerPage(responseText) {
  const created = [];
  const blobs = new Map();
  class Worker {
    constructor(url) { this.url = url; created.push(url); }
  }
  class XMLHttpRequest {
    open() {}
    send() { this.status = 200; this.responseText = responseText; }
  }
  class FakeBlob {
    constructor(parts) { this.text = parts.join(''); }
  }
  class FakeURL extends URL {}
  FakeURL.createObjectURL = (blob) => { const url = `blob:nuevo${blobs.size}`; blobs.set(url, blob.text); return url; };
  FakeURL.revokeObjectURL = () => {};
  const context = loadScript('content/twitch-injector.js', {
    fetch: async () => new Response('x'),
    Worker, XMLHttpRequest, Blob: FakeBlob, URL: FakeURL,
    setTimeout: () => 0,
  });
  return { context, created, blobs };
}

test('el worker del reproductor recibe la intercepción antes de su código', async () => {
  const { context, created, blobs } = workerPage('self.codigoOriginal = true;');
  new context.Worker('blob:https://www.twitch.tv/abc');
  const source = blobs.get(created[0]);
  assert.ok(source.endsWith('self.codigoOriginal = true;'));

  const original = async () => new Response('x');
  const scope = { fetch: original, URL, URLSearchParams, Response, Request, Headers, console };
  scope.self = scope;
  vm.runInNewContext(source, scope);
  assert.notStrictEqual(scope.fetch, original);
  assert.strictEqual(scope.codigoOriginal, true);
});

test('un worker que no es blob no se modifica', () => {
  const { context, created } = workerPage('');
  new context.Worker('https://static.twitchcdn.net/w.js');
  assert.strictEqual(created[0], 'https://static.twitchcdn.net/w.js');
});

test('avisa al registro una vez por pausa publicitaria', async () => {
  for (const [backup, media, kind] of [[clean, mixed, 'tw-replaced'], [null, mixed, 'tw-stripped'], [null, onlyAds, 'tw-shown']]) {
    const posted = [];
    const context = loadScript('content/twitch-injector.js', {
      fetch: network({ media: () => media, backup }).fetch,
      postMessage: (data) => posted.push(data.bloqueador),
    });
    await context.fetch(MASTER_URL);
    await context.fetch(MEDIA_URL);
    await context.fetch(MEDIA_URL);
    assert.deepStrictEqual(posted, [kind]);
  }
});
