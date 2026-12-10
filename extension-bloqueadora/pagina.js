// Qué se ha bloqueado en cada pestaña: dominios y cookies, sin direcciones ni valores.
// Vive en storage.session (se borra al cerrar el navegador) y no guarda historial.
'use strict';

(() => {
  const LIMIT = 100;
  const key = (tabId) => `page:${tabId}`;
  const empty = (host = '') => ({ host, blocked: {}, cookies: [], matchedUntil: Date.now() });

  // Solo el nombre de host: sin esquema, ruta, consulta ni punto inicial.
  const hostOf = (text) => String(text).replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').split(/[/?#]/)[0].replace(/^\./, '');

  // Lectura, cambio y escritura van de una en una: dos avisos a la vez no se pisan.
  let queue = Promise.resolve();
  function serialize(job) {
    const run = queue.then(job);
    queue = run.catch(() => {});
    return run;
  }

  async function read(tabId) {
    const stored = await chrome.storage.session.get(key(tabId));
    return stored[key(tabId)] || null;
  }

  function change(tabId, edit) {
    return serialize(async () => {
      const record = (await read(tabId)) || empty();
      edit(record);
      await chrome.storage.session.set({ [key(tabId)]: record });
    });
  }

  // Si se pasa del tope se va lo de menos cuenta, lo más antiguo si empatan; nunca lo recién anotado.
  function trim(items, keep, count) {
    if (items.length <= LIMIT) return null;
    let weakest = null;
    for (const item of items) {
      if (item !== keep && (weakest === null || count(item) < count(weakest))) weakest = item;
    }
    return weakest;
  }

  globalThis.PageLog = {
    LIMIT,
    read,
    reset: (tabId, host) => serialize(() => chrome.storage.session.set({ [key(tabId)]: empty(host) })),
    remove: (tabId) => serialize(() => chrome.storage.session.remove(key(tabId))),
    addBlocked: (tabId, domain, type) => change(tabId, (record) => {
      const name = /^patrón: /.test(domain) ? String(domain) : hostOf(domain);
      const entry = record.blocked[name] || { n: 0 };
      entry.n += 1;
      if (type) entry.type = type;
      record.blocked[name] = entry;
      const drop = trim(Object.keys(record.blocked), name, (item) => record.blocked[item].n);
      if (drop !== null) delete record.blocked[drop];
    }),
    addCookie: (tabId, name, domain) => change(tabId, (record) => {
      const host = hostOf(domain);
      let entry = record.cookies.find((item) => item.name === name && item.domain === host);
      if (!entry) {
        entry = { name, domain: host, n: 0 };
        record.cookies.push(entry);
      }
      entry.n += 1;
      const drop = trim(record.cookies, entry, (item) => item.n);
      if (drop !== null) record.cookies.splice(record.cookies.indexOf(drop), 1);
    }),
    setMatchedUntil: (tabId, t) => change(tabId, (record) => {
      record.matchedUntil = t;
    }),
  };
})();
