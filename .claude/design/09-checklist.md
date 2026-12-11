# 09 · Checklist de revisión

Pasa esta lista **antes de dar por terminado** cualquier cambio visual. Una sola respuesta «no» bloquea.

## Identidad
- [ ] ¿El escudo aparece solo donde toca (cabecera del popup / icono)?
- [ ] ¿El texto está en español, tuteo, sin «!» ni emoji, con verbo en infinitivo en los botones?
- [ ] ¿Se evita cualquier marca ajena (YouTube, Twitch, Google, Apple, SponsorBlock) como identidad?

## Color
- [ ] ¿Solo tokens de `tokens.css`? (Busca `#` sueltos en el diff.)
- [ ] ¿Hay como mucho un relleno violeta (más los interruptores activos)?
- [ ] ¿Cada color nuevo existe en claro **y** oscuro con contraste AA?
- [ ] ¿El significado no depende solo del color?

## Tipografía y espacio
- [ ] ¿Solo `system-ui`? ¿Ningún texto bajo 12 px?
- [ ] ¿Cifras con `tabular-nums`?
- [ ] ¿Espacios de la escala 4/8/12/16 y radios 4/6/8/12?
- [ ] ¿Sin sombras, degradados ni desenfoques?

## Componentes y patrones
- [ ] ¿Se reutilizan componentes de [05](05-componentes.md) en vez de inventar otros?
- [ ] ¿La pantalla encaja en una plantilla de [07](07-patrones-de-pantalla.md)?
- [ ] ¿Hay una única acción principal?

## Estados y accesibilidad
- [ ] ¿Foco visible, orden de tabulación correcto, todo operable con teclado?
- [ ] ¿`prefers-reduced-motion` y `forced-colors` cubiertos en lo nuevo?
- [ ] ¿Nombre accesible en cada control? ¿Se ve bien con zoom al 200 %?

## Verificación
- [ ] Abierto en `muestrario.html` y en el popup real, en **claro y oscuro**.
- [ ] `node --test "tests/*.test.js"` pasa.
- [ ] Documentación actualizada si se añadió o cambió algo del sistema.

---

## Deuda conocida (corregir al tocar cada zona)

| Dónde | Desvío | Debe ser |
|---|---|---|
| `web/index.html` | Acento índigo `#4f46e5` | `#6d28d9` (texto) / `#7c3aed` (relleno) |
| README del perfil (`adrimartineztorres/adrimartineztorres`) | Insignia de descargas en `4f46e5` | `6d28d9` |
| `panel/panel.css` | Cifra con `#7c3aed` en duro; sin tokens ni variables de oscuro | Usar `--accent` y los tokens |
| `popup.css` | Algunos espacios intermedios (6, 7, 10, 14 px) | Escala 4/8/12/16 al reescribir |
| `content/sponsor-ui.js` | Estilos en línea con `#444`, `#00d400` | Aceptable en overlays ([02](02-color.md)); no extender |
