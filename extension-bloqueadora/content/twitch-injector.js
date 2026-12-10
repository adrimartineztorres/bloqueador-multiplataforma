// Twitch, mundo MAIN, document_start.
// Los anuncios van incrustados en el manifiesto HLS (SSAI) y el reproductor lo descarga
// desde un Web Worker, así que la intercepción se instala en la página y en ese worker.
(() => {
  'use strict';

  // Debe ser autocontenida: su código fuente también se copia dentro del worker.
  function installHooks(scope, report) {
    const originalFetch = scope.fetch;
    // Identificador público del reproductor web de Twitch.
    const CLIENT_ID = 'kimne78kx3ncx6brgo4mv6wki5h1ko';
    const PLAYER_TYPES = ['embed', 'popout', 'autoplay'];
    const COOLDOWN_MS = 30000;
    const REQUEST_TIMEOUT_MS = 3000;
    const SEARCH_WAIT_MS = 4000; // Tope total que el reproductor espera a la búsqueda.
    const MAX_CHANNELS = 4;
    const AD_MARKER = /stitched-ad|twitch-stitched|X-TV-TWITCH-AD/;
    const channels = new Map(); // canal -> { master, variants, backup, pending, retryAt }
    let lastReport = null; // Un solo aviso al registro por pausa publicitaria.

    function note(kind) {
      if (kind === lastReport) return;
      lastReport = kind;
      report(kind);
    }

    function parseVariants(text, baseUrl) {
      const lines = text.split('\n').map((line) => line.trim());
      const variants = [];
      for (let i = 0; i < lines.length - 1; i += 1) {
        if (!lines[i].startsWith('#EXT-X-STREAM-INF')) continue;
        variants.push({
          url: new URL(lines[i + 1], baseUrl).href,
          resolution: /RESOLUTION=([\dx]+)/.exec(lines[i])?.[1] || '',
          frameRate: /FRAME-RATE=([\d.]+)/.exec(lines[i])?.[1] || '',
        });
      }
      return variants;
    }

    function remember(name, master, text) {
      const state = { name, master, variants: parseVariants(text, master), backup: null, pending: null, retryAt: 0 };
      channels.delete(name);
      channels.set(name, state);
      if (channels.size > MAX_CHANNELS) channels.delete(channels.keys().next().value);
    }

    function findStream(url) {
      for (const state of channels.values()) {
        const variant = state.variants.find((item) => item.url === url);
        if (variant) return { state, variant };
      }
      return null;
    }

    // Con plazo: si una petición se cuelga, el reproductor no se queda esperando.
    async function fetchText(url, init) {
      const signal = scope.AbortSignal?.timeout?.(REQUEST_TIMEOUT_MS);
      const options = signal ? { ...init, signal } : init;
      const response = await originalFetch.call(scope, url, options);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.text();
    }

    // Pide otra sesión del mismo directo con un tipo de reproductor distinto.
    async function openBackup(state, variant, playerType) {
      const reply = await fetchText('https://gql.twitch.tv/gql', {
        method: 'POST',
        headers: { 'Client-ID': CLIENT_ID },
        body: JSON.stringify({
          query: 'query($login:String!,$playerType:String!){streamPlaybackAccessToken(channelName:$login,'
            + 'params:{platform:"web",playerBackend:"mediaplayer",playerType:$playerType}){value signature}}',
          variables: { login: state.name, playerType },
        }),
      });
      const token = JSON.parse(reply).data.streamPlaybackAccessToken;
      const master = new URL(state.master);
      master.searchParams.set('sig', token.signature);
      master.searchParams.set('token', token.value);
      const variants = parseVariants(await fetchText(master.href), master.href);
      const match = variants.find((v) => v.resolution === variant.resolution && v.frameRate === variant.frameRate)
        || variants.find((v) => v.resolution === variant.resolution)
        || variants[0];
      const text = await fetchText(match.url);
      if (AD_MARKER.test(text)) return null;
      return { url: match.url, source: variant.url, text };
    }

    // Como mucho un intento por tipo de reproductor; si todos fallan, se espera.
    async function searchBackup(state, variant) {
      for (const playerType of PLAYER_TYPES) {
        try {
          const backup = await openBackup(state, variant, playerType);
          if (backup) {
            state.backup = backup;
            return backup.text;
          }
        } catch {
          // Se prueba el siguiente tipo.
        }
      }
      state.retryAt = Date.now() + COOLDOWN_MS;
      return null;
    }

    async function cleanStream({ state, variant }) {
      if (state.backup && state.backup.source === variant.url) {
        try {
          const text = await fetchText(state.backup.url);
          if (!AD_MARKER.test(text)) return text;
        } catch {
          // La sesión alternativa caducó.
        }
        state.backup = null;
      }
      if (Date.now() < state.retryAt) return null;
      state.pending ||= searchBackup(state, variant).finally(() => { state.pending = null; });
      // Si la búsqueda tarda, sigue en segundo plano: su respaldo servirá a la petición siguiente.
      let timer;
      const deadline = new Promise((resolve) => { timer = scope.setTimeout(() => resolve(null), SEARCH_WAIT_MS); });
      return Promise.race([state.pending, deadline]).finally(() => scope.clearTimeout(timer));
    }

    // Respaldo: quita los segmentos de anuncio. Si no queda vídeo, devuelve el original
    // para que el reproductor no se quede sin búfer (pantalla congelada).
    function stripAds(text) {
      const lines = text.split('\n');
      const ranges = [];
      for (const line of lines) {
        if (!line.startsWith('#EXT-X-DATERANGE') || !AD_MARKER.test(line)) continue;
        const start = Date.parse(/START-DATE="([^"]+)"/.exec(line)?.[1]);
        const duration = Number(/[:,]DURATION=([\d.]+)/.exec(line)?.[1]);
        if (start && duration) ranges.push([start, start + duration * 1000]);
      }

      const output = [];
      let segment = []; // Etiquetas pendientes del segmento actual.
      let isAd = false;
      let time = NaN;
      let kept = 0;
      let removedAtStart = 0;
      let gap = false;

      for (const line of lines) {
        if (line.startsWith('#EXT-X-TWITCH-PREFETCH')) continue;
        if (line.startsWith('#EXT-X-PROGRAM-DATE-TIME:')) {
          time = Date.parse(line.slice(line.indexOf(':') + 1));
          segment.push(line);
        } else if (line.startsWith('#EXTINF')) {
          const title = line.slice(line.indexOf(',') + 1).trim();
          isAd = (title !== '' && title !== 'live') || ranges.some(([from, to]) => time >= from && time < to);
          segment.push(line);
        } else if (line && !line.startsWith('#')) {
          if (isAd) {
            if (kept) gap = true;
            else removedAtStart += 1;
          } else {
            if (gap) output.push('#EXT-X-DISCONTINUITY');
            output.push(...segment, line);
            kept += 1;
            gap = false;
          }
          segment = [];
          isAd = false;
        } else {
          output.push(line);
        }
      }

      if (!kept) return text;
      return output.join('\n').replace(
        /#EXT-X-MEDIA-SEQUENCE:(\d+)/,
        (_, number) => `#EXT-X-MEDIA-SEQUENCE:${Number(number) + removedAtStart}`,
      );
    }

    function rebuild(response, text) {
      const headers = new Headers(response.headers);
      headers.delete('content-length');
      headers.delete('content-encoding');
      const result = new Response(text, { status: response.status, statusText: response.statusText, headers });
      Object.defineProperty(result, 'url', { value: response.url });
      return result;
    }

    scope.fetch = async function (input, init) {
      const response = await originalFetch.call(this, input, init);
      try {
        const url = String((input && input.url) || input);
        if (!response.ok || !url.includes('.m3u8')) return response;

        const master = /^https:\/\/usher\.ttvnw\.net\/api\/(?:v2\/)?channel\/hls\/([^/?]+)\.m3u8/.exec(url);
        if (master) {
          remember(master[1].toLowerCase(), url, await response.clone().text());
          return response;
        }

        const text = await response.clone().text();
        const stream = findStream(url);
        if (!AD_MARKER.test(text)) {
          // Terminó la pausa publicitaria: se vuelve al flujo original.
          if (stream) {
            lastReport = null;
            stream.state.backup = null;
            stream.state.retryAt = 0;
          }
          return response;
        }
        const backup = stream && await cleanStream(stream);
        const replacement = backup || stripAds(text);
        if (backup) note('tw-replaced');
        else note(replacement === text ? 'tw-shown' : 'tw-stripped');
        return replacement === text ? response : rebuild(response, replacement);
      } catch {
        return response;
      }
    };
  }

  // Aviso para el registro (lo recoge content/log-bridge.js).
  function report(kind) {
    try {
      window.postMessage({ bloqueador: kind }, window.location?.origin || '*');
    } catch {
      // El registro es opcional.
    }
  }

  installHooks(window, report);

  const OriginalWorker = window.Worker;
  if (!OriginalWorker) return;

  // El worker no puede hablar con el puente: le avisa a la página por un canal propio.
  const channelName = `bloqueador-${Math.random().toString(36).slice(2)}`;
  if (window.BroadcastChannel) {
    new BroadcastChannel(channelName).onmessage = (event) => report(event.data);
  }
  const workerReport = `(kind) => { try { const c = new BroadcastChannel(${JSON.stringify(channelName)}); c.postMessage(kind); c.close(); } catch {} }`;

  // El código original del worker (de Twitch) se copia detrás de la intercepción.
  // Se lee de forma síncrona porque la página puede revocar su URL blob enseguida.
  function patchedUrl(url) {
    const request = new XMLHttpRequest();
    request.open('GET', url, false);
    request.send();
    if (!request.responseText) throw new Error('worker vacío');
    const blob = new Blob(
      [`(${installHooks.toString()})(self, ${workerReport});\n`, request.responseText],
      { type: 'text/javascript' },
    );
    const patched = URL.createObjectURL(blob);
    setTimeout(() => URL.revokeObjectURL(patched), 10000);
    return patched;
  }

  window.Worker = class extends OriginalWorker {
    constructor(url, options) {
      let target = url;
      try {
        if (String(url).startsWith('blob:') && options?.type !== 'module') target = patchedUrl(String(url));
      } catch {
        target = url;
      }
      super(target, options);
    }
  };
})();
