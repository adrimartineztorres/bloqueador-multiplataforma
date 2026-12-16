// Pinta los totales que guarda background.js y los repinta en cuanto cambian.
(() => {
  'use strict';

  const COUNTERS = ['ads', 'trackers', 'youtube', 'twitch', 'sponsor'];
  const NETWORK = ['ads', 'trackers'];
  const byId = (id) => document.getElementById(id);
  const dnr = chrome.declarativeNetRequest;
  // Instalada desde la tienda no llegan los bloqueos de red: un 0 fijo engañaría.
  const noNetworkData = Boolean(dnr && !dnr.onRuleMatchedDebug);

  function note(list, text) {
    const row = document.createElement('li');
    row.textContent = text;
    list.append(row);
  }

  function render(stats) {
    for (const id of COUNTERS) {
      byId(id).textContent = noNetworkData && NETWORK.includes(id) ? '—' : (stats?.[id] || 0).toLocaleString('es');
    }
    const networkNote = byId('network-note');
    if (networkNote) networkNote.hidden = !noNetworkData;
    byId('since').textContent = stats ? `Desde el ${new Date(stats.since).toLocaleString('es')}` : 'Todavía no hay nada contado.';

    const list = byId('domains');
    list.textContent = '';
    if (noNetworkData) {
      note(list, 'El navegador no da este dato a las extensiones instaladas.');
      return;
    }
    const top = Object.entries(stats?.domains || {}).sort((a, b) => b[1] - a[1]).slice(0, 10);
    if (!top.length) note(list, 'Todavía no hay dominios.');
    for (const [domain, count] of top) {
      const row = document.createElement('li');
      const name = document.createElement('span');
      const total = document.createElement('b');
      name.textContent = domain;
      total.textContent = count.toLocaleString('es');
      row.append(name, total);
      list.append(row);
    }
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.stats) render(changes.stats.newValue);
  });
  const reset = byId('reset');
  let resetting = false; // Los totales no se recuperan: pide un segundo clic.
  function askReset(asking) {
    resetting = asking;
    reset.textContent = asking ? 'Confirmar puesta a cero' : 'Poner a cero';
  }
  reset.addEventListener('click', () => {
    if (!resetting) {
      askReset(true);
      reset.focus(); // No todos los navegadores enfocan el botón al pulsarlo, y sin foco no hay blur.
      return;
    }
    askReset(false);
    chrome.storage.local.set({ stats: null });
  });
  reset.addEventListener('blur', () => askReset(false));
  chrome.storage.local.get('stats').then(({ stats }) => render(stats));
})();

// Sin el consentimiento no se anota nada: se dice, para que los ceros no engañen.
(async () => {
  const note = document.getElementById('consent-note');
  if (!note) return;
  const show = async () => { note.hidden = (await chrome.storage.local.get('consent')).consent === true; };
  chrome.storage.onChanged.addListener((changes) => { if (changes.consent) show(); });
  await show();
})();
