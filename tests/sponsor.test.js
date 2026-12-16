const test = require('node:test');
const assert = require('node:assert');
const { createHash, webcrypto } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { loadScript, tick, ROOT } = require('./helpers');
const { FakeElement } = require('./fake-dom');

const FILES = ['content/sponsor-api.js', 'content/sponsor-ui.js', 'content/sponsor-skip.js'];
const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const prefix = (id) => createHash('sha256').update(id).digest('hex').slice(0, 4);
const seg = (start, end, extra = {}) => ({ segment: [start, end], actionType: 'skip', category: 'sponsor', UUID: 'uuid-1', ...extra });
const reply = (videoID, ...segments) => new Response(JSON.stringify([
  { videoID: 'otroVideo', segments: [seg(0, 500)] },
  { videoID, segments },
]));

// Reloj falso: deja avanzar el tiempo de los temporizadores sin esperar.
function clock() {
  let now = 0;
  let last = 0;
  const pending = new Map();
  return {
    setTimeout: (fn, ms) => { pending.set(++last, { fn, at: now + ms }); return last; },
    clearTimeout: (id) => { pending.delete(id); },
    advance(ms) {
      now += ms;
      for (const [id, timer] of [...pending]) {
        if (timer.at <= now) { pending.delete(id); timer.fn(); }
      }
    },
  };
}

function page({ fetch, id = 'video1', href, store = {}, sendMessage, timers } = {}) {
  const events = {};
  const calls = [];
  const messages = [];
  let changed;
  const location = { href: href || `https://www.youtube.com/watch?v=${id}` };
  const classes = new Set();

  const root = new FakeElement('html'); root.root = true;
  const player = new FakeElement('div');
  const controls = new FakeElement('div');
  const settingsButton = new FakeElement('button');
  const bar = new FakeElement('div');
  controls.append(settingsButton);
  player.append(controls, bar);
  root.append(player);
  const video = { currentTime: 0, duration: 200 };
  player.classList = { contains: (c) => classes.has(c) };
  player.querySelector = (selector) => ({ video, '.ytp-right-controls': controls, '.ytp-progress-bar': bar }[selector] || null);

  loadScript(FILES, {
    crypto: webcrypto,
    TextEncoder,
    AbortSignal,
    ...(timers ? { setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout } : {}),
    location,
    fetch: async (url, init = {}) => {
      calls.push({ url, init });
      return fetch ? fetch(url, init) : reply(id, seg(10, 40));
    },
    chrome: {
      runtime: { sendMessage: sendMessage || (async (message) => messages.push(message)) },
      storage: {
        onChanged: { addListener: (fn) => { changed = fn; } },
        local: {
          get: async (key) => (key in store ? { [key]: store[key] } : {}),
          set: async (values) => Object.assign(store, values),
        },
      },
    },
    document: {
      addEventListener: (name, fn) => { events[name] = fn; },
      getElementById: (name) => (name === 'movie_player' ? player : null),
      createElement: (tag) => new FakeElement(tag),
      createElementNS: (_, tag) => new FakeElement(tag),
      get activeElement() { return root.activeElement; },
    },
  });

  const at = (seconds, target = video) => {
    video.currentTime = seconds;
    events.timeupdate({ target });
    return video.currentTime;
  };
  const navigate = (next) => {
    location.href = `https://www.youtube.com/watch?v=${next}`;
    events['yt-navigate-finish']();
  };
  const press = async (label) => {
    const button = player.button(label);
    assert.ok(button, `no hay botón «${label}» en: ${player.textContent}`);
    button.click();
    await tick();
  };
  const posts = () => calls.filter((c) => c.init.method === 'POST');
  const focused = () => root.activeElement;
  // Dispara un oyente del documento con el objeto de evento que se le pase.
  const emit = (name, event) => events[name](event);
  return { at, navigate, emit, press, posts, focused, calls, classes, player, controls, bar, video, settingsButton, messages, store, changed: (...a) => changed(...a) };
}

// Espera a que lleguen los tramos en vez de un plazo fijo: el primer cifrado del
// proceso puede tardar más de lo que dura tick() con el equipo cargado.
async function loaded(bar) {
  const start = Date.now();
  while (!bar.find((node) => node.title === 'Patrocinio') && Date.now() - start < 3000) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

const ALL_OFF = Object.fromEntries(['sponsor', 'selfpromo', 'interaction', 'intro', 'outro', 'preview', 'filler', 'music_offtopic'].map((name) => [name, 'off']));

test('salta el tramo patrocinado, avisa y lo anota en el registro', async () => {
  const { at, player, bar, messages } = page();
  await loaded(bar);
  assert.strictEqual(at(5), 5);
  assert.strictEqual(at(10.2), 40);
  assert.match(player.textContent, /Patrocinio saltado/);
  assert.deepStrictEqual({ ...messages[0] }, { type: 'log', kind: 'sponsor', detail: 'Patrocinio 0:10–0:40' });
});

test('«Deshacer» vuelve al principio del tramo y no lo salta otra vez', async () => {
  const { at, press, video } = page();
  await tick();
  at(11);
  await press('Deshacer');
  assert.strictEqual(video.currentTime, 10);
  assert.strictEqual(at(11), 11);
});

test('al retroceder vuelve a saltarlo, sin recargar la página', async () => {
  const { at } = page();
  await tick();
  assert.strictEqual(at(11), 40);
  assert.strictEqual(at(41), 41);
  assert.strictEqual(at(5), 5);
  assert.strictEqual(at(10.2), 40, 'retrocediendo antes del tramo');
  assert.strictEqual(at(25), 40, 'retrocediendo a la mitad del tramo');
});

test('tras «Deshacer» se ve una vez; al volver atrás se salta de nuevo', async () => {
  const { at, press } = page();
  await tick();
  at(11);
  await press('Deshacer');
  assert.strictEqual(at(20), 20);
  assert.strictEqual(at(15), 15, 'moverse dentro del tramo no lo salta');
  at(40.5);
  assert.strictEqual(at(20), 40);
});

test('solo envía 4 caracteres cifrados, sin cookies ni referente', async () => {
  const { calls } = page({ id: 'secretoXYZ1' });
  await tick();
  assert.strictEqual(calls.length, 1);
  const url = new URL(calls[0].url);
  assert.strictEqual(url.pathname, `/api/skipSegments/${prefix('secretoXYZ1')}`);
  assert.ok(!calls[0].url.includes('secretoXYZ1'));
  assert.deepStrictEqual(JSON.parse(url.searchParams.get('categories')), ['sponsor', 'selfpromo', 'interaction', 'intro', 'outro', 'preview', 'filler', 'music_offtopic']);
  assert.strictEqual(calls[0].init.credentials, 'omit');
  assert.strictEqual(calls[0].init.referrerPolicy, 'no-referrer');
});

test('una categoría manual ofrece «Saltar» sin saltar sola', async () => {
  const { at, press, video } = page({
    store: { categories: { sponsor: 'off', intro: 'manual' } },
    fetch: () => reply('video1', seg(10, 40, { category: 'intro' })),
  });
  await tick();
  assert.strictEqual(at(11), 11);
  await press('Saltar');
  assert.strictEqual(video.currentTime, 40);
});

test('con todas las categorías apagadas no consulta nada', async () => {
  const { calls } = page({ store: { categories: ALL_OFF } });
  await tick();
  assert.strictEqual(calls.length, 0);
});

test('cambiar las categorías vuelve a consultar', async () => {
  const view = page();
  await tick();
  view.store.categories = { sponsor: 'auto', outro: 'auto' };
  view.changed({ categories: {} }, 'local');
  await tick();
  assert.strictEqual(view.calls.length, 2);
});

test('pone su botón al principio de los controles derechos y pinta el tramo en la barra', async () => {
  const { at, controls, bar } = page();
  await tick();
  at(1);
  assert.strictEqual(controls.children[0].title, 'Patrocinios');
  assert.strictEqual(controls.children.length, 2);
  const mark = bar.find((n) => n.title === 'Patrocinio');
  assert.strictEqual(mark.style.left, '5%');
  assert.strictEqual(mark.style.width, '15%');
});

test('no actúa durante un anuncio ni sobre otros vídeos de la página', async () => {
  const { at, classes } = page();
  await tick();
  assert.strictEqual(at(11, {}), 11);
  classes.add('ad-showing');
  assert.strictEqual(at(11), 11);
});

test('ignora los tramos que no son de salto', async () => {
  const { at } = page({ fetch: () => reply('video1', seg(10, 40, { actionType: 'mute' })) });
  await tick();
  assert.strictEqual(at(11), 11);
});

test('al cambiar de vídeo olvida los tramos anteriores y sus marcas', async () => {
  const { at, navigate, bar } = page({ fetch: () => reply('video1', seg(10, 40)) });
  await tick();
  at(1);
  navigate('video2');
  await tick();
  assert.strictEqual(at(11), 11);
  assert.strictEqual(bar.find((n) => n.title === 'Patrocinio'), null);
});

test('una respuesta que llega tarde no se aplica al vídeo siguiente', async () => {
  let release;
  const slow = new Promise((resolve) => { release = resolve; });
  let first = true;
  const { at, navigate } = page({
    fetch: () => {
      if (!first) return new Response('Not Found', { status: 404 });
      first = false;
      return slow;
    },
  });
  await tick();
  navigate('video2');
  await tick();
  release(reply('video1', seg(10, 40)));
  await tick();
  assert.strictEqual(at(11), 11);
});

test('si el servicio falla, el vídeo sigue normal', async () => {
  const { at } = page({ fetch: () => { throw new Error('sin red'); } });
  await tick();
  assert.strictEqual(at(11), 11);
});

test('enviar un tramo exige marcarlo y confirmar; manda solo lo anunciado', async () => {
  const view = page({ fetch: (url, init) => (init.method === 'POST' ? new Response('[]') : new Response('', { status: 404 })) });
  await tick();
  view.at(20);
  await view.press('Patrocinios');
  await view.press('Marcar inicio');
  view.at(50);
  await view.press('Marcar fin');
  await view.press('Enviar');
  assert.strictEqual(view.posts().length, 0, 'sin confirmar no se publica nada');
  assert.strictEqual(view.store.sponsorUserID, undefined);
  await view.press('Confirmar envío público');
  assert.strictEqual(view.posts().length, 1);
  const body = JSON.parse(view.posts()[0].init.body);
  assert.strictEqual(new URL(view.posts()[0].url).pathname, '/api/skipSegments');
  assert.deepStrictEqual(body.segments, [{ segment: [20, 50], category: 'sponsor', actionType: 'skip' }]);
  assert.strictEqual(body.videoID, 'video1');
  assert.strictEqual(body.videoDuration, 200);
  assert.match(body.userID, /^[A-Za-z0-9]{36}$/);
  assert.strictEqual(body.userID, view.store.sponsorUserID);
  assert.strictEqual(body.userAgent, `BloqueadorMultiPlataforma/${version}`);
  assert.match(view.player.textContent, /Tramo enviado/);
});

test('un tramo con el fin antes del inicio no se puede enviar', async () => {
  const view = page();
  await tick();
  view.at(50);
  await view.press('Patrocinios');
  await view.press('Marcar inicio');
  view.video.currentTime = 30;
  await view.press('Marcar fin');
  assert.strictEqual(view.player.button('Enviar'), null);
  assert.match(view.player.textContent, /posterior al inicio/);
});

test('si el servidor rechaza el envío, explica el motivo sin su texto ni el código', async () => {
  const view = page({ fetch: (url, init) => (init.method === 'POST' ? new Response('Duplicado', { status: 409 }) : new Response('', { status: 404 })) });
  await tick();
  view.at(20);
  await view.press('Patrocinios');
  await view.press('Marcar inicio');
  view.video.currentTime = 50;
  await view.press('Marcar fin');
  await view.press('Enviar');
  await view.press('Confirmar envío público');
  assert.match(view.player.textContent, /Ese tramo ya se había enviado/);
  assert.doesNotMatch(view.player.textContent, /Duplicado|409/);
});

test('cada código de rechazo se traduce a una frase sin el número', async () => {
  const cases = [
    [400, 'Los datos del tramo no son válidos'],
    [403, 'SponsorBlock ha rechazado el envío'],
    [429, 'Demasiados intentos; espera un poco'],
    [503, 'SponsorBlock no está disponible ahora'],
    [418, 'SponsorBlock no ha aceptado la petición'],
  ];
  for (const [code, text] of cases) {
    const view = page({ fetch: (url, init) => (init.method === 'POST' ? new Response('detalle interno', { status: code }) : new Response('', { status: 404 })) });
    await readyToConfirm(view);
    await view.press('Confirmar envío público');
    assert.ok(view.player.textContent.includes(text), `${code}: ${view.player.textContent}`);
    assert.doesNotMatch(view.player.textContent, new RegExp(`detalle interno|${code}`));
  }
});

test('votar envía el sentido del voto con el mismo identificador', async () => {
  const view = page({ store: { sponsorUserID: 'x'.repeat(36) } });
  await tick();
  view.at(1);
  await view.press('Patrocinios');
  await view.press('Voto negativo');
  const url = new URL(view.posts()[0].url);
  assert.strictEqual(url.pathname, '/api/voteOnSponsorTime');
  assert.strictEqual(url.searchParams.get('UUID'), 'uuid-1');
  assert.strictEqual(url.searchParams.get('type'), '0');
  assert.strictEqual(url.searchParams.get('userID'), 'x'.repeat(36));
});

test('abrir el panel cierra el aviso para que no se superpongan', async () => {
  const { at, press, player } = page();
  await tick();
  at(11);
  await press('Patrocinios');
  assert.strictEqual(player.button('Deshacer'), null);
});

const manual = () => ({
  store: { categories: { sponsor: 'off', intro: 'manual' } },
  fetch: (url, init) => (init.method === 'POST' ? new Response('[]') : reply('video1', seg(10, 40, { category: 'intro' }))),
});

// Deja un tramo de 20 s a 50 s marcado y el panel en «Confirmar envío público».
async function readyToConfirm(view) {
  await tick();
  view.at(20);
  await view.press('Patrocinios');
  await view.press('Marcar inicio');
  view.video.currentTime = 50;
  await view.press('Marcar fin');
  await view.press('Enviar');
}

test('cerrar el aviso de «Saltar» no lo vuelve a ofrecer dentro del mismo tramo', async () => {
  const view = page(manual());
  await tick();
  view.at(11);
  await view.press('Cerrar');
  view.at(12);
  view.at(20);
  assert.strictEqual(view.player.button('Saltar'), null);
  view.at(41);
  view.at(11);
  assert.ok(view.player.button('Saltar'), 'al volver a entrar en el tramo sí se ofrece');
});

test('con el panel abierto no se ofrece «Saltar» encima', async () => {
  const view = page(manual());
  await tick();
  view.at(1);
  await view.press('Patrocinios');
  view.at(11);
  assert.strictEqual(view.player.button('Saltar'), null);
  assert.strictEqual(view.video.currentTime, 11);
});

test('no envía un tramo mientras se ve un anuncio', async () => {
  const view = page({ fetch: (url, init) => (init.method === 'POST' ? new Response('[]') : new Response('', { status: 404 })) });
  await readyToConfirm(view);
  view.classes.add('ad-showing');
  await view.press('Confirmar envío público');
  assert.strictEqual(view.posts().length, 0);
  assert.match(view.player.textContent, /Espera a que termine el anuncio/);
});

test('mientras se envía no hay botones de envío ni se publica dos veces', async () => {
  let release;
  const slow = new Promise((resolve) => { release = resolve; });
  const view = page({ fetch: (url, init) => (init.method === 'POST' ? slow : new Response('', { status: 404 })) });
  await readyToConfirm(view);
  const confirm = view.player.button('Confirmar envío público');
  await view.press('Confirmar envío público');
  assert.match(view.player.textContent, /Enviando…/);
  for (const label of ['Enviar', 'Confirmar envío público', 'Descartar']) {
    assert.strictEqual(view.player.button(label), null, `«${label}» no debe verse durante el envío`);
  }
  confirm.click(); // Un segundo clic sobre el botón ya retirado.
  await tick();
  assert.strictEqual(view.posts().length, 1);
  release(new Response('[]'));
  await tick();
  assert.match(view.player.textContent, /Tramo enviado/);
});

test('si la API lanza un error, avisa y deja volver a enviar', async () => {
  const store = new Proxy({}, {
    has: (target, key) => {
      if (key === 'sponsorUserID') throw new Error('almacenamiento roto');
      return key in target;
    },
  });
  const view = page({ store, fetch: (url, init) => (init.method === 'POST' ? new Response('[]') : new Response('', { status: 404 })) });
  await readyToConfirm(view);
  await view.press('Confirmar envío público');
  assert.match(view.player.textContent, /No se ha podido enviar el tramo/);
  assert.doesNotMatch(view.player.textContent, /Enviando…/);
  assert.ok(view.player.button('Enviar'));
});

test('si la extensión se recargó, el salto sigue avisando con «Deshacer»', async () => {
  const view = page({ sendMessage: () => { throw new Error('Extension context invalidated.'); } });
  await tick();
  assert.strictEqual(view.at(11), 40);
  assert.match(view.player.textContent, /Patrocinio saltado/);
  assert.ok(view.player.button('Deshacer'));
});

test('votar desde el aviso de tramo saltado conserva «Deshacer»', async () => {
  const view = page({ store: { sponsorUserID: 'x'.repeat(36) } });
  await tick();
  view.at(11);
  await view.press('Voto positivo');
  assert.strictEqual(view.posts().length, 1);
  assert.match(view.player.textContent, /Voto enviado/);
  await view.press('Deshacer');
  assert.strictEqual(view.video.currentTime, 10);
  assert.strictEqual(view.at(11), 11);
});

test('si la consulta responde 500, el panel lo dice en vez de la lista vacía', async () => {
  const view = page({ fetch: () => new Response('Internal Server Error', { status: 500 }) });
  await tick();
  assert.strictEqual(view.at(11), 11, 'el vídeo sigue reproduciéndose');
  await view.press('Patrocinios');
  assert.match(view.player.textContent, /No se ha podido consultar SponsorBlock\. Recarga la página para reintentar\./);
  assert.doesNotMatch(view.player.textContent, /Nadie ha marcado tramos|Internal|500/);
});

test('un 404 al consultar es la lista vacía', async () => {
  const view = page({ fetch: () => new Response('Not Found', { status: 404 }) });
  await tick();
  view.at(1);
  await view.press('Patrocinios');
  assert.match(view.player.textContent, /Nadie ha marcado tramos de tus categorías/);
  assert.doesNotMatch(view.player.textContent, /No se ha podido consultar/);
});

test('mientras consulta, el panel dice «Consultando…»', async () => {
  let release;
  const slow = new Promise((resolve) => { release = resolve; });
  const view = page({ fetch: () => slow });
  await tick();
  view.at(1);
  await view.press('Patrocinios');
  assert.match(view.player.textContent, /Consultando…/);
  assert.doesNotMatch(view.player.textContent, /Nadie ha marcado tramos/);
  release(new Response('', { status: 404 }));
  await tick();
  assert.match(view.player.textContent, /Nadie ha marcado tramos/);
});

test('con todas las categorías apagadas, el panel lo dice', async () => {
  const view = page({ store: { categories: ALL_OFF } });
  await tick();
  view.at(1);
  await view.press('Patrocinios');
  assert.match(view.player.textContent, /Tienes todas las categorías apagadas\./);
  assert.doesNotMatch(view.player.textContent, /Nadie ha marcado tramos/);
});

test('un voto rechazado no muestra el texto del servidor ni el código', async () => {
  const view = page({
    store: { sponsorUserID: 'x'.repeat(36) },
    fetch: (url, init) => (init.method === 'POST' ? new Response('vote rejected: secret detail', { status: 403 }) : reply('video1', seg(10, 40))),
  });
  await tick();
  view.at(1);
  await view.press('Patrocinios');
  await view.press('Voto negativo');
  assert.match(view.player.textContent, /SponsorBlock ha rechazado el envío/);
  assert.doesNotMatch(view.player.textContent, /secret detail|403/);
});

test('marcar otro inicio durante un envío conserva el borrador nuevo', async () => {
  let release;
  const slow = new Promise((resolve) => { release = resolve; });
  const view = page({ fetch: (url, init) => (init.method === 'POST' ? slow : new Response('', { status: 404 })) });
  await readyToConfirm(view);
  await view.press('Confirmar envío público');
  view.video.currentTime = 70;
  await view.press('Marcar inicio');
  release(new Response('[]'));
  await tick();
  assert.match(view.player.textContent, /Tramo enviado/);
  assert.match(view.player.textContent, /Inicio 1:10 · Fin 0:50/);
});

test('sin cambios durante el envío, el borrador se vacía al terminar', async () => {
  const view = page({ fetch: (url, init) => (init.method === 'POST' ? new Response('[]') : new Response('', { status: 404 })) });
  await readyToConfirm(view);
  await view.press('Confirmar envío público');
  assert.match(view.player.textContent, /Inicio — · Fin —/);
});

test('al cambiar de categoría con el teclado, el foco sigue en el desplegable nuevo', async () => {
  const view = page();
  await readyToConfirm(view);
  const select = view.player.find((n) => n.tag === 'select');
  select.focus();
  select.value = 'intro';
  select.listeners.change();
  const now = view.focused();
  assert.notStrictEqual(now, select, 'el panel se ha repintado');
  assert.strictEqual(now.tagName, 'SELECT');
  assert.ok(now.isConnected);
  assert.strictEqual(now.value, 'intro');
});

test('tras «Enviar» el foco pasa al botón de confirmar', async () => {
  const view = page();
  await tick();
  view.at(20);
  await view.press('Patrocinios');
  await view.press('Marcar inicio');
  view.video.currentTime = 50;
  await view.press('Marcar fin');
  view.player.button('Enviar').focus();
  await view.press('Enviar');
  assert.strictEqual(view.focused(), view.player.button('Confirmar envío público'));
});

test('tras votar desde el panel el foco vuelve al mismo botón de voto', async () => {
  const view = page({ store: { sponsorUserID: 'x'.repeat(36) } });
  await tick();
  view.at(1);
  await view.press('Patrocinios');
  view.player.button('Voto negativo').focus();
  await view.press('Voto negativo');
  assert.match(view.player.textContent, /Voto enviado/);
  assert.strictEqual(view.focused(), view.player.button('Voto negativo'));
});

test('si el foco está fuera del panel, repintarlo no se lo lleva', async () => {
  const view = page();
  await tick();
  view.at(5);
  await view.press('Patrocinios');
  view.settingsButton.focus();
  await view.press('Marcar inicio');
  assert.match(view.player.textContent, /Inicio 0:05/);
  assert.strictEqual(view.focused(), view.settingsButton);
});

test('si storage falla al votar, lo dice en español sin errores sin capturar', async () => {
  const failures = [];
  const onFailure = (reason) => failures.push(reason);
  process.on('unhandledRejection', onFailure);
  try {
    const store = new Proxy({}, {
      has: (target, key) => {
        if (key === 'sponsorUserID') throw new Error('Extension context invalidated.');
        return key in target;
      },
    });
    const view = page({ store });
    await tick();
    view.at(1);
    await view.press('Patrocinios');
    await view.press('Voto negativo');
    assert.match(view.player.textContent, /No se ha podido enviar el voto\. Inténtalo de nuevo\./);
    assert.doesNotMatch(view.player.textContent, /Extension context/);
    await view.press('Patrocinios');
    view.at(11);
    await view.press('Voto positivo');
    assert.match(view.player.textContent, /No se ha podido enviar el voto\. Inténtalo de nuevo\./);
    assert.ok(view.player.button('Deshacer'), 'el aviso conserva «Deshacer»');
    assert.strictEqual(view.posts().length, 0);
    await tick();
    assert.deepStrictEqual(failures, []);
  } finally {
    process.off('unhandledRejection', onFailure);
  }
});

test('cambiar las categorías conserva el tramo marcado y el panel abierto', async () => {
  const view = page({ fetch: (url, init) => (init.method === 'POST' ? new Response('[]') : new Response('', { status: 404 })) });
  await tick();
  view.at(20);
  await view.press('Patrocinios');
  await view.press('Marcar inicio');
  view.video.currentTime = 50;
  await view.press('Marcar fin');
  view.store.categories = { sponsor: 'auto', outro: 'auto' };
  view.changed({ categories: {} }, 'local');
  await tick();
  assert.match(view.player.textContent, /Inicio 0:20 · Fin 0:50/);
  assert.ok(view.player.button('Enviar'), 'el panel sigue abierto con el borrador');
});

test('cambiar las categorías no vuelve a saltar un tramo con «Deshacer»', async () => {
  const view = page();
  await tick();
  view.at(11);
  await view.press('Deshacer');
  view.store.categories = { sponsor: 'auto', outro: 'auto' };
  view.changed({ categories: {} }, 'local');
  await tick();
  assert.strictEqual(view.calls.length, 2, 'se ha vuelto a consultar');
  assert.strictEqual(view.at(11), 11);
});

test('cambiar las categorías durante un envío muestra el resultado', async () => {
  let release;
  const slow = new Promise((resolve) => { release = resolve; });
  const view = page({ fetch: (url, init) => (init.method === 'POST' ? slow : new Response('', { status: 404 })) });
  await readyToConfirm(view);
  await view.press('Confirmar envío público');
  view.store.categories = { sponsor: 'auto', outro: 'auto' };
  view.changed({ categories: {} }, 'local');
  await tick();
  assert.match(view.player.textContent, /Enviando…/);
  release(new Response('[]'));
  await tick();
  assert.match(view.player.textContent, /Tramo enviado/);
});

test('cambiar de vídeo vacía el tramo marcado', async () => {
  const view = page({ fetch: () => new Response('', { status: 404 }) });
  await tick();
  view.at(20);
  await view.press('Patrocinios');
  await view.press('Marcar inicio');
  view.navigate('video2');
  await tick();
  assert.strictEqual(view.player.button('Marcar inicio'), null, 'el panel se ha cerrado');
  view.at(1);
  await view.press('Patrocinios');
  assert.match(view.player.textContent, /Inicio — · Fin —/);
});

test('un «yt-navigate-finish» sobre el mismo vídeo no repite la consulta ni cierra el aviso', async () => {
  const view = page();
  await tick();
  view.at(11);
  assert.ok(view.player.button('Deshacer'));
  // YouTube pasa un objeto de evento: no debe tomarse como «refresh».
  view.emit('yt-navigate-finish', { type: 'yt-navigate-finish', detail: {} });
  await tick();
  assert.strictEqual(view.calls.length, 1, 'una sola consulta');
  assert.ok(view.player.button('Deshacer'), 'el aviso sigue abierto');
});

test('un /embed/videoseries no se toma como vídeo ni se consulta', async () => {
  const view = page({ href: 'https://www.youtube.com/embed/videoseries?list=X' });
  await tick();
  assert.strictEqual(view.calls.length, 0);
});

test('un /embed/<id> con lista no se toma como vídeo: el marco pasa a otros sin cambiar de dirección', async () => {
  const view = page({ href: 'https://www.youtube.com/embed/video1abcde?list=X' });
  await tick();
  assert.strictEqual(view.calls.length, 0);
});

test('un /embed/<id> con «playlist» de otros vídeos no se toma como vídeo', async () => {
  const view = page({ href: 'https://www.youtube.com/embed/video1abcde?playlist=video1abcde,otroVideo12' });
  await tick();
  assert.strictEqual(view.calls.length, 0);
});

test('un /embed/<id> con «playlist» del mismo id (bucle) sí se consulta y salta', async () => {
  const view = page({ id: 'video1abcde', href: 'https://www.youtube.com/embed/video1abcde?playlist=video1abcde&loop=1' });
  await tick();
  assert.strictEqual(view.calls.length, 1);
  assert.strictEqual(view.at(11), 40);
});

test('la región viva está en el reproductor y vacía antes del primer aviso', async () => {
  const view = page();
  await tick();
  view.at(1);
  const live = view.player.find((n) => n.attributes.role === 'status');
  assert.ok(live, 'hay región viva en el reproductor');
  assert.strictEqual(live.attributes['aria-live'], 'polite');
  assert.strictEqual(live.textContent, '');
  view.at(11);
  assert.match(live.textContent, /Patrocinio saltado/, 'el aviso se escribe dentro de la región ya presente');
  const box = live.children[0];
  assert.strictEqual(box.attributes.role, undefined, 'la caja visible no es otra región');
  assert.strictEqual(box.attributes['aria-live'], undefined);
});

test('al ocultar el aviso la región viva sigue en el reproductor, vacía', async () => {
  const view = page();
  await tick();
  view.at(11);
  await view.press('Cerrar');
  const live = view.player.find((n) => n.attributes.role === 'status');
  assert.ok(live, 'la región sigue en el reproductor');
  assert.strictEqual(live.textContent, '');
  assert.strictEqual(view.player.button('Deshacer'), null);
});

const keyEvent = (key) => ({ key, stopPropagation() {}, preventDefault() {} });
// El panel es el único elemento del reproductor que escucha el teclado.
const panelOf = (view) => view.player.find((n) => typeof n.listeners.keydown === 'function');

test('con el foco en «Deshacer», el aviso sigue pasados 6 s; al salir el foco vuelve a contar', async () => {
  const timers = clock();
  const view = page({ timers });
  await tick();
  view.at(11);
  const undo = view.player.button('Deshacer');
  const notice = undo.parent;
  undo.focus();
  notice.listeners.focusin({});
  timers.advance(7000);
  assert.ok(view.player.button('Deshacer'), 'el aviso sigue con el foco dentro');
  notice.listeners.focusout({ relatedTarget: view.player.button('Voto positivo') });
  timers.advance(7000);
  assert.ok(view.player.button('Deshacer'), 'pasar a otro botón del aviso no es salir');
  view.settingsButton.focus();
  notice.listeners.focusout({ relatedTarget: view.settingsButton });
  timers.advance(5000);
  assert.ok(view.player.button('Deshacer'), 'al salir el foco vuelve a contar desde el principio');
  timers.advance(1500);
  assert.strictEqual(view.player.button('Deshacer'), null, 'pasados 6 s sin foco ni puntero se cierra');
});

test('con el puntero encima el aviso no se cierra; al salir, sí a los 6 s', async () => {
  const timers = clock();
  const view = page({ timers });
  await tick();
  view.at(11);
  const notice = view.player.button('Deshacer').parent;
  notice.listeners.pointerenter({});
  timers.advance(10000);
  assert.ok(view.player.button('Deshacer'));
  notice.listeners.pointerleave({});
  timers.advance(6000);
  assert.strictEqual(view.player.button('Deshacer'), null);
});

test('sin foco ni puntero el aviso de salto se cierra a los 6 s', async () => {
  const timers = clock();
  const view = page({ timers });
  await tick();
  view.at(11);
  timers.advance(5900);
  assert.ok(view.player.button('Deshacer'));
  timers.advance(200);
  assert.strictEqual(view.player.button('Deshacer'), null);
});

test('el panel tiene una región de estado que persiste y recibe «Enviando…»', async () => {
  let release;
  const slow = new Promise((resolve) => { release = resolve; });
  const view = page({ fetch: (url, init) => (init.method === 'POST' ? slow : new Response('', { status: 404 })) });
  await readyToConfirm(view);
  const panel = panelOf(view);
  const regions = () => panel.all().filter((n) => n.attributes.role === 'status');
  assert.strictEqual(regions().length, 1, 'una sola región de estado en el panel');
  const region = regions()[0];
  assert.strictEqual(region.textContent, '');
  await view.press('Confirmar envío público');
  assert.strictEqual(regions()[0], region, 'repintar no la sustituye');
  assert.strictEqual(region.textContent, 'Enviando…');
  release(new Response('[]'));
  await tick();
  assert.strictEqual(regions()[0], region);
  assert.ok(region.isConnected);
  assert.strictEqual(region.textContent, 'Tramo enviado. Gracias.');
});

test('los errores y los votos del panel se escriben en su región de estado', async () => {
  const view = page({ store: { sponsorUserID: 'x'.repeat(36) } });
  await tick();
  view.at(1);
  await view.press('Patrocinios');
  await view.press('Voto negativo');
  const region = panelOf(view).find((n) => n.attributes.role === 'status');
  assert.strictEqual(region.textContent, 'Voto enviado');
});

test('los votos se leen como texto, sin emoji, y su nombre accesible contiene lo que se ve', async () => {
  const view = page();
  await loaded(view.bar);
  const check = (place) => {
    for (const [title, text] of [['Voto positivo', 'Positivo'], ['Voto negativo', 'Negativo']]) {
      const vote = view.player.button(title);
      assert.ok(vote, `${title} en ${place}`);
      assert.strictEqual(vote.textContent, text);
      assert.strictEqual(vote.title, title);
      assert.strictEqual(vote.attributes['aria-label'], title);
      // El control por voz busca el texto visible dentro del nombre accesible.
      assert.ok(title.toLowerCase().includes(vote.textContent.toLowerCase()));
    }
  };
  view.at(11);
  check('el aviso');
  await view.press('Patrocinios');
  assert.strictEqual(view.player.button('Deshacer'), null, 'abrir el panel cierra el aviso');
  check('el panel');
});

test('el panel no puede ser más ancho que el reproductor', async () => {
  const view = page();
  await tick();
  view.at(1);
  await view.press('Patrocinios');
  const css = panelOf(view).style.cssText;
  // 290 px de contenido más 24 de relleno; el tope deja además 12 px libres a cada lado.
  assert.match(css, /max-width:calc\(100% - 48px\);/);
  assert.match(css, /(^|;)width:290px;/);
});

test('el desplegable de categoría tiene nombre accesible', async () => {
  const view = page();
  await readyToConfirm(view);
  const select = view.player.find((n) => n.tag === 'select');
  assert.strictEqual(select.attributes['aria-label'], 'Categoría del tramo');
});

test('el botón del reproductor indica si el panel está abierto y Escape lo cierra', async () => {
  const view = page();
  await tick();
  view.at(1);
  const toggle = view.player.button('Patrocinios');
  assert.strictEqual(toggle.attributes['aria-expanded'], 'false');
  await view.press('Patrocinios');
  assert.strictEqual(toggle.attributes['aria-expanded'], 'true');
  await view.press('Patrocinios');
  assert.strictEqual(toggle.attributes['aria-expanded'], 'false');
  await view.press('Patrocinios');
  const mark = view.player.button('Marcar inicio');
  const panel = panelOf(view);
  assert.ok(panel.contains(mark));
  mark.focus();
  panel.listeners.keydown(keyEvent('a'));
  assert.ok(view.player.button('Marcar inicio'), 'otra tecla no cierra el panel');
  panel.listeners.keydown(keyEvent('Escape'));
  assert.strictEqual(view.player.button('Marcar inicio'), null, 'Escape cierra el panel');
  assert.strictEqual(toggle.attributes['aria-expanded'], 'false');
  assert.strictEqual(view.focused(), toggle, 'el foco vuelve al botón');
  await view.press('Patrocinios');
  assert.ok(view.player.button('Marcar inicio'), 'se vuelve a abrir con un solo clic');
});

test('al cambiar de vídeo el botón vuelve a indicar el panel cerrado', async () => {
  const view = page({ fetch: () => new Response('', { status: 404 }) });
  await tick();
  view.at(1);
  const toggle = view.player.button('Patrocinios');
  await view.press('Patrocinios');
  assert.strictEqual(toggle.attributes['aria-expanded'], 'true');
  view.navigate('video2');
  await tick();
  assert.strictEqual(toggle.attributes['aria-expanded'], 'false');
});

test('la consulta, el envío y el voto llevan plazo', async () => {
  const view = page({ store: { sponsorUserID: 'x'.repeat(36) } });
  await tick();
  view.at(1);
  await view.press('Patrocinios');
  await view.press('Voto positivo');
  await view.press('Marcar inicio');
  view.video.currentTime = 30;
  await view.press('Marcar fin');
  await view.press('Enviar');
  await view.press('Confirmar envío público');
  assert.strictEqual(view.calls.length, 3);
  for (const { init } of view.calls) assert.ok(init.signal instanceof AbortSignal, init.method || 'GET');
});

test('un tramo que acaba después del vídeo se salta una sola vez', async () => {
  const view = page({ fetch: () => reply('video1', seg(150, 250)) });
  await tick();
  assert.strictEqual(view.at(151), 200, 'salta al final del vídeo, no más allá');
  assert.strictEqual(view.at(200), 200);
  assert.strictEqual(view.at(200), 200);
  assert.strictEqual(view.messages.length, 1, 'un solo salto anotado');
});

test('los tramos del servidor con datos inválidos se descartan', async () => {
  const bueno = seg(10, 20);
  const respuesta = new Response(JSON.stringify([{ videoID: 'abc', segments: [
    bueno,
    seg('0', 5), seg(0, NaN), seg(null, 5), seg(-3, 5), seg(20, 10), seg(5, 5),
    seg(1, 2, { UUID: 5 }), seg(1, 2, { category: '__proto__' }), seg(1, 2, { category: 'inventada' }),
    { actionType: 'skip', category: 'sponsor', UUID: 'x', segment: [1] },
  ] }]));
  const { SponsorAPI } = loadScript('content/sponsor-api.js', {
    fetch: async () => respuesta, crypto: webcrypto, AbortSignal, TextEncoder, Uint8Array,
  });
  const tramos = await SponsorAPI.fetchSegments('abc', ['sponsor']);
  assert.deepStrictEqual(tramos.map((t) => t.UUID), ['uuid-1']);
  assert.deepStrictEqual([...tramos[0].segment], [10, 20]);
});

test('al retirar el permiso deja de saltar y de consultar sin esperar a recargar', async () => {
  const { at, navigate, calls, bar, player, changed } = page();
  await loaded(bar);
  const antes = calls.length;
  changed({ consent: { newValue: false } }, 'local');
  assert.strictEqual(at(11), 11);
  navigate('video2');
  await tick();
  assert.strictEqual(calls.length, antes);
  assert.strictEqual(player.button('Patrocinios'), null);
});
