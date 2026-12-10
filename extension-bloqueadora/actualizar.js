// Aviso de versión nueva. Solo para quien la instala descomprimida (por ejemplo desde GitHub):
// la Chrome Web Store ya actualiza sola, y ahí esto no hace nada ni consulta nada.
// Como mucho una consulta al día a la API pública de GitHub, sin enviar ningún dato.
globalThis.Actualizar = (() => {
  const REPO = 'adrimartineztorres/bloqueador-multiplataforma';
  const API = `https://api.github.com/repos/${REPO}/releases/latest`;
  const PAGE = `https://github.com/${REPO}/`;
  const DAY = 24 * 60 * 60 * 1000;
  const VALID = /^v?(\d+(?:\.\d+){1,3})$/;

  const parts = (version) => String(version).split('.').map(Number);
  function isNewer(candidate, current) {
    if (!VALID.test(String(candidate || '')) || !VALID.test(String(current || ''))) return false;
    const a = parts(candidate.replace(/^v/, ''));
    const b = parts(current.replace(/^v/, ''));
    for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
      const diff = (a[i] || 0) - (b[i] || 0);
      if (diff) return diff > 0;
    }
    return false;
  }

  async function check() {
    const self = await chrome.management?.getSelf?.();
    if (self?.installType !== 'development') return;
    const current = chrome.runtime.getManifest().version;
    const { update, updateCheckedAt = 0 } = await chrome.storage.local.get(['update', 'updateCheckedAt']);
    // Un aviso viejo se borra en cuanto ya se tiene esa versión.
    // Un aviso viejo, o con un enlace que no es del proyecto, se borra enseguida.
    if (update && (!isNewer(update.version, current) || !String(update.url || '').startsWith(PAGE))) await chrome.storage.local.remove('update');
    if (Date.now() - updateCheckedAt < DAY) return;
    await chrome.storage.local.set({ updateCheckedAt: Date.now() });
    try {
      const response = await fetch(API, { headers: { Accept: 'application/vnd.github+json' } });
      if (!response.ok) return;
      const release = await response.json();
      const tag = VALID.exec(String(release?.tag_name || ''));
      const url = String(release?.html_url || '');
      if (!tag || !url.startsWith(PAGE) || !isNewer(tag[1], current)) {
        await chrome.storage.local.remove('update');
        return;
      }
      await chrome.storage.local.set({ update: { version: tag[1], url } });
    } catch {
      // Sin red o GitHub caído: se vuelve a intentar mañana.
    }
  }

  return { isNewer, check };
})();
