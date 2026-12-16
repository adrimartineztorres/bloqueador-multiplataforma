// Interfaz dentro del reproductor: botón, marcas en la barra, aviso y panel.
// Todo el texto se escribe con textContent: nada de lo que llega de fuera se interpreta.
(() => {
  'use strict';

  const SVG = 'http://www.w3.org/2000/svg';
  const BOX = 'position:absolute;right:12px;z-index:70;background:rgba(20,20,20,.94);color:#fff;'
    + 'border-radius:8px;padding:10px 12px;font:13px/1.4 Roboto,Arial,sans-serif;pointer-events:auto;';
  const BUTTON = 'margin:4px 6px 0 0;padding:4px 10px;border:0;border-radius:4px;background:#444;color:#fff;cursor:pointer;';
  const FOCUSABLE = 'button, select, a, input';

  function element(tag, style, text) {
    const node = document.createElement(tag);
    if (style) node.style.cssText = style;
    if (text) node.textContent = text;
    return node;
  }

  function button(label, onClick, title) {
    const node = element('button', BUTTON, label);
    node.type = 'button';
    if (title) {
      node.title = title;
      // Sin nombre accesible, el lector de pantalla leería el símbolo («✕»).
      node.setAttribute('aria-label', title);
    }
    node.addEventListener('click', (event) => {
      event.stopPropagation();
      onClick();
    });
    return node;
  }

  // Icono propio: doble flecha de salto.
  function icon() {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '6 6 24 24');
    svg.setAttribute('width', '24');
    svg.setAttribute('height', '24');
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', 'M9 11l9 7-9 7zM18 11l9 7-9 7z');
    path.setAttribute('fill', '#00d400');
    svg.append(path);
    return svg;
  }

  // `onHold(true)`: el aviso tiene el puntero o el foco y no debe cerrarse solo; `onHold(false)`: ya no.
  function create({ onToggle, onClose, onHold }) {
    const toggle = element('button');
    toggle.type = 'button';
    toggle.className = 'ytp-button';
    toggle.title = 'Patrocinios';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;vertical-align:top;';
    toggle.append(icon());
    toggle.addEventListener('click', onToggle);

    const marks = element('div', 'position:absolute;left:0;right:0;bottom:0;height:100%;pointer-events:none;z-index:40;');
    // z-index un punto por encima del panel: el aviso ya no se añade el último y debe seguir quedando encima.
    const notice = element('div', `${BOX}bottom:64px;max-width:340px;z-index:71;`);
    // Región viva: el lector anuncia «Patrocinio saltado» o «Voto enviado» sin mover el foco.
    // Va aparte y se queda vacía en el reproductor: si llegara ya con el texto, el lector podría no leerlo.
    const live = element('div');
    live.setAttribute('role', 'status');
    live.setAttribute('aria-live', 'polite');
    // El tope de ancho evita que en un reproductor muy estrecho se salga por la izquierda.
    const panel = element('div', `${BOX}bottom:64px;width:290px;max-width:calc(100% - 48px);max-height:60%;overflow:auto;`);
    // El contenido se repinta entero; la región de estado no, para que el lector oiga cada cambio.
    const content = element('div');
    const panelStatus = element('div');
    panelStatus.setAttribute('role', 'status');
    panelStatus.setAttribute('aria-live', 'polite');
    panel.append(content, panelStatus);

    // Escape con el foco en el panel lo cierra y devuelve el foco al botón del reproductor.
    panel.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      event.preventDefault();
      onClose();
      toggle.focus();
    });

    let pointerInside = false;
    let focusInside = false;
    const held = () => pointerInside || focusInside;
    const hold = () => onHold(true);
    const release = () => { if (!held()) onHold(false); };
    notice.addEventListener('pointerenter', () => { pointerInside = true; hold(); });
    notice.addEventListener('pointerleave', () => { pointerInside = false; release(); });
    notice.addEventListener('focusin', () => { focusInside = true; hold(); });
    notice.addEventListener('focusout', (event) => {
      // Pasar de un botón del aviso a otro no cuenta como salir.
      if (notice.contains(event.relatedTarget)) return;
      focusInside = false;
      release();
    });

    return {
      toggle,
      // YouTube reconstruye los controles a veces: se vuelve a colocar lo que falte.
      mount(player) {
        const controls = player.querySelector('.ytp-right-controls');
        if (controls && !toggle.isConnected) controls.prepend(toggle);
        const bar = player.querySelector('.ytp-progress-bar');
        if (bar && !marks.isConnected) bar.append(marks);
        if (!live.isConnected) player.append(live);
      },
      unmount() {
        toggle.remove();
        marks.remove();
        notice.remove();
        live.remove();
        panel.remove();
        toggle.setAttribute('aria-expanded', 'false');
        pointerInside = false;
        focusInside = false;
      },
      drawMarks(segments, duration, categories) {
        marks.textContent = '';
        if (!Number.isFinite(duration) || duration <= 0) return;
        for (const { start, end, category } of segments) {
          const { color, label } = categories[category];
          const mark = element('div', 'position:absolute;top:0;height:100%;opacity:.8;');
          mark.title = label;
          mark.style.background = color;
          mark.style.left = `${(start / duration) * 100}%`;
          mark.style.width = `${((end - start) / duration) * 100}%`;
          marks.append(mark);
        }
      },
      showNotice(player, text, actions) {
        if (!live.isConnected) player.append(live);
        notice.textContent = '';
        live.append(notice);
        notice.append(element('div', '', text), ...actions.map(([label, action, title]) => button(label, action, title)));
        // Si el botón con el foco se ha repintado, el foco ya no está en el aviso aunque no llegue «focusout».
        const active = document.activeElement;
        focusInside = Boolean(active && notice.contains(active));
      },
      hideNotice() {
        live.textContent = '';
        pointerInside = false;
        focusInside = false;
      },
      noticeHeld: held,
      // `status`: texto de estado; va a la región que no se repinta.
      showPanel(player, nodes, status = '') {
        // Repintar destruye el control con el foco: se recuerda cuál era para devolvérselo al equivalente.
        const active = document.activeElement;
        const focused = Boolean(active && panel.contains(active));
        const before = focused ? [...panel.querySelectorAll(FOCUSABLE)] : [];
        content.textContent = '';
        content.append(...nodes);
        // Reescribir el mismo texto podría hacer que el lector lo repita.
        if (panelStatus.textContent !== status) panelStatus.textContent = status;
        panelStatus.style.marginTop = status ? '8px' : '0';
        toggle.setAttribute('aria-expanded', 'true');
        player.append(panel);
        // Si el foco estaba fuera del panel no se toca: los repintados automáticos no lo roban.
        if (!focused) return;
        const after = [...panel.querySelectorAll(FOCUSABLE)];
        const same = (node) => node.tagName === active.tagName && node.title === active.title
          && node.textContent === active.textContent;
        // Entre controles idénticos (votos de varios tramos) se elige el que ocupa el mismo turno.
        const turn = before.filter(same).indexOf(active);
        const matches = after.filter(same);
        const index = before.indexOf(active);
        const target = matches[turn] || matches[0] || (index >= 0 && after[index]) || after[after.length - 1];
        target?.focus();
      },
      hidePanel() {
        panel.remove();
        toggle.setAttribute('aria-expanded', 'false');
      },
    };
  }

  globalThis.SponsorUI = { create, element, button };
})();
