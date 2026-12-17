// «En esta página»: lo bloqueado en la pestaña activa, en vivo. Los datos los guarda background.js.
(() => {
  'use strict';

  // Chrome deja 20 consultas cada 10 minutos (medido): una cada 35 s, más la inicial, no las pasa.
  // Tras un rechazo se reintenta a los 5 minutos.
  const POLL_MS = 35000;
  const RETRY_MS = 300000;
  const byId = (id) => document.getElementById(id);
  const DOMAIN_NAME = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i;
  const hasDebug = Boolean(chrome.declarativeNetRequest?.onRuleMatchedDebug);
  let tab = null;
  let timer = null;
  let limited = false;

  const isWeb = (item) => item?.id !== undefined && /^https?:\/\//.test(item.url || '');
  const show = (node, visible) => { if (node) node.hidden = !visible; };

  function say(text) {
    byId('page-note').textContent = text;
    show(byId('page-note'), true);
    show(byId('page-lists'), false);
  }

  // Pide a background.js permitir (o dejar de permitir) un dominio solo en esta página.
  function action(label, title, site, domain, allowed) {
    const button = document.createElement('button');
    button.textContent = label;
    button.title = title;
    button.setAttribute('aria-label', title); // Todos dicen «Permitir»: el nombre los distingue.
    button.addEventListener('click', () => {
      Promise.resolve(chrome.runtime.sendMessage({ type: 'allow', domain, site, allowed, tabId: tab.id })).catch(() => {});
    });
    return button;
  }

  function row(name, extra, count, button) {
    const item = document.createElement('li');
    const label = document.createElement('span');
    label.textContent = name;
    label.title = name;
    item.append(label);
    if (extra) {
      const kind = document.createElement('span');
      kind.className = 'type';
      kind.textContent = extra;
      item.append(kind);
    }
    if (count !== undefined) {
      const total = document.createElement('b');
      total.textContent = `×${count.toLocaleString('es')}`;
      item.append(total);
    }
    if (button) item.append(button);
    return item;
  }

  function fill(list, title, text, rows, empty) {
    list.textContent = '';
    if (rows.length) {
      list.append(...rows);
    } else {
      const item = document.createElement('li');
      item.className = 'empty';
      item.textContent = empty;
      list.append(item);
    }
    byId(title).textContent = `${text} (${rows.length})`;
  }

  // Lo permitido en este sitio se ve aunque no se haya bloqueado nada, para poder quitarlo.
  function renderAllowed(host, allowed) {
    const mine = allowed.filter((item) => item.site === host);
    show(byId('allowed-box'), mine.length > 0);
    if (!mine.length) return;
    fill(byId('allowed-list'), 'allowed-title', 'Permitidos en este sitio',
      mine.map(({ domain }) => row(domain, '', undefined, action('Quitar', `Quitar ${domain} de este sitio`, host, domain, false))), '');
  }

  function render(host, record, allowed) {
    // Repintar destruye el botón con el foco: se recuerda cuál era para devolvérselo.
    const focused = document.activeElement?.title;
    byId('page-host').textContent = host;
    renderAllowed(host, allowed);
    const blocked = Object.entries(record?.blocked || {}).sort((a, b) => b[1].n - a[1].n);
    const cookies = (record?.cookies || []).slice().sort((a, b) => b.n - a.n);
    if (!blocked.length && !cookies.length) return say('Todavía no se ha bloqueado nada en esta página.');
    show(byId('page-note'), false);
    fill(byId('blocked-list'), 'blocked-title', 'Scripts y peticiones bloqueados', blocked.map(([name, { n, type }]) => row(name, type, n,
      // Solo un nombre que es un dominio se puede permitir: un patrón, un grupo o «otras reglas» no.
      DOMAIN_NAME.test(name) ? action('Permitir', `Permitir ${name} en ${host}`, host, name, true) : null)), 'Nada bloqueado en la red en esta página.');
    fill(byId('cookies-list'), 'cookies-title', 'Cookies borradas', cookies.map(({ name, domain, n }) => row(name, domain, n)), 'Ninguna cookie borrada en esta página.');
    show(byId('page-lists'), true);
    if (!focused) return;
    ['allowed-list', 'blocked-list']
      .flatMap((id) => [...byId(id).querySelectorAll('button')])
      .find((button) => button.title === focused)?.focus();
  }

  // Abierto como pestaña (Android), la activa es el propio panel: la dirección dice de cuál se viene.
  const from = Number(new URLSearchParams(globalThis.location?.search).get('tab')) || null;
  async function shownTab() {
    if (from) return chrome.tabs.get(from).catch(() => undefined);
    const [active] = (await chrome.tabs.query({ active: true, currentWindow: true })) || [];
    return active;
  }

  // Si se lanzan varios repintados, solo vale el último: una respuesta lenta no pisa a la nueva.
  let latest = 0;
  async function refresh() {
    const mine = ++latest;
    const current = await shownTab();
    if (mine !== latest) return;
    tab = current;
    if (!isWeb(tab)) {
      byId('page-host').textContent = '';
      show(byId('allowed-box'), false);
      return say('Abre una página web para ver qué se bloquea.');
    }
    const key = `page:${tab.id}`;
    const stored = await chrome.storage.session.get(key);
    if (mine !== latest) return;
    const { allowed } = await chrome.storage.local.get('allowed');
    if (mine !== latest) return;
    const { consent } = await chrome.storage.local.get('consent');
    if (mine !== latest) return;
    if (consent !== true) {
      // Sin permiso no se anota: decir «nada bloqueado» sería falso. El aviso del panel ya lo explica.
      byId('page-host').textContent = new URL(tab.url).hostname;
      renderAllowed(new URL(tab.url).hostname, Array.isArray(allowed) ? allowed : []);
      show(byId('page-note'), false);
      show(byId('page-lists'), false);
      return;
    }
    render(new URL(tab.url).hostname, stored[key], Array.isArray(allowed) ? allowed : []);
  }

  // Sin el depurador, Chrome solo dice qué regla saltó: se le pregunta de vez en cuando.
  async function poll() {
    if (!isWeb(tab) || limited) return;
    let answer;
    try {
      answer = await chrome.runtime.sendMessage({ type: 'page-poll', tabId: tab.id });
    } catch {
      return; // El service worker no contestó: se prueba en la próxima vuelta.
    }
    if (answer?.ok === false) {
      limited = true;
      clearInterval(timer);
      byId('page-limit').textContent = 'Chrome limita esta consulta en la versión instalada.';
      show(byId('page-limit'), true);
      setTimeout(resume, RETRY_MS);
    }
  }

  function resume() {
    limited = false;
    show(byId('page-limit'), false);
    timer = setInterval(poll, POLL_MS);
    return poll();
  }

  chrome.storage.session.onChanged.addListener((changes) => {
    if (tab && changes[`page:${tab.id}`]) refresh();
  });
  chrome.storage.local.onChanged.addListener((changes) => {
    if (changes.allowed || changes.consent) refresh();
  });
  chrome.tabs.onActivated.addListener(() => { refresh(); });
  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (tab && tabId === tab.id && (changeInfo.url || changeInfo.status)) refresh();
  });

  refresh().then(() => {
    if (hasDebug) return;
    timer = setInterval(poll, POLL_MS);
    return poll();
  });
})();
