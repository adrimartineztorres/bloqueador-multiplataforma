const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const { loadScript, tick } = require('./helpers');

const PLAYER_URL = 'https://www.youtube.com/youtubei/v1/player?key=x';
const withAds = () => ({
  videoDetails: { videoId: 'abc' },
  adPlacements: [1],
  playerAds: [2],
  adSlots: [3],
});

function fakePlayer() {
  const classes = new Set();
  const video = { muted: false, playbackRate: 1.5, currentTime: 3, duration: 30 };
  let clicks = 0;
  const player = {
    isConnected: true,
    classList: { contains: (c) => classes.has(c) },
    querySelector: (selector) => {
      if (selector === 'video') return video;
      return classes.has('ad-showing') ? { click: () => { clicks += 1; } } : null;
    },
  };
  return { player, video, classes, clicks: () => clicks };
}

const posted = [];

function page({ fetch, player, doc, globals } = {}) {
  const observers = [];
  const events = {};
  class MutationObserver {
    constructor(callback) { this.callback = callback; this.connected = false; observers.push(this); }
    observe(target, options) { this.target = target; this.options = options; this.connected = true; }
    disconnect() { this.connected = false; }
  }
  class XMLHttpRequest {
    open(method, url) { this.url = url; }
    get responseText() { return this.body; }
    get response() { return this.responseType === 'json' ? JSON.parse(this.body) : this.body; }
  }
  const listen = (name, fn) => { (events[name] ||= []).push(fn); };
  let current = player;
  const context = loadScript('content/youtube-injector.js', {
    fetch: fetch || (async () => new Response('{}')),
    XMLHttpRequest,
    MutationObserver,
    postMessage: (data) => posted.push(data.bloqueador),
    location: { href: 'https://www.youtube.com/watch?v=abc' },
    ...globals,
    addEventListener: listen,
    document: {
      addEventListener: listen,
      getElementById: (id) => (id === 'movie_player' && current ? current : null),
      createElement: () => ({}),
      documentElement: { appendChild() {} },
      ...doc,
    },
  });
  const emit = (name) => (events[name] || []).forEach((fn) => fn());
  const setPlayer = (next) => { current = next; };
  return { context, observers, emit, setPlayer };
}

test('fetch del reproductor llega sin claves de anuncios', async () => {
  const { context } = page({ fetch: async () => new Response(JSON.stringify(withAds()), { status: 200 }) });
  const data = await (await context.fetch(PLAYER_URL)).json();
  assert.deepStrictEqual(data, { videoDetails: { videoId: 'abc' } });
});

test('limpia también playerResponse anidado en listas', async () => {
  const body = JSON.stringify([{ playerResponse: withAds() }]);
  const { context } = page({ fetch: async () => new Response(body) });
  const data = await (await context.fetch('https://www.youtube.com/youtubei/v1/get_watch')).json();
  assert.deepStrictEqual(data, [{ playerResponse: { videoDetails: { videoId: 'abc' } } }]);
});

test('una respuesta que no es JSON llega intacta', async () => {
  const { context } = page({ fetch: async () => new Response('"adSlots" <roto') });
  assert.strictEqual(await (await context.fetch(PLAYER_URL)).text(), '"adSlots" <roto');
});

test('otras URLs devuelven la respuesta original', async () => {
  const original = new Response(JSON.stringify(withAds()));
  const { context } = page({ fetch: async () => original });
  assert.strictEqual(await context.fetch('https://www.youtube.com/otra'), original);
});

test('ytInitialPlayerResponse se limpia al asignarse', () => {
  const { context } = page();
  context.ytInitialPlayerResponse = withAds();
  assert.deepStrictEqual(context.ytInitialPlayerResponse, { videoDetails: { videoId: 'abc' } });
});

test('XHR del reproductor se limpia en texto y en json', () => {
  const { context } = page();
  const text = new context.XMLHttpRequest();
  text.open('POST', PLAYER_URL);
  text.body = JSON.stringify(withAds());
  assert.strictEqual(JSON.parse(text.responseText).adPlacements, undefined);

  const json = new context.XMLHttpRequest();
  json.open('POST', PLAYER_URL);
  json.responseType = 'json';
  json.body = JSON.stringify(withAds());
  assert.strictEqual(json.response.playerAds, undefined);
});

test('un XHR reutilizado para otra URL deja de filtrarse', () => {
  const { context } = page();
  const xhr = new context.XMLHttpRequest();
  xhr.open('POST', PLAYER_URL);
  xhr.open('GET', 'https://www.youtube.com/otra');
  xhr.body = JSON.stringify(withAds());
  assert.strictEqual(xhr.responseText, xhr.body);
});

test('durante un anuncio silencia y salta; después restaura', async () => {
  const fake = fakePlayer();
  const { observers, emit } = page({ player: fake.player });
  const observer = observers.at(-1);
  assert.strictEqual(observer.target, fake.player);
  assert.ok(!observer.options.subtree);

  fake.classes.add('ad-showing');
  observer.callback();
  assert.strictEqual(fake.video.muted, true);
  assert.strictEqual(fake.video.playbackRate, 16);
  assert.ok(fake.video.currentTime > 29);
  assert.ok(fake.clicks() >= 1);

  fake.classes.delete('ad-showing');
  observer.callback();
  assert.strictEqual(fake.video.muted, false);
  assert.strictEqual(fake.video.playbackRate, 1.5);
  emit('pagehide');
  await tick();
});

test('al cambiar de vídeo desconecta el observador anterior', () => {
  const fake = fakePlayer();
  const { observers, emit, setPlayer } = page({ player: fake.player });
  const next = fakePlayer();
  setPlayer(next.player);
  emit('yt-navigate-finish');
  assert.strictEqual(observers.filter((o) => o.connected).length, 1);
  assert.strictEqual(observers.length, 2);
  assert.strictEqual(observers.find((o) => o.connected).target, next.player);
  emit('pagehide');
  assert.strictEqual(observers.filter((o) => o.connected).length, 0);
});

test('sin anuncio no toca el vídeo', () => {
  const fake = fakePlayer();
  const { observers, emit } = page({ player: fake.player });
  observers.at(-1).callback();
  assert.deepStrictEqual(fake.video, { muted: false, playbackRate: 1.5, currentTime: 3, duration: 30 });
  emit('pagehide');
});

test('avisa al registro cuando elimina o salta anuncios', async (t) => {
  const fake = fakePlayer();
  const { context, observers, emit } = page({ player: fake.player });
  t.after(() => emit('pagehide'));
  context.ytInitialPlayerResponse = { videoDetails: {} };
  context.ytInitialPlayerResponse = withAds();
  fake.classes.add('ad-showing');
  observers.at(-1).callback();
  observers.at(-1).callback();
  assert.deepStrictEqual(posted.slice(-2), ['yt-removed', 'yt-skipped']);
});

test('navegar con el mismo reproductor no cuenta otra vez el anuncio ni lo restaura', (t) => {
  const fake = fakePlayer();
  const { observers, emit } = page({ player: fake.player });
  t.after(() => emit('pagehide'));
  const before = posted.length;
  fake.classes.add('ad-showing');
  observers.at(-1).callback();
  // Anota cualquier vuelta del sonido o de la velocidad mientras dura el anuncio.
  const restored = [];
  for (const [key, during] of [['muted', true], ['playbackRate', 16]]) {
    let value = fake.video[key];
    Object.defineProperty(fake.video, key, {
      get: () => value,
      set: (next) => { if (next !== during) restored.push(key); value = next; },
    });
  }
  emit('yt-navigate-finish');
  emit('pageshow');
  assert.deepStrictEqual(restored, []);
  assert.strictEqual(fake.video.muted, true);
  assert.strictEqual(fake.video.playbackRate, 16);
  assert.deepStrictEqual(posted.slice(before), ['yt-skipped']);
  assert.strictEqual(observers.filter((o) => o.connected).length, 1);
});

// --- Aviso «los bloqueadores de anuncios no están permitidos» ---
const ENFORCEMENT = { auxiliaryUi: { messageRenderers: { enforcementMessageViewModel: { text: 'aviso' }, otro: { ok: 1 } } } };

test('quita el aviso de bloqueador de las respuestas, aunque no traigan anuncios, y deja lo demás', async () => {
  const body = { videoDetails: { videoId: 'abc' }, ...structuredClone(ENFORCEMENT) };
  const { context } = page({ fetch: async () => new Response(JSON.stringify(body), { status: 200 }) });
  const data = await (await context.fetch(PLAYER_URL)).json();
  assert.deepStrictEqual(data, { videoDetails: { videoId: 'abc' }, auxiliaryUi: { messageRenderers: { otro: { ok: 1 } } } });
});

test('quita el aviso también del ytInitialPlayerResponse de la primera carga', () => {
  const { context } = page();
  context.ytInitialPlayerResponse = structuredClone(ENFORCEMENT);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(context.ytInitialPlayerResponse)), { auxiliaryUi: { messageRenderers: { otro: { ok: 1 } } } });
});

// --- Valores fijos que dejan sin efecto la detección del bloqueador en el propio reproductor ---
const run = (context, code) => vm.runInContext(code, context);

test('Object.prototype lleva adBlocksFound a 0 y hasAllowedInstreamAd a true, sin colarse al recorrer objetos', () => {
  const { context } = page();
  assert.strictEqual(run(context, '({}).adBlocksFound'), 0);
  assert.strictEqual(run(context, '({}).hasAllowedInstreamAd'), true);
  // Aunque YouTube intente cambiarlos, siguen igual.
  assert.strictEqual(run(context, "const o = {}; o.adBlocksFound = 5; o.hasAllowedInstreamAd = false; o.adBlocksFound + ':' + o.hasAllowedInstreamAd"), '0:true');
  // No son enumerables: no aparecen en for-in, Object.keys ni JSON.
  assert.strictEqual(run(context, "const l = []; for (const k in {}) l.push(k); l.length + ':' + Object.keys({}).length + ':' + JSON.stringify({})"), '0:0:{}');
});

// YouTube usa «hasAllowedInstreamAd» también como nombre de método: si se descarta, no salen los relacionados.
test('si YouTube define hasAllowedInstreamAd como método, se conserva', () => {
  const { context } = page();
  assert.strictEqual(run(context, 'function Lista() {} Lista.prototype.hasAllowedInstreamAd = function (x) { return x + 1; }; new Lista().hasAllowedInstreamAd(1)'), 2);
  assert.strictEqual(run(context, '({}).hasAllowedInstreamAd'), true);
});

test('cuando YouTube crea yt.config_.openPopupConfig, adBlockMessageViewModel queda en false', () => {
  const { context } = page();
  const value = run(context, "window.yt = {}; yt.config_ = { openPopupConfig: { supportedPopups: { adBlockMessageViewModel: true, otro: 1 } } }; [yt.config_.openPopupConfig.supportedPopups.adBlockMessageViewModel, yt.config_.openPopupConfig.supportedPopups.otro].join(':')");
  assert.strictEqual(value, 'false:1');
});

test('cuando YouTube crea ytplayer.config.args, raw_player_response.adPlacements queda vacío', () => {
  const { context } = page();
  const value = run(context, "window.ytplayer = {}; ytplayer.config = { args: { raw_player_response: { adPlacements: [1, 2], videoDetails: 'v' } } }; JSON.stringify([ytplayer.config.args.raw_player_response.adPlacements, ytplayer.config.args.raw_player_response.videoDetails])");
  assert.strictEqual(value, '[[],"v"]');
});

test('si la ruta ya existía al cargar el script, también se fija', () => {
  const { context } = page({ globals: { yt: { config_: { openPopupConfig: { supportedPopups: { adBlockMessageViewModel: true } } } } } });
  assert.strictEqual(run(context, 'yt.config_.openPopupConfig.supportedPopups.adBlockMessageViewModel'), false);
});

// YouTube ya te tiene marcado cuando manda el aviso «bka»: si falta, su reproductor cae en la pantalla
// genérica «Se ha producido un error» (código 282054944) en vez de mostrar el aviso. Se deja pasar.
test('el aviso «bka» de YouTube se conserva y el aviso normal sigue quitándose', async () => {
  const body = {
    videoDetails: { videoId: 'abc' },
    adPlacements: [1],
    auxiliaryUi: { messageRenderers: { bkaEnforcementMessageViewModel: { displayType: 'PLAYER' }, enforcementMessageViewModel: { text: 'aviso' }, otro: { ok: 1 } } },
  };
  const { context } = page({ fetch: async () => new Response(JSON.stringify(body), { status: 200 }) });
  const data = await (await context.fetch(PLAYER_URL)).json();
  assert.deepStrictEqual(data, {
    videoDetails: { videoId: 'abc' },
    auxiliaryUi: { messageRenderers: { bkaEnforcementMessageViewModel: { displayType: 'PLAYER' }, otro: { ok: 1 } } },
  });
});

function popupPage({ paused = true } = {}) {
  const removed = [];
  const dialog = { remove: () => removed.push('dialog') };
  const message = { closest: (selector) => (selector === 'tp-yt-paper-dialog' ? dialog : null), remove: () => removed.push('message') };
  const backdrop = { classList: { remove: (name) => removed.push('backdrop-' + name) } };
  let played = 0;
  const video = { paused, ended: false, play: () => { played += 1; return Promise.resolve(); } };
  const state = { present: false };
  const doc = {
    querySelector: (selector) => {
      if (selector === 'ytd-popup-container') return { id: 'popup' };
      if (selector === 'ytd-enforcement-message-view-model') return state.present ? message : null;
      if (selector === 'video') return video;
      return null;
    },
    querySelectorAll: (selector) => (selector === 'tp-yt-iron-overlay-backdrop.opened' ? [backdrop] : []),
    body: { style: { overflow: 'hidden' } },
  };
  const view = page({ doc });
  view.emit('yt-navigate-finish'); // El contenedor de avisos existe cuando la página termina de cargar.
  const watcher = view.observers.find((o) => o.target?.id === 'popup');
  return { ...view, watcher, state, removed, video, played: () => played, doc };
}

test('vigila los avisos emergentes de YouTube con un observador propio, solo de altas y bajas de hijos', () => {
  const { watcher } = popupPage();
  assert.ok(watcher);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(watcher.options)), { childList: true, subtree: true });
});

test('si sale el aviso de bloqueador lo quita, libera el scroll y reanuda el vídeo', () => {
  const { watcher, state, removed, played, doc } = popupPage();
  state.present = true;
  watcher.callback();
  assert.deepStrictEqual(removed, ['dialog', 'backdrop-opened']);
  assert.strictEqual(doc.body.style.overflow, '');
  assert.strictEqual(played(), 1);
});

test('otros avisos emergentes no se tocan y el vídeo no se reanuda', () => {
  const { watcher, removed, played } = popupPage();
  watcher.callback();
  assert.deepStrictEqual(removed, []);
  assert.strictEqual(played(), 0);
});

test('un vídeo que no estaba en pausa no se vuelve a reproducir', () => {
  const { watcher, state, played } = popupPage({ paused: false });
  state.present = true;
  watcher.callback();
  assert.strictEqual(played(), 0);
});
