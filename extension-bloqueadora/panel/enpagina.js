// «En esta página»: lo bloqueado en la pestaña activa, en vivo. Los datos los guarda background.js.
(() => {
  'use strict';

  // Chrome deja 20 consultas cada 10 minutos (medido): una cada 35 s, más la inicial, no las pasa.
  // Tras un rechazo se reintenta a los 5 minutos.
  const POLL_MS = 35000;
  const RETRY_MS = 300000;
  const byId = (id) => document.getElementById(id);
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

  function row(name, extra, count) {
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
    const total = document.createElement('b');
    total.textContent = `×${count.toLocaleString('es')}`;
    item.append(total);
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

  function render(host, record) {
    byId('page-host').textContent = host;
    const blocked = Object.entries(record?.blocked || {}).sort((a, b) => b[1].n - a[1].n);
    const cookies = (record?.cookies || []).slice().sort((a, b) => b.n - a.n);
    if (!blocked.length && !cookies.length) return say('Todavía no se ha bloqueado nada en esta página.');
    show(byId('page-note'), false);
    fill(byId('blocked-list'), 'blocked-title', 'Scripts y peticiones bloqueados', blocked.map(([name, { n, type }]) => row(name, type, n)), 'Nada bloqueado en la red en esta página.');
    fill(byId('cookies-list'), 'cookies-title', 'Cookies borradas', cookies.map(({ name, domain, n }) => row(name, domain, n)), 'Ninguna cookie borrada en esta página.');
    show(byId('page-lists'), true);
  }

  // Si se lanzan varios repintados, solo vale el último: una respuesta lenta no pisa a la nueva.
  let latest = 0;
  async function refresh() {
    const mine = ++latest;
    const [current] = (await chrome.tabs.query({ active: true, currentWindow: true })) || [];
    if (mine !== latest) return;
    tab = current;
    if (!isWeb(tab)) {
      byId('page-host').textContent = '';
      return say('Abre una página web para ver qué se bloquea.');
    }
    const key = `page:${tab.id}`;
    const stored = await chrome.storage.session.get(key);
    if (mine !== latest) return;
    render(new URL(tab.url).hostname, stored[key]);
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
