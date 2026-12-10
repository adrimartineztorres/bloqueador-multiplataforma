// Pide al service worker los selectores de este sitio; así la lista entera no entra en cada página.
(() => {
  'use strict';
  try {
    chrome.runtime.sendMessage({ type: 'cosmetic' })?.catch(() => {});
  } catch {
    // La extensión se recargó: esta pestaña sigue sin ocultar hasta que se recargue.
  }
})();
