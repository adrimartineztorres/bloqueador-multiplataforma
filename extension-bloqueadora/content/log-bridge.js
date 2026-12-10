// Mundo aislado: pasa al registro los avisos de los scripts que corren dentro de la página.
// La página podría falsificarlos, así que solo se acepta el tipo, de una lista cerrada.
(() => {
  'use strict';

  const KINDS = ['yt-removed', 'yt-skipped', 'tw-replaced', 'tw-stripped', 'tw-shown'];

  addEventListener('message', (event) => {
    const kind = event.data?.bloqueador;
    if (event.source !== window || !KINDS.includes(kind)) return;
    try {
      chrome.runtime.sendMessage({ type: 'log', kind })?.catch(() => {});
    } catch {
      // La extensión se recargó: esta pestaña ya no puede anotar.
    }
  });
})();
