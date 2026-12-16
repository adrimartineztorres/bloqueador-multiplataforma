// Controlador de patrocinios. Solo se registra si el usuario activa el interruptor.
// Publicar (enviar un tramo o votar) ocurre únicamente al pulsar un botón.
(() => {
  'use strict';

  const API = globalThis.SponsorAPI;
  const { element, button } = globalThis.SponsorUI;
  const GUIDELINES = 'https://wiki.sponsor.ajay.app/w/Guidelines';

  let videoId = null;
  let segments = []; // Solo los del vídeo actual.
  let draft = { start: null, end: null, category: 'sponsor', confirming: false };
  let status = '';
  let panelOpen = false;
  let offered = null; // Tramo manual que se está ofreciendo.
  let noticeTimer = null;
  let noticeSeconds = 0; // Duración del aviso visible; 0 si no se cierra solo.
  let drawnDuration = null;
  let sending = null; // Envío en curso: impide publicar dos veces.
  let loadState = 'loading'; // Consulta de tramos: 'loading', 'ready', 'error' u 'off' (sin categorías).
  let loading = null; // Consulta en curso: solo se aplica la última.
  let revoked = false; // Se retiró el permiso de datos con la pestaña ya abierta.

  const ui = globalThis.SponsorUI.create({
    onToggle: () => togglePanel(),
    onClose: () => closePanel(),
    // Con el puntero o el foco en el aviso no se cierra; al salir vuelve a contar desde el principio.
    onHold: (held) => (held ? clearTimeout(noticeTimer) : startNoticeTimer()),
  });

  const playerElement = () => document.getElementById('movie_player');
  const videoElement = () => playerElement()?.querySelector('video') || null;
  const adShowing = () => Boolean(playerElement()?.classList.contains('ad-showing'));

  function currentId() {
    const url = new URL(location.href);
    if (url.pathname === '/watch') return url.searchParams.get('v');
    const id = /^\/embed\/([\w-]{11})$/.exec(url.pathname)?.[1] || null;
    // Listas y directos incrustados miden 11 caracteres, pero no son ids de vídeo.
    if (id === 'videoseries' || id === 'live_stream') return null;
    // Con lista, el marco pasa a otros vídeos sin cambiar de dirección: no se sabe cuál suena.
    // `playlist` con solo el mismo id es un bucle de un vídeo y sí vale.
    const playlist = url.searchParams.get('playlist');
    if (url.searchParams.has('list') || (playlist && playlist.split(',').some((other) => other && other !== id))) return null;
    return id;
  }

  function time(seconds) {
    const total = Math.floor(seconds);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  }

  // Fin útil del tramo: un tramo que acaba después del vídeo termina con él.
  function endOf(segment, video) {
    return Number.isFinite(video.duration) ? Math.min(segment.end, video.duration) : segment.end;
  }

  function hideNotice() {
    clearTimeout(noticeTimer);
    noticeSeconds = 0;
    offered = null;
    ui.hideNotice();
  }

  function startNoticeTimer() {
    clearTimeout(noticeTimer);
    if (noticeSeconds && !ui.noticeHeld()) noticeTimer = setTimeout(hideNotice, noticeSeconds * 1000);
  }

  // Cerrar a mano un tramo ofrecido: no se vuelve a ofrecer hasta salir de él.
  function dismiss() {
    if (offered) offered.kept = true;
    hideNotice();
  }

  function notify(text, actions = [], seconds = 6) {
    const player = playerElement();
    if (!player) return;
    ui.showNotice(player, text, [...actions, ['✕', dismiss, 'Cerrar']]);
    noticeSeconds = seconds;
    startNoticeTimer();
  }

  // `keep`: acciones del aviso que deben seguir tras votar, como «Deshacer».
  async function vote(segment, up, keep = []) {
    let error;
    try {
      error = await API.vote(segment.uuid, videoId, up);
    } catch {
      // Por ejemplo, la extensión se recargó y esta pestaña ya no tiene acceso a chrome.storage.
      error = 'No se ha podido enviar el voto. Inténtalo de nuevo.';
    }
    status = error || 'Voto enviado';
    if (panelOpen) renderPanel();
    else notify(status, keep);
  }

  const voteActions = (segment, keep) => [
    ['Positivo', () => vote(segment, true, keep), 'Voto positivo'],
    ['Negativo', () => vote(segment, false, keep), 'Voto negativo'],
  ];

  function jump(segment, video) {
    // Saltar más allá del final dejaría el tiempo dentro del tramo y se saltaría sin fin.
    video.currentTime = endOf(segment, video);
    const { label, skipped } = API.CATEGORIES[segment.category];
    try {
      chrome.runtime.sendMessage({ type: 'log', kind: 'sponsor', detail: `${label} ${time(segment.start)}–${time(segment.end)}` })
        ?.catch(() => {});
    } catch {
      // La extensión se recargó: esta pestaña ya no puede anotar, pero el aviso sí sale.
    }
    offered = null;
    // `kept`: el usuario ha pedido verlo; dura hasta que la reproducción salga del tramo.
    const undo = ['Deshacer', () => { segment.kept = true; video.currentTime = segment.start; hideNotice(); }];
    notify(skipped, [undo, ...voteActions(segment, [undo])]);
  }

  function draw() {
    const video = videoElement();
    if (!video || adShowing()) return;
    drawnDuration = video.duration;
    ui.drawMarks(segments, video.duration, API.CATEGORIES);
  }

  function onTime(event) {
    const player = playerElement();
    const video = event.target;
    if (!player || video !== player.querySelector('video') || !videoId || currentId() !== videoId) return;
    ui.mount(player);
    // Durante un anuncio de YouTube el tiempo es el del anuncio, no el del vídeo.
    if (adShowing()) return;
    if (video.duration !== drawnDuration) draw();

    const now = video.currentTime;
    for (const item of segments) {
      if (item.kept && (now < item.start - 1 || now >= endOf(item, video) - 0.5)) item.kept = false;
    }
    const inside = segments.find((item) => !item.kept && now >= item.start && now < endOf(item, video) - 0.5);
    if (inside?.mode === 'auto') {
      jump(inside, video);
    } else if (inside && offered !== inside && !panelOpen) {
      notify(API.CATEGORIES[inside.category].label, [['Saltar', () => jump(inside, video)]], 0);
      offered = inside;
    } else if (!inside && offered) {
      hideNotice();
    }
  }

  function mark(edge) {
    const video = videoElement();
    if (!video || adShowing()) {
      status = 'Espera a que termine el anuncio';
    } else {
      draft[edge] = Math.round(video.currentTime * 1000) / 1000;
      draft.confirming = false;
      status = draft.start !== null && draft.end !== null && draft.end <= draft.start + 0.5
        ? 'El fin debe ser posterior al inicio'
        : '';
    }
    renderPanel();
  }

  function discard() {
    draft = { start: null, end: null, category: draft.category, confirming: false };
    status = '';
    renderPanel();
  }

  async function submit() {
    if (sending) return;
    const video = videoElement();
    // Durante un anuncio la duración es la del anuncio, no la del vídeo.
    if (!video || adShowing()) {
      status = 'Espera a que termine el anuncio';
      renderPanel();
      return;
    }
    const id = videoId;
    const sent = { ...draft };
    const ticket = {};
    sending = ticket;
    draft.confirming = false;
    status = 'Enviando…';
    renderPanel();
    let error;
    try {
      error = await API.submit(id, video.duration, sent);
    } catch {
      error = 'No se ha podido enviar el tramo. Inténtalo de nuevo.';
    }
    // Solo un cambio de vídeo anula el envío; cambiar las categorías no, y el resultado se muestra.
    if (sending !== ticket) return;
    sending = null;
    status = error || 'Tramo enviado. Gracias.';
    // Si se marcó otro tramo mientras se enviaba, se conserva.
    if (!error && draft.start === sent.start && draft.end === sent.end) {
      draft = { start: null, end: null, category: sent.category, confirming: false };
    }
    renderPanel();
  }

  function categoryPicker() {
    const select = element('select', 'margin:4px 6px 0 0;');
    select.setAttribute('aria-label', 'Categoría del tramo');
    for (const [name, { label }] of Object.entries(API.CATEGORIES)) {
      const option = element('option', '', label);
      option.value = name;
      select.append(option);
    }
    select.value = draft.category;
    select.addEventListener('change', () => {
      draft.category = select.value;
      draft.confirming = false;
      renderPanel();
    });
    return select;
  }

  const EMPTY_TEXTS = {
    loading: 'Consultando…',
    error: 'No se ha podido consultar SponsorBlock. Recarga la página para reintentar.',
    off: 'Tienes todas las categorías apagadas.',
    ready: 'Nadie ha marcado tramos de tus categorías.',
  };
  const emptyText = () => EMPTY_TEXTS[loadState];

  function renderPanel() {
    const player = playerElement();
    if (!panelOpen || !player) return;
    const nodes = [element('div', 'font-weight:700;', 'Patrocinios en este vídeo')];

    if (!segments.length) nodes.push(element('div', 'opacity:.7;', emptyText()));
    for (const segment of segments) {
      const row = element('div', 'margin-top:6px;');
      const name = element('span', 'margin-right:6px;', `${API.CATEGORIES[segment.category].label} ${time(segment.start)}–${time(segment.end)}`);
      name.style.borderLeft = `4px solid ${API.CATEGORIES[segment.category].color}`;
      name.style.paddingLeft = '6px';
      row.append(name, ...voteActions(segment).map(([label, action, title]) => button(label, action, title)));
      nodes.push(row);
    }

    nodes.push(element('div', 'margin-top:10px;font-weight:700;', 'Marcar un tramo nuevo'));
    const show = (value) => (value === null ? '—' : time(value));
    nodes.push(element('div', '', `Inicio ${show(draft.start)} · Fin ${show(draft.end)}`));
    nodes.push(button('Marcar inicio', () => mark('start')), button('Marcar fin', () => mark('end')));

    if (draft.start !== null && draft.end !== null && draft.end > draft.start + 0.5) {
      const actions = element('div');
      actions.append(categoryPicker());
      // Mientras se envía no hay botones de envío: así no se publica dos veces.
      if (!sending) {
        if (draft.confirming) {
          actions.append(
            element('div', 'margin-top:6px;color:#ffd24d;', 'Se publicará en la base pública de SponsorBlock con tu identificador anónimo.'),
            button('Confirmar envío público', submit),
          );
        } else {
          actions.append(button('Enviar', () => { draft.confirming = true; renderPanel(); }));
        }
        actions.append(button('Descartar', discard));
      }
      const help = element('a', 'display:block;margin-top:6px;color:#8ab4f8;', 'Normas para marcar tramos');
      help.href = GUIDELINES;
      help.target = '_blank';
      help.rel = 'noreferrer';
      actions.append(help);
      nodes.push(actions);
    }

    // El estado va a una región del panel que no se repinta: así el lector lo anuncia.
    ui.showPanel(player, nodes, status);
  }

  function closePanel() {
    panelOpen = false;
    ui.hidePanel();
  }

  function togglePanel() {
    if (panelOpen) {
      closePanel();
      return;
    }
    panelOpen = true;
    hideNotice();
    renderPanel();
  }

  // `refresh`: mismo vídeo con otras categorías. Se conservan el borrador, el estado,
  // el panel, el envío en curso y los tramos que el usuario pidió ver («Deshacer»).
  async function load(refresh = false) {
    if (revoked) return;
    const id = currentId();
    if (!refresh && id === videoId) return;
    const request = {};
    loading = request;
    if (refresh && id === videoId) {
      // El aviso apunta a los tramos de antes; los nuevos se ofrecen de nuevo si toca.
      hideNotice();
    } else {
      videoId = id;
      segments = [];
      draft = { start: null, end: null, category: draft.category, confirming: false };
      status = '';
      panelOpen = false;
      drawnDuration = null;
      sending = null;
      loadState = 'loading';
      hideNotice();
      ui.unmount();
    }
    if (!id) return;
    try {
      const stored = await chrome.storage.local.get('categories');
      const modes = { ...API.DEFAULT_MODES, ...stored.categories };
      const wanted = Object.keys(API.CATEGORIES).filter((name) => modes[name] === 'auto' || modes[name] === 'manual');
      if (!wanted.length) {
        if (loading !== request) return;
        segments = [];
        loadState = 'off';
        draw();
        renderPanel();
        return;
      }
      const found = await API.fetchSegments(id, wanted);
      if (loading !== request) return; // La respuesta llegó tarde.
      const kept = new Set(segments.filter((item) => item.kept).map((item) => item.uuid));
      segments = found
        .filter((item) => wanted.includes(item.category))
        .map((item) => ({
          uuid: item.UUID, category: item.category, mode: modes[item.category],
          start: item.segment[0], end: item.segment[1], kept: kept.has(item.UUID),
        }));
      loadState = 'ready';
      const player = playerElement();
      if (player) ui.mount(player);
      draw();
      renderPanel();
    } catch {
      // Sin el servicio, el vídeo se reproduce completo; el panel lo explica.
      if (loading !== request) return;
      segments = [];
      loadState = 'error';
      draw();
      renderPanel();
    }
  }

  // Los eventos de vídeo no burbujean, pero se capturan desde el documento: sin observadores.
  document.addEventListener('timeupdate', onTime, true);
  // Sin argumentos: el objeto de evento no debe tomarse como `refresh`.
  document.addEventListener('yt-navigate-finish', () => load());
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.consent) {
      revoked = changes.consent.newValue !== true;
      // Se olvida el vídeo y se quita todo del reproductor.
      videoId = null;
      loading = null;
      segments = [];
      panelOpen = false;
      sending = null;
      hideNotice();
      ui.unmount();
      load();
    } else if (changes.categories) {
      load(true);
    }
  });
  load();
})();
