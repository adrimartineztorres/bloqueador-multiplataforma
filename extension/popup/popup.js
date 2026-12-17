// Refleja y guarda los interruptores; background.js reacciona a los cambios.
'use strict';

(async () => {
  const OFF_BY_DEFAULT = [];
  const inputs = [...document.querySelectorAll('input[type="checkbox"]')];
  // Estos dos no actúan hasta que se acepta el aviso: desactivados, sin perder lo elegido.
  const NEEDS_CONSENT = ['cookies', 'sponsor'];
  const wanted = {};
  let confirming = false; // Retirar el permiso borra datos: pide un segundo clic.
  function renderConsent(consent) {
    const byId = (id) => document.getElementById(id);
    if (!byId('consent')) return;
    byId('consent').hidden = consent !== undefined;
    byId('consent-off').hidden = consent !== false;
    if (byId('data-section')) byId('data-section').hidden = consent !== true;
    if (byId('consent-revoke')) byId('consent-revoke').textContent = 'Retirar permiso';
    confirming = false;
    for (const input of inputs) {
      if (!NEEDS_CONSENT.includes(input.name)) continue;
      input.disabled = consent !== true;
      input.checked = consent === true && wanted[input.name];
    }
  }
  async function answer(consent) {
    await chrome.storage.local.set({ consent });
    // Los scripts de patrocinios entran al recargar: se ofrece, como al cambiar un interruptor.
    if (consent && notice) notice.hidden = false;
    // El botón pulsado desaparece: el foco pasa a algo que sigue a la vista.
    const pause = document.getElementById('pause');
    (pause && !pause.disabled ? pause : document.getElementById('gear'))?.focus();
  }
  document.getElementById('consent-accept')?.addEventListener('click', () => answer(true));
  document.getElementById('consent-decline')?.addEventListener('click', () => answer(false));
  const revoke = document.getElementById('consent-revoke');
  revoke?.addEventListener('click', async () => {
    if (!confirming) {
      confirming = true;
      revoke.textContent = 'Confirmar: retirar y borrar el registro';
      return;
    }
    // Primero el permiso, para que no se vuelva a anotar nada mientras se borra.
    await answer(false);
    await chrome.storage.local.set({ log: [], stats: null });
    await chrome.storage.session?.clear();
    document.getElementById('back')?.focus();
  });
  document.getElementById('consent-review')?.addEventListener('click', () => {
    document.getElementById('consent').hidden = false;
    document.getElementById('consent-off').hidden = true;
    document.getElementById('consent-accept')?.focus();
  });
  const notice = document.getElementById('notice');
  document.getElementById('reload')?.addEventListener('click', () => {
    chrome.tabs.reload();
    notice.hidden = true;
  });
  try {
    const { settings = {} } = await chrome.storage.local.get('settings');
    for (const input of inputs) {
      wanted[input.name] = settings[input.name] ?? !OFF_BY_DEFAULT.includes(input.name);
      input.checked = wanted[input.name];
      input.addEventListener('change', () => {
        wanted[input.name] = input.checked;
        chrome.storage.local.set({ settings: { ...wanted } });
        if (notice) notice.hidden = false;
      });
    }
    if (document.getElementById('consent')) {
      renderConsent((await chrome.storage.local.get('consent')).consent);
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && changes.consent) renderConsent(changes.consent.newValue);
      });
    }
  } catch (error) {
    console.warn('Bloqueador:', error);
  }
})();

// Vista principal: bloqueos de esta página y en total, y pausa por sitio.
(async () => {
  const byId = (id) => document.getElementById(id);
  if (!byId('page')) return;
  // «Registro y ajustes» es otra pantalla: sustituye al estado y a la vista principal.
  function showOptions(open) {
    byId('options').hidden = !open;
    for (const id of ['status', 'view-main']) {
      if (byId(id)) byId(id).hidden = open;
    }
    byId('gear').setAttribute('aria-expanded', String(open));
    byId(open ? 'back' : 'gear')?.focus();
  }
  byId('gear').addEventListener('click', () => showOptions(byId('options').hidden));
  byId('back')?.addEventListener('click', () => showOptions(false));

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = /^https?:/.test(tab.url || '') ? new URL(tab.url) : null;
  // «www.marca.com.» es el mismo sitio que «marca.com».
  const host = url ? url.hostname.replace(/\.$/, '').replace(/^www\./, '') : '';

  let isPaused = false; // Lo que el botón tiene escrito.
  async function render() {
    const { stats, paused = [], settings = {} } = await chrome.storage.local.get(['stats', 'paused', 'settings']);
    // La pausa de un dominio cubre también sus subdominios, como en background.js.
    isPaused = Boolean(host) && paused.some((item) => host === item || host.endsWith(`.${item}`));
    byId('host').textContent = host || 'Página del navegador';
    // El estado va escrito y con su símbolo: no depende solo del color.
    let state = ['on', 'Protegido'];
    if (!host) state = ['none', 'No disponible aquí'];
    else if (isPaused) state = ['paused', 'En pausa'];
    else if (settings.network === false) state = ['off', 'Desactivado'];
    byId('status')?.setAttribute('data-state', state[0]);
    if (byId('state')) byId('state').textContent = state[1];
    const dnr = chrome.declarativeNetRequest;
    // Con declarativeNetRequestFeedback, el texto del icono es el número de bloqueos de la pestaña.
    // Sin contador en el icono (Firefox) no hay cifra: un 0 fijo engañaría.
    const noPageCount = Boolean(dnr && !dnr.setExtensionActionOptions);
    const pageCard = byId('page-card');
    if (pageCard) pageCard.hidden = noPageCount;
    if (!noPageCount) byId('page').textContent = (await chrome.action.getBadgeText({ tabId: tab.id })) || '0';
    // Instalada desde la tienda no llegan los bloqueos de red: un 0 fijo engañaría.
    const noNetworkData = Boolean(dnr && !dnr.onRuleMatchedDebug);
    const card = byId('total-card');
    if (card) card.hidden = noNetworkData;
    byId('total').textContent = ((stats?.ads || 0) + (stats?.trackers || 0)).toLocaleString('es');
    byId('pause').textContent = isPaused ? 'Reanudar en este sitio' : 'Pausar en este sitio';
  }

  byId('pause').disabled = !host;
  byId('pause').addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'pause', host, paused: !isPaused, tabId: tab.id });
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.stats || changes.paused || changes.settings)) render();
  });
  await render();
})();

// Totales: panel lateral en Chrome, barra lateral en Firefox y, en Android, una pestaña.
// Abrir el panel o la barra exige el clic: la ventana se averigua antes.
(async () => {
  const button = document.getElementById('stats');
  if (!button) return;
  // Android no tiene chrome.windows: solo se pide donde hay panel lateral.
  const windowId = chrome.sidePanel ? (await chrome.windows.getCurrent()).id : null;
  // En Android la pestaña del panel es la activa: se le dice de cuál se viene. Y el popup, que la tapa entera, se cierra.
  async function openTab() {
    const [from] = await chrome.tabs.query({ active: true, currentWindow: true });
    const url = chrome.runtime.getURL('panel/panel.html');
    await chrome.tabs.create({ url: from ? `${url}?tab=${from.id}` : url });
    window.close();
  }
  button.addEventListener('click', () => {
    let opening;
    if (chrome.sidePanel) opening = chrome.sidePanel.open({ windowId });
    else if (chrome.sidebarAction) opening = chrome.sidebarAction.open();
    else opening = openTab();
    Promise.resolve(opening).catch((error) => console.warn('Bloqueador:', error));
  });
})();

// Modo de cada categoría de patrocinios.
(async () => {
  const container = document.getElementById('categories');
  if (!container) return;
  const { CATEGORIES, DEFAULT_MODES } = globalThis.SponsorAPI;
  const stored = await chrome.storage.local.get('categories');
  const modes = { ...DEFAULT_MODES, ...stored.categories };
  for (const [name, { label, color }] of Object.entries(CATEGORIES)) {
    const row = document.createElement('label');
    const text = document.createElement('span');
    text.textContent = label;
    text.style.borderLeft = `4px solid ${color}`;
    text.style.paddingLeft = '6px';
    const select = document.createElement('select');
    for (const [value, title] of [['auto', 'Saltar sin preguntar'], ['manual', 'Preguntar antes'], ['off', 'No saltar']]) {
      select.add(new Option(title, value));
    }
    select.value = modes[name] || 'off';
    select.addEventListener('change', () => {
      modes[name] = select.value;
      chrome.storage.local.set({ categories: { ...modes } });
    });
    row.append(text, select);
    container.append(row);
  }
})();

// Pestañas de «Registro y ajustes»: una visible, y se cambia también con las flechas.
(() => {
  const names = ['log', 'settings'];
  const tabs = names.map((name) => document.getElementById(`tab-${name}`));
  if (!tabs[0]) return;
  function select(index) {
    tabs.forEach((tab, i) => {
      tab.setAttribute('aria-selected', String(i === index));
      tab.tabIndex = i === index ? 0 : -1;
      document.getElementById(`panel-${names[i]}`).hidden = i !== index;
    });
  }
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => select(index));
    tab.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      const next = (index + 1) % tabs.length; // Con dos pestañas, ambas flechas van a la otra.
      select(next);
      tabs[next].focus();
    });
  });
  select(0);
})();

// Sitios en pausa, con su botón para reanudar.
(async () => {
  const list = document.getElementById('paused');
  if (!list) return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const host = /^https?:/.test(tab.url || '') ? new URL(tab.url).hostname.replace(/\.$/, '') : '';
  function render(paused) {
    list.textContent = '';
    if (!paused.length) {
      const empty = document.createElement('li');
      empty.textContent = 'No hay sitios en pausa.';
      list.append(empty);
    }
    for (const site of paused) {
      const item = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = site;
      const button = document.createElement('button');
      button.textContent = 'Reanudar';
      button.setAttribute('aria-label', `Reanudar ${site}`);
      button.addEventListener('click', () => {
        // Solo se recarga la pestaña actual si es de ese sitio.
        const here = host === site || host.endsWith(`.${site}`);
        chrome.runtime.sendMessage({ type: 'pause', host: site, paused: false, tabId: here ? tab.id : undefined });
      });
      item.append(name, button);
      list.append(item);
    }
  }
  render((await chrome.storage.local.get('paused')).paused || []);
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.paused) render(changes.paused.newValue || []);
  });
})();

// Registro de lo bloqueado: lo más reciente arriba, por días, con filtro y búsqueda.
(async () => {
  const byId = (id) => document.getElementById(id);
  const list = byId('log');
  if (!list) return;
  const KINDS = {
    'yt-removed': ['video', 'YouTube', 'Anuncios eliminados antes de reproducirse'],
    'yt-skipped': ['video', 'YouTube', 'Anuncio saltado'],
    'tw-replaced': ['video', 'Twitch', 'Anuncio sustituido por directo limpio'],
    'tw-stripped': ['video', 'Twitch', 'Fragmentos de anuncio eliminados'],
    'tw-shown': ['video', 'Twitch', 'Anuncio que no se pudo bloquear'],
    sponsor: ['sponsor', 'Patrocinio', 'Saltado'],
    network: ['network', 'Dominio', 'Bloqueado'],
  };
  const TINT = { network: 'net', video: 'vid', sponsor: 'spo' };
  let log = [];
  let consent; // Sin permiso no se anota nada: el registro vacío lo dice.

  // El registro dura entre sesiones: cada día lleva su encabezado.
  function day(t) {
    const date = new Date(t);
    if (date.toDateString() === new Date().toDateString()) return 'Hoy';
    return date.toLocaleDateString('es', { day: 'numeric', month: 'long' });
  }
  function line(className, text) {
    const item = document.createElement('li');
    item.className = className;
    item.textContent = text;
    list.append(item);
    return item;
  }
  const clock = (t) => new Date(t).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
  function cell(tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  }
  function render() {
    const query = (byId('search')?.value || '').trim().toLowerCase();
    const filter = byId('filter')?.value || 'all';
    list.textContent = '';
    const today = byId('today');
    if (today) {
      today.textContent = String(log.reduce((sum, { t, kind, count }) => (
        KINDS[kind] && day(t) === 'Hoy' ? sum + (count || 1) : sum
      ), 0));
    }
    const shown = log.filter(({ kind, detail }) => {
      const [group, title, text] = KINDS[kind] || [];
      return group && (filter === 'all' || group === filter) && `${detail || ''} ${title} ${text}`.toLowerCase().includes(query);
    });
    if (!shown.length) {
      let reason = 'Nada coincide con la búsqueda.';
      if (!log.length) {
        reason = consent === true ? 'Todavía no hay nada anotado.' : 'El registro está apagado. Se activa en la pantalla principal.';
      }
      line('empty', reason);
      return;
    }
    let current = '';
    for (const { t, kind, detail, count } of shown.reverse()) {
      if (day(t) !== current) {
        current = day(t);
        line('day', current);
      }
      const [group, title, text] = KINDS[kind];
      // Dominio o tramo si lo hay; si no, qué pasó. El color de la fila es solo un apoyo.
      const label = group === 'video' || !detail ? `${title} · ${text}` : detail;
      const item = line(`entry ${TINT[group]}`, '');
      const name = cell('span', label);
      name.title = label.includes(text) ? label : `${label} · ${text}`;
      item.append(cell('span', clock(t)), name, cell('span', count > 1 ? `×${count}` : ''));
    }
  }

  // Instalada desde la tienda no se anotan dominios: ese filtro saldría siempre vacío.
  const network = byId('filter-network');
  if (network) network.hidden = Boolean(chrome.declarativeNetRequest && !chrome.declarativeNetRequest.onRuleMatchedDebug);
  byId('search')?.addEventListener('input', render);
  byId('filter')?.addEventListener('change', render);
  const clear = byId('clear');
  let clearing = false; // Borrar no se puede deshacer: pide un segundo clic.
  function askClear(asking) {
    clearing = asking;
    clear.textContent = asking ? 'Confirmar' : 'Borrar';
    clear.setAttribute('aria-label', asking ? 'Confirmar borrado del registro' : 'Borrar registro');
  }
  clear.addEventListener('click', () => {
    if (!clearing) {
      askClear(true);
      clear.focus(); // No todos los navegadores enfocan el botón al pulsarlo, y sin foco no hay blur.
      return;
    }
    askClear(false);
    chrome.storage.local.set({ log: [] });
  });
  clear.addEventListener('blur', () => askClear(false));
  chrome.storage.onChanged.addListener((changes) => {
    if (!changes.log && !changes.consent) return;
    if (changes.log) log = changes.log.newValue || [];
    if (changes.consent) consent = changes.consent.newValue;
    render();
  });
  const stored = await chrome.storage.local.get(['log', 'consent']);
  log = stored.log || [];
  consent = stored.consent;
  render();
})();

// Aviso de versión nueva: solo existe si la extensión está descomprimida (lo decide background.js).
(async () => {
  const link = document.getElementById('update');
  if (!link) return;
  // Solo se enlaza a la página del proyecto: lo guardado en el almacenamiento no es de fiar.
  const PAGE = 'https://github.com/adrimartineztorres/youtube-twitch-ad-blocker/';
  function show(update) {
    link.hidden = !(update && String(update.url || '').startsWith(PAGE));
    if (link.hidden) return;
    link.textContent = `Hay una versión nueva: ${update.version}`;
    link.href = update.url;
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.update) show(changes.update.newValue);
  });
  Promise.resolve(chrome.runtime.sendMessage({ type: 'check-update' })).catch(() => {});
  show((await chrome.storage.local.get('update')).update);
})();
