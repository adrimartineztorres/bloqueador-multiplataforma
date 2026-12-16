// Service Worker mínimo: aplica los interruptores guardados y escribe el registro y los totales.
'use strict';

// Sitios a los que EasyList pide no aplicar la ocultación genérica (generado).
globalThis.importScripts?.('cosmetic/exceptions.js', 'cookies.js', 'page-log.js', 'update-check.js');

const RULESETS = ['bloqueo', 'anuncios', 'privacidad'];
const WEB = ['http://*/*', 'https://*/*'];
const DEFAULTS = { network: true, youtube: true, twitch: true, sponsor: true, cookies: true, avisos: true };

const SCRIPTS = {
  youtube: {
    id: 'youtube',
    js: ['content/youtube-injector.js'],
    matches: ['*://*.youtube.com/*', '*://*.youtube-nocookie.com/*'],
    allFrames: true,
    world: 'MAIN',
    runAt: 'document_start',
  },
  twitch: {
    id: 'twitch',
    js: ['content/twitch-injector.js'],
    matches: ['*://*.twitch.tv/*'],
    allFrames: true,
    world: 'MAIN',
    runAt: 'document_start',
  },
  // No toca la página: le basta el mundo aislado.
  sponsor: {
    id: 'sponsor',
    js: ['content/sponsor-api.js', 'content/sponsor-ui.js', 'content/sponsor-skip.js'],
    matches: ['*://*.youtube.com/*', '*://*.youtube-nocookie.com/*'],
    allFrames: true,
    world: 'ISOLATED',
    runAt: 'document_idle',
  },
};

// Sitios en pausa: una regla permite todo lo que cargan y los scripts no entran en ellos.
const PAUSE_RULE = 1;
const PARAMS_RULE = 2; // Quita parámetros de rastreo de las direcciones.
const GPC_RULE = 3; // Envía «no me rastrees».
const ALLOW_FIRST = 10; // Permisos del usuario: ids de 10 a 10 + ALLOW_LIMIT - 1.
const ALLOW_LIMIT = 100;
const TRACKING_PARAMS = [
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id', 'utm_name',
  'fbclid', 'gclid', 'gclsrc', 'dclid', 'gbraid', 'wbraid', 'msclkid', 'twclid', 'ttclid', 'li_fat_id',
  'yclid', 'mc_eid', 'mc_cid', '_hsenc', '_hsmi', 'igshid', 'mkt_tok', 'vero_id',
];
const ALL_TYPES = ['main_frame', 'sub_frame', 'script', 'image', 'stylesheet', 'xmlhttprequest', 'ping', 'media', 'font', 'object', 'websocket', 'other'];
const excludePattern = (host) => (/^[\d.]+$|^\[/.test(host) ? `*://${host}/*` : `*://*.${host}/*`);
// Un patrón mal formado haría fallar el registro de todos los scripts a la vez.
const LABEL = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
const DOMAIN = new RegExp(`^(?:${LABEL}\\.)*${LABEL}$`, 'i');
const IPV6 = /^\[[0-9a-f:.]+\]$/i;
const isDomain = (host) => typeof host === 'string' && host.length <= 253 && (DOMAIN.test(host) || IPV6.test(host));
// Sitio tal como se guarda: sin punto final y en minúsculas.
const normalize = (host) => trimDot(host).toLowerCase();
// La pausa de un dominio cubre también sus subdominios.
const covers = (host, item) => host === item || host.endsWith(`.${item}`);
// «marca.com.» y «marca.com» son el mismo sitio.
const trimDot = (host) => String(host).replace(/\.$/, '');

async function allowedList() {
  const list = (await chrome.storage.local.get('allowed')).allowed;
  return Array.isArray(list) ? list.filter((item) => isDomain(item?.domain) && isDomain(item?.site)).slice(0, ALLOW_LIMIT) : [];
}

// Hasta que se acepta el aviso del popup no se anota nada, no se borran cookies ni se usa SponsorBlock.
let consent;
const consented = () => (consent ??= chrome.storage.local.get('consent').then((stored) => stored.consent === true));

async function applySettings() {
  const stored = await chrome.storage.local.get('settings');
  const settings = { ...DEFAULTS, ...stored.settings };

  await chrome.declarativeNetRequest.updateEnabledRulesets(
    settings.network ? { enableRulesetIds: RULESETS } : { disableRulesetIds: RULESETS },
  );
  const paused = (await chrome.storage.local.get('paused')).paused?.map(trimDot).filter(isDomain) || [];
  const allowed = settings.network ? await allowedList() : [];
  const addRules = [];
  if (paused.length) {
    addRules.push({
      id: PAUSE_RULE,
      priority: 100,
      action: { type: 'allowAllRequests' },
      condition: { requestDomains: paused, resourceTypes: ['main_frame', 'sub_frame'] },
    });
  }
  if (settings.network) {
    addRules.push(
      {
        id: PARAMS_RULE,
        priority: 1,
        action: { type: 'redirect', redirect: { transform: { queryTransform: { removeParams: TRACKING_PARAMS } } } },
        // Sin regexFilter: la lista no cabe en los 2 KB que Chrome admite y rechazaría TODAS las reglas dinámicas.
        // Chrome no redirige a la misma dirección, así que las que no llevan parámetros no dan vueltas.
        condition: { resourceTypes: ['main_frame'] },
      },
      {
        id: GPC_RULE,
        priority: 1,
        action: { type: 'modifyHeaders', requestHeaders: [{ header: 'Sec-GPC', operation: 'set', value: '1' }] },
        condition: { resourceTypes: ALL_TYPES },
      },
    );
  }
  allowed.forEach(({ domain, site }, index) => addRules.push({
    id: ALLOW_FIRST + index,
    priority: 50,
    action: { type: 'allow' },
    condition: { requestDomains: [domain], initiatorDomains: [site] },
  }));
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [PAUSE_RULE, PARAMS_RULE, GPC_RULE, ...Array.from({ length: ALLOW_LIMIT }, (_, i) => ALLOW_FIRST + i)],
    addRules,
  });
  // El número de peticiones bloqueadas lo cuenta el navegador y lo pinta en el icono.
  // Firefox no lo tiene: allí el icono va sin número.
  await chrome.declarativeNetRequest.setExtensionActionOptions?.({ displayActionCountAsBadgeText: true });

  // Se desregistra y vuelve a registrar para recoger cambios al actualizar la extensión.
  const registered = await chrome.scripting.getRegisteredContentScripts();
  if (registered.length) {
    await chrome.scripting.unregisterContentScripts({ ids: registered.map((script) => script.id) });
  }
  const accepted = await consented();
  const enabled = Object.keys(SCRIPTS)
    .filter((name) => settings[name] && (name !== 'sponsor' || accepted))
    .map((name) => SCRIPTS[name]);
  // El puente del registro va donde haya un script dentro de la página.
  const watched = ['youtube', 'twitch'].filter((name) => settings[name]).flatMap((name) => SCRIPTS[name].matches);
  if (watched.length) {
    enabled.unshift({
      id: 'log', js: ['content/log-bridge.js'], matches: watched,
      allFrames: true, world: 'ISOLATED', runAt: 'document_start',
    });
  }
  const excludeMatches = paused.map(excludePattern);
  // Ocultación de huecos (anuncios) y de avisos de cookies: cada una con su interruptor.
  if (settings.network || settings.avisos) {
    const common = { matches: WEB, allFrames: true, world: 'ISOLATED', runAt: 'document_start' };
    // Las hojas genéricas son lo que más pesa: solo en el marco principal, no en cada iframe.
    if (settings.network) enabled.push({ id: 'ocultar', css: ['cosmetic/generic.css'], ...common, allFrames: false });
    if (settings.avisos) enabled.push({ id: 'avisos', css: ['cosmetic/banners.css'], ...common, allFrames: false });
    // Trae los selectores propios de cada sitio de lo que esté activo.
    enabled.push({ id: 'sitios', js: ['content/hide.js'], ...common });
  }
  const scripts = enabled.map((script) => {
    const excluded = script.id === 'ocultar'
      ? [...excludeMatches, ...(globalThis.NO_GENERIC || []).filter(isDomain).map(excludePattern)]
      : excludeMatches;
    return excluded.length ? { ...script, excludeMatches: excluded } : script;
  });
  if (scripts.length) await chrome.scripting.registerContentScripts(scripts);

  // Barre las cookies de rastreo que ya existieran. No se espera: con muchas
  // cookies retrasaría la recarga de la pestaña al pausar un sitio.
  if (settings.cookies && accepted) sweepCookies(paused).catch((error) => console.warn('Bloqueador:', error));
}

const cookieKey = ({ storeId, domain, path, name, partitionKey }) =>
  JSON.stringify([storeId, domain, path, name, partitionKey?.topLevelSite, partitionKey?.hasCrossSiteAncestor]);

async function sweepCookies(paused) {
  if (!chrome.cookies) return;
  const cookies = new Map();
  for (const cookie of (await chrome.cookies.getAll({})) || []) cookies.set(cookieKey(cookie), cookie);
  // Las particionadas solo salen pidiéndolas. Chrome 118 no conoce la clave y falla.
  try {
    for (const cookie of (await chrome.cookies.getAll({ partitionKey: {} })) || []) cookies.set(cookieKey(cookie), cookie);
  } catch {
    // Se barren solo las no particionadas.
  }
  // Un borrado que falle no impide los siguientes.
  for (const cookie of cookies.values()) {
    try {
      await removeTracking(cookie, paused);
    } catch (error) {
      console.warn('Bloqueador:', error);
    }
  }
}

// La web cree que se guardaron; se borran nada más crearse.
async function removeTracking({ name, domain, path, secure, storeId, partitionKey }, paused) {
  if (!globalThis.isTrackingCookie(name)) return;
  const host = domain.replace(/^\./, '');
  // Una cookie de «.ejemplo.com» también la recibe «tienda.ejemplo.com».
  const parent = domain.startsWith('.');
  if (paused.some((item) => covers(host, item) || (parent && covers(item, host)))) return;
  const details = { url: `http${secure ? 's' : ''}://${host}${path}`, name, storeId };
  if (partitionKey) details.partitionKey = partitionKey;
  // Chrome devuelve null si no pudo borrarla.
  return Boolean(await chrome.cookies.remove(details));
}

// Las cookies no dicen de qué pestaña vienen: van a las pestañas de su sitio o donde
// se bloqueó un dominio relacionado. Se anota solo el nombre y el dominio, nunca el valor.
async function noteCookie({ name, domain }) {
  if (!globalThis.PageLog || !chrome.tabs?.query) return;
  const host = domain.replace(/^\./, '');
  const related = (other) => covers(other, host) || covers(host, other);
  for (const tab of (await chrome.tabs.query({})) || []) {
    let tabHost;
    try {
      const url = new URL(tab.url);
      if (!/^https?:$/.test(url.protocol)) continue;
      tabHost = url.hostname;
    } catch {
      continue; // Sin dirección o no interpretable.
    }
    const blocked = Object.keys((await globalThis.PageLog.read(tab.id))?.blocked || {});
    if (related(tabHost) || blocked.some(related)) await globalThis.PageLog.addCookie(tab.id, name, host);
  }
}

async function onCookie({ removed, cookie }) {
  // El nombre se mira antes de leer los ajustes: las cookies cambian a menudo.
  if (removed || !globalThis.isTrackingCookie(cookie.name)) return;
  if (!(await consented())) return;
  const { settings } = await chrome.storage.local.get('settings');
  if (!{ ...DEFAULTS, ...settings }.cookies) return;
  const { paused = [] } = await chrome.storage.local.get('paused');
  if (await removeTracking(cookie, paused.map(trimDot).filter(isDomain))) await noteCookie(cookie);
}

// Los cambios se aplican en serie para que dos eventos a la vez no registren lo mismo.
let queue = Promise.resolve();
function apply() {
  queue = queue.then(applySettings).catch((error) => console.warn('Bloqueador:', error));
  return queue;
}

// Se recarga la pestaña cuando la pausa ya está aplicada. Al reanudar se quitan
// también los dominios padre: si no, el subdominio seguiría en pausa.
// Los cambios de pausa y de permisos leen, modifican y escriben: de uno en uno, o dos seguidos se pisan.
let editQueue = Promise.resolve();
const serial = (job) => {
  const next = editQueue.then(job, job);
  editQueue = next.catch(() => {});
  return next;
};

// Al recargar la misma página el aviso de carga no trae dirección y no vacía la lista: se vacía aquí,
// antes de recargar, para no borrar los bloqueos de la carga nueva.
async function reloadClean(tabId) {
  try {
    const record = (await consented()) && (await globalThis.PageLog?.read(tabId));
    if (record) await globalThis.PageLog.reset(tabId, record.host);
  } catch (error) {
    console.warn('Bloqueador:', error);
  }
  await chrome.tabs.reload(tabId);
}

function setPaused(message) {
  return serial(() => changePaused(message));
}

async function changePaused({ host: rawHost, paused, tabId }) {
  if (typeof rawHost !== 'string') return;
  const host = normalize(rawHost);
  if (!isDomain(host)) return;
  const stored = await chrome.storage.local.get('paused');
  const others = (stored.paused || []).map(normalize).filter((item) => (paused ? item !== host : !covers(host, item)));
  await chrome.storage.local.set({ paused: paused ? [...others, host] : others });
  await apply();
  // Desde la lista de sitios en pausa puede no haber pestaña que recargar.
  if (tabId !== undefined) await reloadClean(tabId);
}

// «Permitir este dominio en este sitio»: una excepción del usuario, no una pausa de todo el sitio.
function setAllowed(message) {
  return serial(() => changeAllowed(message));
}

async function changeAllowed({ domain: rawDomain, site: rawSite, allowed, tabId }) {
  if (typeof rawDomain !== 'string' || typeof rawSite !== 'string') return;
  const domain = normalize(rawDomain);
  const site = normalize(rawSite);
  if (!isDomain(domain) || !isDomain(site) || /[^a-z0-9.-]/.test(domain + site)) return;
  const list = (await chrome.storage.local.get('allowed')).allowed || [];
  const others = list.filter((item) => !(item.domain === domain && item.site === site));
  if (allowed && others.length >= ALLOW_LIMIT) return;
  await chrome.storage.local.set({ allowed: allowed ? [...others, { domain, site }] : others });
  await apply();
  if (tabId !== undefined) await reloadClean(tabId);
}

// Selectores propios de cada sitio: se leen una vez mientras viva el service worker.
const siteRules = {};
const loadSites = (file) => (siteRules[file] ||= fetch(chrome.runtime.getURL(file)).then((response) => response.json()));
async function hideForSite({ url, tab, frameId }) {
  const settings = { ...DEFAULTS, ...(await chrome.storage.local.get('settings')).settings };
  const files = [settings.network && 'cosmetic/sites.json', settings.avisos && 'cosmetic/banner-sites.json'].filter(Boolean);
  const labels = new URL(url).hostname.split('.');
  const lists = await Promise.all(files.map(loadSites));
  const selectors = [...new Set(lists.flatMap((sites) => labels.slice(0, -1).flatMap((_, index) => sites[labels.slice(index).join('.')] || [])))];
  if (!selectors.length) return;
  await chrome.scripting.insertCSS({
    target: { tabId: tab.id, frameIds: [frameId] },
    css: selectors.map((selector) => `${selector}{display:none!important}`).join('\n'),
  });
}

// Registro de lo bloqueado: acotado y agrupado, sin historial en memoria.
const LOG_KINDS = ['yt-removed', 'yt-skipped', 'tw-replaced', 'tw-stripped', 'tw-shown', 'sponsor', 'network'];
const LOG_LIMIT = 200;
let pending = [];
let logQueue = Promise.resolve();

async function writeLog(entries) {
  const { log = [] } = await chrome.storage.local.get('log');
  for (const { kind, detail } of entries) {
    const now = Date.now();
    const same = log.slice(-10).find((item) => item.kind === kind && item.detail === detail && now - item.t < 60000);
    if (same) {
      same.count += 1;
      same.t = now;
    } else {
      log.push({ t: now, kind, detail, count: 1 });
    }
  }
  await chrome.storage.local.set({ log: log.slice(-LOG_LIMIT) });
}

// Totales para el panel: no dependen del límite del registro.
const TRACKER_RULES = [2, 6]; // Ids de rules.json que son rastreadores.
const ALLOW_ID = 1000000; // De ahí en adelante, excepciones de las listas.
const isTracker = ({ rulesetId, ruleId }) =>
  rulesetId === 'privacidad' || (rulesetId !== 'anuncios' && TRACKER_RULES.includes(ruleId));
const DOMAIN_LIMIT = 100;
const TOP_DOMAINS = 80; // El resto del límite es para los vistos más recientemente.
const COUNTERS = {
  'yt-removed': 'youtube', 'yt-skipped': 'youtube',
  'tw-replaced': 'twitch', 'tw-stripped': 'twitch',
  sponsor: 'sponsor',
};

async function writeStats(entries) {
  const stored = await chrome.storage.local.get('stats');
  const stats = stored.stats || { since: Date.now(), ads: 0, trackers: 0, youtube: 0, twitch: 0, sponsor: 0, domains: {} };
  for (const { kind, detail, tracker } of entries) {
    if (kind === 'network') {
      stats[tracker ? 'trackers' : 'ads'] += 1;
      // Se borra y se vuelve a poner para que el orden de las claves sea el de lo visto hace poco.
      const count = (stats.domains[detail] || 0) + 1;
      delete stats.domains[detail];
      stats.domains[detail] = count;
    } else if (COUNTERS[kind]) {
      stats[COUNTERS[kind]] += 1;
    }
  }
  // Se guardan los más bloqueados y, de los demás, los vistos hace menos,
  // para que un dominio nuevo tenga tiempo de sumar bloqueos.
  const domains = Object.entries(stats.domains);
  if (domains.length > DOMAIN_LIMIT) {
    const top = domains.slice().sort((a, b) => b[1] - a[1]).slice(0, TOP_DOMAINS).map(([domain]) => domain);
    const keep = new Set(top);
    domains.filter(([domain]) => !keep.has(domain)).slice(TOP_DOMAINS - DOMAIN_LIMIT).forEach(([domain]) => keep.add(domain));
    stats.domains = Object.fromEntries(domains.filter(([domain]) => keep.has(domain)));
  }
  await chrome.storage.local.set({ stats });
}

// Se escribe por lotes: una página puede disparar decenas de bloqueos a la vez.
function record(kind, detail = '', tracker = false) {
  if (!LOG_KINDS.includes(kind)) return;
  pending.push({ kind, detail: String(detail).slice(0, 80), tracker });
  if (pending.length > 1) return;
  setTimeout(() => {
    const batch = pending;
    pending = [];
    logQueue = logQueue.then(async () => {
      if (!(await consented())) return;
      await writeLog(batch);
      await writeStats(batch);
    }).catch((error) => console.warn('Bloqueador:', error));
  }, 500);
}

// Qué regla saltó en una pestaña. Sin el depurador (versión de la tienda) Chrome da solo
// el número de regla: el dominio se saca de su archivo y se recuerda, sin guardar las 13 000.
const RULE_FILES = { bloqueo: 'rules.json', anuncios: 'rules/ads.json', privacidad: 'rules/privacy.json' };
const OTHER_RULES = 'otras reglas';
const ruleDomains = new Map();

function domainOfRule(rule) {
  const condition = rule?.condition || {};
  // Una regla con varios dominios no dice cuál saltó: no se da el primero como si lo fuera.
  if (condition.requestDomains?.length === 1) return condition.requestDomains[0];
  const match = /^\|\|((?:[a-z0-9-]+\.)+[a-z0-9-]+)/i.exec(condition.urlFilter || '');
  return match ? match[1] : null;
}

// Nombre que se muestra: el dominio y, si la regla no lo tiene, el trozo de dirección que bloquea.
function labelOfRule(rule) {
  const domain = domainOfRule(rule);
  if (domain) return domain;
  const condition = rule?.condition || {};
  if (condition.requestDomains?.length > 1) return `grupo de ${condition.requestDomains.length} dominios`;
  const raw = condition.urlFilter || condition.regexFilter || '';
  const pattern = condition.urlFilter ? raw.replace(/^\|+|[|^*]+$/g, '') : raw;
  if (!pattern) return null;
  return 'patrón: ' + (pattern.length > 40 ? pattern.slice(0, 40) + '…' : pattern);
}

async function resolveRules(wanted) {
  const missing = wanted.filter(({ rulesetId, ruleId }) => RULE_FILES[rulesetId] && !ruleDomains.has(`${rulesetId}:${ruleId}`));
  for (const rulesetId of new Set(missing.map((item) => item.rulesetId))) {
    const rules = await (await fetch(chrome.runtime.getURL(RULE_FILES[rulesetId]))).json();
    const ids = new Set(missing.filter((item) => item.rulesetId === rulesetId).map((item) => item.ruleId));
    for (const rule of rules) {
      if (ids.has(rule.id)) ruleDomains.set(`${rulesetId}:${rule.id}`, labelOfRule(rule));
    }
    // Una regla que no está en su archivo no se vuelve a buscar.
    for (const id of ids) if (!ruleDomains.has(`${rulesetId}:${id}`)) ruleDomains.set(`${rulesetId}:${id}`, null);
  }
}

// Las consultas van de una en una: dos a la vez contarían lo mismo dos veces.
let pollQueue = Promise.resolve();
function pollMatched(tabId) {
  const run = pollQueue.then(() => pollOnce(tabId));
  pollQueue = run.catch(() => {});
  return run;
}

async function pollOnce(tabId) {
  if (chrome.declarativeNetRequest.onRuleMatchedDebug) return true; // Ahí llega todo con su dominio.
  if (!chrome.declarativeNetRequest.getMatchedRules) return true; // No hay nada que consultar.
  if (!(await consented())) return true;
  try {
    const since = (await globalThis.PageLog.read(tabId))?.matchedUntil ?? 0;
    const { rulesMatchedInfo = [] } = await chrome.declarativeNetRequest.getMatchedRules({ tabId, minTimeStamp: since + 1 });
    const fresh = rulesMatchedInfo.filter(({ timeStamp, rule }) => (
      timeStamp > since && rule.rulesetId !== '_dynamic' && rule.ruleId <= ALLOW_ID
    ));
    await resolveRules(fresh.map(({ rule }) => rule));
    // Si la pestaña navegó mientras tanto, lo visto es de la página anterior: se descarta.
    if (((await globalThis.PageLog.read(tabId))?.matchedUntil ?? 0) !== since) return true;
    for (const { rule } of fresh) {
      await globalThis.PageLog.addBlocked(tabId, ruleDomains.get(`${rule.rulesetId}:${rule.ruleId}`) || OTHER_RULES);
    }
    if (fresh.length) await globalThis.PageLog.setMatchedUntil(tabId, Math.max(...fresh.map(({ timeStamp }) => timeStamp)));
    return true;
  } catch (error) {
    console.warn('Bloqueador:', error);
    return false;
  }
}

// Solo el popup y el panel dan órdenes. Un content script vive dentro de las páginas web: si una
// página lo compromete, no debe poder pausar sitios, crear excepciones ni pedir consultas.
// sender.url lo pone el navegador: en un content script es la dirección de la web, no la de la extensión.
// La dirección propia cambia según el navegador (chrome-extension:, moz-extension:): se le pide a él.
const ownPages = () => chrome.runtime.getURL?.('') || `chrome-extension://${chrome.runtime.id}/`;
const fromOwnPage = (sender) => sender?.id === chrome.runtime.id && typeof sender.url === 'string' && sender.url.startsWith(ownPages());
const ORDERS = ['page-poll', 'allow', 'pause', 'check-update'];

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (ORDERS.includes(message?.type) && !fromOwnPage(sender)) return false;
  if (message?.type === 'page-poll') {
    pollMatched(message.tabId).then((ok) => sendResponse({ ok }));
    return true;
  }
  if (message?.type === 'cosmetic') hideForSite(sender).catch((error) => console.warn('Bloqueador:', error));
  // Los bloqueos de red los anota la propia extensión; por mensaje solo llegan avisos de YouTube, Twitch y patrocinios.
  if (message?.type === 'log' && message.kind !== 'network') record(message.kind, message.detail);
  if (message?.type === 'check-update') checkUpdate();
  if (message?.type === 'allow') setAllowed(message).catch((error) => console.warn('Bloqueador:', error));
  if (message?.type === 'pause') setPaused(message).catch((error) => console.warn('Bloqueador:', error));
});

// Solo existe con la extensión cargada descomprimida. Se guarda el dominio, no la dirección.
chrome.declarativeNetRequest.onRuleMatchedDebug?.addListener(({ request, rule }) => {
  // Las excepciones y la pausa por sitio permiten: no son bloqueos.
  if (rule?.rulesetId === '_dynamic' || rule?.ruleId > ALLOW_ID) return;
  try {
    const host = new URL(request.url).hostname;
    record('network', host, Boolean(rule) && isTracker(rule));
    if (request.tabId >= 0) {
      consented()
        .then((accepted) => accepted && globalThis.PageLog?.addBlocked(request.tabId, host, request.type))
        .catch((error) => console.warn('Bloqueador:', error));
    }
  } catch {
    // Dirección no interpretable.
  }
});

chrome.cookies?.onChanged.addListener((change) => {
  onCookie(change).catch((error) => console.warn('Bloqueador:', error));
});

// Cada carga empieza con el registro de la pestaña vacío; al cerrarla se borra.
chrome.tabs?.onUpdated?.addListener((tabId, changeInfo) => {
  // Un iframe que carga tarde también pone la pestaña en «loading»: sin dirección nueva no se reinicia.
  if (changeInfo?.status !== 'loading' || !changeInfo.url) return;
  let host = '';
  try {
    const url = new URL(changeInfo.url);
    if (/^https?:$/.test(url.protocol)) host = url.hostname;
  } catch {
    // Sin dirección o no interpretable: el sitio queda vacío.
  }
  consented()
    .then((accepted) => accepted && globalThis.PageLog?.reset(tabId, host))
    .catch((error) => console.warn('Bloqueador:', error));
});
chrome.tabs?.onRemoved?.addListener((tabId) => {
  globalThis.PageLog?.remove(tabId).catch((error) => console.warn('Bloqueador:', error));
});

// Aviso de versión nueva (solo cuando está descomprimida; lo decide update-check.js).
function checkUpdate() {
  Promise.resolve(globalThis.Actualizar?.check()).catch((error) => console.warn('Bloqueador:', error));
}
chrome.runtime.onInstalled.addListener(() => { apply(); checkUpdate(); });
chrome.runtime.onStartup.addListener(() => { apply(); checkUpdate(); });
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.consent) consent = undefined;
  if (changes.settings || changes.consent) apply();
});
