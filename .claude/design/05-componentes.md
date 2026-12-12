# 05 · Componentes

Cada componente: **cuándo usarlo**, **anatomía**, **variantes**, **reglas**. La implementación de referencia es `popup/popup.css` + `popup/popup.html`; se ven todos en [`muestrario.html`](muestrario.html). Antes de crear un componente nuevo, comprueba que ninguno de estos lo resuelve.

## Botón

Elemento: `<button type="button">`. Nunca `<div>` ni `<a>` con comportamiento de botón.

| Variante | Clase | Aspecto | Cuándo |
|---|---|---|---|
| Principal | `.primary` | Relleno `--fill`, texto blanco, 36 px, ancho completo | **La** acción de la pantalla. Una por pantalla |
| Estándar | _(sin clase)_ | Borde `--control`, fondo `--bg`, 28 px, radio 6 | Acciones secundarias |
| Enlace | `.link` | Sin borde ni fondo, color de enlace | Navegación («← Volver») |
| Deshabilitado | `:disabled` | Borde discontinuo, fondo `--card`, texto `--soft` | No disponible; el motivo se explica en texto cercano |

Reglas: etiqueta = verbo + objeto; iconos solo si llevan `aria-label` y texto equivalente; sin iconos decorativos dentro de botones.

## Interruptor

`<input type="checkbox" role="switch">` dentro de un `<label>`, con `aria-labelledby` (y `aria-describedby` si hay descripción).

- Pista 44 × 24, radio 12. Apagado: `--control`. Encendido: `--fill`.
- Pulgar 18 px blanco; recorrido 20 px con transición de 0,15 s.
- Fila: etiqueta a la izquierda (14 px) + descripción opcional (`<small>`, 12 px, `--soft`), interruptor a la derecha, separador inferior `--line`.
- El estado tiene efecto **inmediato** (sin botón «Guardar»). Si requiere recargar la pestaña, aparece el aviso «Cambios sin aplicar».
- En `forced-colors` se muestra como casilla nativa.

## Cifra (tarjeta de dato)

`<div>` con `<strong>` (cifra) y `<span>` (etiqueta) dentro de `.figures` (cuadrícula de 2).

- Fondo `--card`, radio 8, padding 8, texto centrado.
- Cifra en `--accent`, 24 px, tabular. Etiqueta en `--soft`, 12 px.
- Cifra hero («Bloqueados hoy», `.today`): centrada, sin tarjeta, 40 px en `--big`, etiqueta en mayúsculas.

## Pestañas

`role="tablist"` / `role="tab"` / `role="tabpanel"` con `aria-selected`, `aria-controls`, `tabindex="-1"` en las inactivas.

- Cuadrícula de 2, 34 px de alto, sin fondo, subrayado de 2 px.
- Inactiva: texto `--soft`, subrayado `--line`. Seleccionada: texto `--text`, peso 600, subrayado `--accent`.
- Teclado: flechas izquierda/derecha cambian de pestaña (patrón WAI-ARIA).

## Lista y filas de registro

`<ul>` sin viñetas; cada `<li>` con separador inferior `--line`.

| Fila | Clase | Contenido |
|---|---|---|
| Encabezado de día | `li.day` | 12 px, peso 600, `--soft` |
| Entrada | `li.entry` | Cuadrícula `40px 1fr 32px`: hora · dominio (elipsis) · recuento; 13 px tabular |
| Vacía | `li.empty` | `--soft`, texto explicativo |

El **tipo** se indica con tinte de fila (`.net`, `.vid`, `.spo`) **y** con el filtro/etiqueta, nunca solo con color.

## Aviso de estado

`.notice` dentro de `role="status"`: fila flexible, fondo `--card`, radio 8, padding 6/8, 12 px; texto a la izquierda y **una** acción a la derecha. Aparece solo cuando hay algo que decir y se oculta con `hidden`.

## Tarjeta de consentimiento

`section.consent`: fondo `--card`, radio 8, padding 8, texto de 12 px. Título (`h2`), párrafos que dicen qué datos se usan y a quién se envían, enlace a la política y **dos botones estándar del mismo peso** (`.consent-actions`). Sin relleno violeta: ninguna de las dos respuestas se empuja. Los interruptores que dependen de la respuesta quedan deshabilitados (borde discontinuo, fondo `--card`, pulgar `--control`) con el motivo a la vista.

## Campo de búsqueda y selector

- `<input type="search">` y `<select>`: borde `--control`, radio 6 (4 px dentro de `.controls`), 32 px de alto, `font: inherit`.
- Siempre con `aria-label` o `<label>`; el `placeholder` no sustituye a la etiqueta.

## Enlace de actualización

`.update` (visible solo si hay versión nueva): enlace con `target="_blank" rel="noopener noreferrer"`. Texto concreto: «Versión X.Y.Z disponible».

## Overlays inyectados en páginas ajenas

Caja neutra oscura, 13 px, radio 8, padding 10/12, botones `#444` de radio 4. Sin escudo ni violeta. Siempre descartables y con teclado. Ver [02](02-color.md).

## Cómo añadir un componente nuevo

1. Demuestra que ninguno de los anteriores sirve.
2. Constrúyelo con tokens (`tokens.css`), elementos nativos y los estados de [06](06-estados-y-movimiento.md).
3. Añádelo a `muestrario.html` y documéntalo aquí (cuándo, anatomía, variantes, reglas).
4. Comprueba la [checklist](09-checklist.md).
