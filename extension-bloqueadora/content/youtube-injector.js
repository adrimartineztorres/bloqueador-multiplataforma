// YouTube, mundo MAIN, document_start.
// Nivel 1: quita los anuncios de las respuestas antes de que las lea el reproductor.
// Nivel 2: si aun así empieza un anuncio, lo silencia, lo salta y restaura el estado.
// Además quita el aviso «los bloqueadores de anuncios no están permitidos», de las respuestas y de la pantalla.
(() => {
  'use strict';

  const AD_KEYS = ['adPlacements', 'playerAds', 'adSlots', 'adBreakHeartbeatParams'];
  const API = /\/youtubei\/v1\/(player|get_watch|next|reel\/reel_item_watch)\b/;
  const MENTIONS_ADS = /"(adPlacements|playerAds|adSlots|adBreakHeartbeatParams|enforcementMessageViewModel)"/;
  // Mensaje con el que YouTube avisa de que detecta un bloqueador. El «bka» no se quita: si falta, el
  // reproductor de YouTube cae en una pantalla de error genérica (código 282054944) que no podemos cerrar.
  const ENFORCEMENT_KEYS = ['enforcementMessageViewModel'];

  // Aviso para el registro (lo recoge content/log-bridge.js).
  function report(kind) {
    try {
      window.postMessage({ bloqueador: kind }, window.location?.origin || '*');
    } catch {
      // El registro es opcional.
    }
  }

  // Devuelve true si había algo que quitar.
  function strip(data) {
    let removed = false;
    if (Array.isArray(data)) {
      for (const item of data) removed = strip(item) || removed;
    } else if (data && typeof data === 'object') {
      for (const key of AD_KEYS) {
        if (key in data) removed = delete data[key];
      }
      const messages = data.auxiliaryUi && data.auxiliaryUi.messageRenderers;
      if (messages && typeof messages === 'object') {
        for (const key of ENFORCEMENT_KEYS) {
          if (key in messages) removed = delete messages[key] || removed;
        }
      }
      if (data.playerResponse) removed = strip(data.playerResponse) || removed;
    }
    return removed;
  }

  function prune(data) {
    if (strip(data)) report('yt-removed');
    return data;
  }

  // Devuelve el mismo texto si no hay nada que limpiar o no se puede interpretar.
  function pruneText(text) {
    try {
      if (typeof text !== 'string' || !MENTIONS_ADS.test(text)) return text;
      return JSON.stringify(prune(JSON.parse(text)));
    } catch {
      return text;
    }
  }

  const urlOf = (input) => String((input && input.url) || input);

  const originalFetch = window.fetch;
  window.fetch = async function (input, init) {
    const response = await originalFetch.call(this, input, init);
    try {
      if (!API.test(urlOf(input))) return response;
      const text = await response.clone().text();
      const cleaned = pruneText(text);
      if (cleaned === text) return response;
      const headers = new Headers(response.headers);
      headers.delete('content-length');
      headers.delete('content-encoding');
      const result = new Response(cleaned, { status: response.status, statusText: response.statusText, headers });
      Object.defineProperty(result, 'url', { value: response.url });
      return result;
    } catch {
      return response;
    }
  };

  const xhr = window.XMLHttpRequest.prototype;
  const originalOpen = xhr.open;
  const readers = {
    responseText: Object.getOwnPropertyDescriptor(xhr, 'responseText').get,
    response: Object.getOwnPropertyDescriptor(xhr, 'response').get,
  };

  function filterXhr(request) {
    for (const [name, read] of Object.entries(readers)) {
      let source;
      let cleaned;
      Object.defineProperty(request, name, {
        configurable: true,
        get() {
          const value = read.call(this);
          if (value === source) return cleaned;
          source = value;
          cleaned = value;
          try {
            if (typeof value === 'string') cleaned = pruneText(value);
            else if (this.responseType === 'json') cleaned = prune(value);
          } catch {
            cleaned = value;
          }
          return cleaned;
        },
      });
    }
  }

  xhr.open = function (method, url, ...rest) {
    try {
      delete this.responseText;
      delete this.response;
      if (API.test(String(url))) filterXhr(this);
    } catch {
      // Si no se puede filtrar, la petición sigue su curso normal.
    }
    return originalOpen.call(this, method, url, ...rest);
  };

  // La primera carga de la página trae los datos incrustados en el HTML, sin petición.
  let initial = prune(window.ytInitialPlayerResponse);
  try {
    Object.defineProperty(window, 'ytInitialPlayerResponse', {
      configurable: true,
      get: () => initial,
      set: (value) => {
        try {
          initial = prune(value);
        } catch {
          initial = value;
        }
      },
    });
  } catch {
    // Otra extensión ya definió la propiedad: queda el nivel 2.
  }

  // Valores fijos que dejan sin efecto la detección de bloqueadores del propio reproductor de YouTube.
  // Los mismos ajustes los publica la comunidad de uBlock Origin como filtros; aquí están escritos de nuevo, sin copiar su código.
  // Algunos viven dentro de objetos que YouTube crea más tarde: se espera a que aparezcan y se fijan entonces.
  function pin(object, keys, value) {
    const [key, ...rest] = keys;
    try {
      if (!rest.length) {
        Object.defineProperty(object, key, { configurable: true, enumerable: true, get: () => value, set() {} });
        return;
      }
      let child = object[key];
      const follow = (next) => {
        if (next && typeof next === 'object') pin(next, rest, value);
      };
      follow(child);
      Object.defineProperty(object, key, {
        configurable: true,
        enumerable: true,
        get: () => child,
        set: (next) => {
          child = next;
          follow(next);
        },
      });
    } catch {
      // Si otra extensión ya bloqueó la propiedad, el resto sigue.
    }
  }

  pin(window, ['yt', 'config_', 'openPopupConfig', 'supportedPopups', 'adBlockMessageViewModel'], false);
  pin(window, ['ytplayer', 'config', 'args', 'raw_player_response', 'adPlacements'], []);
  // Sin enumerable: no aparecen al recorrer objetos ni al pasarlos a JSON.
  for (const [name, value] of [['adBlocksFound', 0], ['hasAllowedInstreamAd', true]]) {
    try {
      Object.defineProperty(Object.prototype, name, {
        configurable: true,
        enumerable: false,
        get: () => value,
        // «hasAllowedInstreamAd» es además un método de YouTube: las funciones se guardan.
        set(next) {
          if (typeof next === 'function') Object.defineProperty(this, name, { configurable: true, enumerable: true, writable: true, value: next });
        },
      });
    } catch {
      // Si no se puede definir, queda el resto de defensas.
    }
  }

  // Anuncios de la interfaz: los oculta el motor CSS, sin coste de JavaScript.
  const style = document.createElement('style');
  style.textContent = [
    'ytd-ad-slot-renderer',
    'ytd-rich-item-renderer:has(ytd-ad-slot-renderer)',
    'ytd-in-feed-ad-layout-renderer',
    'ytd-banner-promo-renderer',
    'ytd-enforcement-message-view-model',
    'ytd-promoted-sparkles-web-renderer',
    '#masthead-ad',
    '#player-ads',
    '.ytp-ad-overlay-container',
  ].join(',') + '{display:none !important}';
  (document.head || document.documentElement)?.appendChild(style);

  const SKIP_BUTTONS = '.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern';
  let player = null;
  let observer = null;
  let saved = null; // Volumen y velocidad previos mientras dura el anuncio.
  let adTimer = null;
  let searchTimer = null;

  const adShowing = () =>
    player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting');

  function skip() {
    const video = player.querySelector('video');
    if (video) {
      if (!saved) {
        saved = { video, muted: video.muted, rate: video.playbackRate };
        report('yt-skipped');
      }
      video.muted = true;
      video.playbackRate = 16;
      if (Number.isFinite(video.duration) && video.currentTime < video.duration - 0.5) {
        video.currentTime = video.duration - 0.1;
      }
    }
    player.querySelector(SKIP_BUTTONS)?.click();
  }

  function restore() {
    clearInterval(adTimer);
    adTimer = null;
    if (!saved) return;
    saved.video.muted = saved.muted;
    saved.video.playbackRate = saved.rate;
    saved = null;
  }

  function check() {
    try {
      if (!player.isConnected || !adShowing()) {
        restore();
        return;
      }
      skip();
      // El botón de saltar aparece tarde: solo se sondea mientras dura el anuncio.
      if (!adTimer) adTimer = setInterval(check, 300);
    } catch {
      restore();
    }
  }

  function detach() {
    clearTimeout(searchTimer);
    observer?.disconnect();
    observer = null;
    if (player) restore();
    player = null;
  }

  // El reproductor puede tardar en existir; la búsqueda tiene un número fijo de intentos.
  function attach(attempts = 20) {
    // Mismo reproductor ya observado: no se reinicia, para no restaurar ni contar otra vez el anuncio en curso.
    if (observer && document.getElementById('movie_player') === player) {
      check();
      return;
    }
    detach();
    const found = document.getElementById('movie_player');
    if (!found) {
      if (attempts > 0) searchTimer = setTimeout(() => attach(attempts - 1), 500);
      return;
    }
    player = found;
    observer = new MutationObserver(check);
    // Solo el atributo class del propio reproductor: ahí marca YouTube los anuncios.
    observer.observe(player, { attributes: true, attributeFilter: ['class'] });
    check();
  }

  // Si el aviso llega a pintarse, se quita, se libera la página y se reanuda el vídeo que pausó.
  let popupWatcher = null;
  function dismissEnforcement() {
    try {
      const message = document.querySelector('ytd-enforcement-message-view-model');
      if (!message) return;
      (message.closest('tp-yt-paper-dialog') || message).remove();
      for (const backdrop of document.querySelectorAll('tp-yt-iron-overlay-backdrop.opened')) backdrop.classList.remove('opened');
      if (document.body) document.body.style.overflow = '';
      const video = document.querySelector('video');
      if (video && video.paused && !video.ended) video.play().catch(() => {});
    } catch {
      // Si YouTube cambia su página, el resto de la extensión sigue.
    }
  }

  function watchPopups() {
    if (popupWatcher) return;
    const container = document.querySelector?.('ytd-popup-container');
    if (!container) return;
    popupWatcher = new MutationObserver(dismissEnforcement);
    popupWatcher.observe(container, { childList: true, subtree: true });
    dismissEnforcement();
  }

  document.addEventListener('yt-navigate-finish', () => { attach(); watchPopups(); });
  document.addEventListener('DOMContentLoaded', () => { attach(); watchPopups(); });
  addEventListener('pagehide', detach);
  addEventListener('pageshow', () => attach());
  attach();
})();
