// Mundo aislado: pasa al registro los avisos de los scripts que corren dentro de la página.
// La página podría falsificarlos, así que solo se acepta el tipo, de una lista cerrada.
(() => {
  'use strict';

  const KINDS = ['yt-removed', 'yt-skipped', 'tw-replaced', 'tw-stripped', 'tw-shown'];

  // Tope de avisos por segundo: una página hostil no debe poder inundar el registro ni despertar sin parar al service worker.
  const MAX_PER_SECOND = 20;
  let windowStart = 0;
  let inWindow = 0;

  addEventListener('message', (event) => {
    const kind = event.data?.bloqueador;
    if (event.source !== window || !KINDS.includes(kind)) return;
    const now = Date.now();
    if (now - windowStart >= 1000) { windowStart = now; inWindow = 0; }
    if (++inWindow > MAX_PER_SECOND) return;
    try {
      chrome.runtime.sendMessage({ type: 'log', kind })?.catch(() => {});
    } catch {
      // La extensión se recargó: esta pestaña ya no puede anotar.
    }
  });
})();
