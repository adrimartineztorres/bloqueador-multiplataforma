// Acceso a SponsorBlock (sponsor.ajay.app; datos CC BY-NC-SA 4.0). Cliente propio.
(() => {
  'use strict';

  const SERVER = 'https://sponsor.ajay.app';
  const USER_AGENT = 'BloqueadorMultiPlataforma/1.10.2';
  const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

  // `color` es el habitual de cada categoría en SponsorBlock.
  const CATEGORIES = {
    sponsor: { label: 'Patrocinio', skipped: 'Patrocinio saltado', color: '#00d400' },
    selfpromo: { label: 'Autopromoción', skipped: 'Autopromoción saltada', color: '#ffff00' },
    interaction: { label: 'Pide suscripción o «me gusta»', skipped: 'Petición de interacción saltada', color: '#cc00ff' },
    intro: { label: 'Introducción', skipped: 'Introducción saltada', color: '#00ffff' },
    outro: { label: 'Cierre', skipped: 'Cierre saltado', color: '#0202ed' },
    preview: { label: 'Avance o resumen', skipped: 'Avance saltado', color: '#008fd6' },
    filler: { label: 'Relleno', skipped: 'Relleno saltado', color: '#7300ff' },
    music_offtopic: { label: 'Parte sin música', skipped: 'Parte sin música saltada', color: '#ff9900' },
  };
  // Todas las categorías saltan solas, sin preguntar; cada una se puede cambiar en los ajustes.
  const DEFAULT_MODES = Object.fromEntries(Object.keys(CATEGORIES).map((name) => [name, 'auto']));

  const PRIVATE = { credentials: 'omit', referrerPolicy: 'no-referrer' };
  // Plazo de cada petición: sin él, el panel podría quedarse en «Enviando…».
  const TIMEOUT_MS = 10000;

  async function hashPrefix(text) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(digest).slice(0, 2)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  // Lo que llega del servidor no es de fiar: tiempos numéricos, finitos y ordenados, y categoría conocida.
  function validSegment(item) {
    const range = item?.segment;
    return Array.isArray(range) && range.length === 2 && range.every(Number.isFinite)
      && range[0] >= 0 && range[1] > range[0]
      && typeof item.UUID === 'string' && Object.hasOwn(CATEGORIES, item.category);
  }

  // Se envían 4 caracteres del hash; la respuesta trae varios vídeos y se filtra aquí.
  async function fetchSegments(videoId, categories) {
    const query = new URLSearchParams({ categories: JSON.stringify(categories), actionTypes: '["skip"]' });
    const response = await fetch(`${SERVER}/api/skipSegments/${await hashPrefix(videoId)}?${query}`, {
      ...PRIVATE, signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 404) return []; // Nadie ha marcado tramos.
    if (!response.ok) throw new Error('SponsorBlock no ha respondido bien');
    const match = (await response.json()).find((video) => video.videoID === videoId);
    return (match?.segments || []).filter((item) => item.actionType === 'skip' && validSegment(item));
  }

  // Identificador anónimo para aportar. No se crea hasta el primer envío o voto.
  async function userId() {
    const { sponsorUserID } = await chrome.storage.local.get('sponsorUserID');
    if (sponsorUserID) return sponsorUserID;
    const bytes = crypto.getRandomValues(new Uint8Array(36));
    const created = [...bytes].map((byte) => ALPHABET[byte % ALPHABET.length]).join('');
    await chrome.storage.local.set({ sponsorUserID: created });
    return created;
  }

  // Motivo legible para quien usa la extensión, sin el código ni el texto del servidor.
  const REASONS = {
    400: 'Los datos del tramo no son válidos',
    403: 'SponsorBlock ha rechazado el envío',
    409: 'Ese tramo ya se había enviado',
    429: 'Demasiados intentos; espera un poco',
  };

  function reason(status) {
    if (status >= 500) return 'SponsorBlock no está disponible ahora';
    return REASONS[status] || 'SponsorBlock no ha aceptado la petición';
  }

  // Devuelven null si va bien, o el motivo del fallo.
  async function post(path, init) {
    try {
      const response = await fetch(SERVER + path, {
        method: 'POST', ...PRIVATE, ...init, signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.ok) return null;
      return reason(response.status);
    } catch {
      return 'No se pudo conectar con SponsorBlock';
    }
  }

  async function submit(videoId, videoDuration, { start, end, category }) {
    return post('/api/skipSegments', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        videoID: videoId,
        userID: await userId(),
        userAgent: USER_AGENT,
        videoDuration,
        segments: [{ segment: [start, end], category, actionType: 'skip' }],
      }),
    });
  }

  async function vote(uuid, videoId, up) {
    const query = new URLSearchParams({ UUID: uuid, videoID: videoId, userID: await userId(), type: up ? '1' : '0' });
    return post(`/api/voteOnSponsorTime?${query}`);
  }

  globalThis.SponsorAPI = { CATEGORIES, DEFAULT_MODES, fetchSegments, submit, vote };
})();
