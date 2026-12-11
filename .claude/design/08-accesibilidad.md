# 08 · Accesibilidad

La accesibilidad **es parte de la identidad**, no un añadido. Objetivo: WCAG 2.2 AA.

## Contraste

- Texto normal ≥ **4,5:1**; texto grande (≥ 24 px, o ≥ 18,66 px en negrita) ≥ 3:1.
- Bordes de controles, pulgar del interruptor y anillo de foco ≥ **3:1** contra el fondo.
- Comprobar **siempre en claro y en oscuro**. Herramienta rápida: cualquier calculadora WCAG con los pares de [02](02-color.md).

## Semántica

- Elementos nativos antes que ARIA. ARIA solo cuando no hay equivalente (`role="switch"`, `role="tablist"`).
- Cada control con nombre accesible: `<label>`, `aria-labelledby` o `aria-label`.
- Descripciones asociadas con `aria-describedby`.
- Un solo `h1` visible o visualmente oculto (`.screen`) por vista; `h2` para secciones.
- Cambios de estado importantes anunciados: `aria-live="polite"` o `role="status"`.
- `lang="es"` en cada documento.

## Teclado y foco

- Orden de tabulación = orden visual. Sin `tabindex` positivo.
- Foco siempre visible ([06](06-estados-y-movimiento.md)).
- Listas con scroll propio: `tabindex="0"` y `aria-label`.
- Ningún atajo de teclado que choque con los de la página anfitriona.

## Objetivos táctiles y de puntero

Mínimos de [04](04-espaciado-y-jerarquia.md); como regla, el área clicable de una fila de interruptor es **toda la fila** (`<label>`).

## Preferencias del usuario (obligatorias)

| Preferencia | Cómo se respeta |
|---|---|
| `prefers-color-scheme` | Tokens duplicados en claro/oscuro, `color-scheme: light dark` |
| `prefers-reduced-motion` | Toda transición se desactiva |
| `forced-colors: active` | Colores del sistema; el interruptor vuelve a casilla nativa; el escudo usa `CanvasText`/`Canvas`; el botón principal lleva borde de 2 px |
| Zoom 200 % / texto grande | Sin alturas fijas que recorten texto; `overflow-wrap` en cadenas largas |

## Significado sin color

- Escudo: forma del símbolo distinta por estado.
- Filas del registro: tipo en texto además del tinte.
- Estados de error o aviso: texto explícito.

## Lenguaje

Claro, en español, sin jerga. Las etiquetas de accesibilidad describen la acción («Borrar registro»), no el aspecto.

## Pruebas

El repositorio ya prueba la interfaz con `tests/interfaz.test.js`. Todo componente nuevo debe: (1) tener nombre accesible, (2) ser operable con teclado y (3) tener prueba cuando contenga lógica.
