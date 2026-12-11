# 04 · Espaciado, forma y jerarquía

## Escala de espacio (base 4 px)

| Token | Valor | Uso típico |
|---|---|---|
| `--space-1` | 4 px | Padding mínimo vertical en campos |
| `--space-2` | 8 px | Huecos entre tarjetas y botones, padding de avisos |
| `--space-3` | 12 px | Separación entre bloques relacionados, hueco entre etiqueta e interruptor |
| `--space-4` | 16 px | **Margen exterior del popup**, separación entre secciones |

Valores intermedios que ya existen (6, 7, 10, 14) son deuda histórica: **no los repliques**; en código nuevo usa la escala.

## Radios

| Token | Valor | Uso |
|---|---|---|
| `--radius-s` | 4 px | Campos y botones de la barra de controles del registro |
| `--radius-m` | 6 px | Botones y selectores estándar |
| `--radius-l` | 8 px | Tarjetas, avisos, filas con tinte |
| `--radius-pill` | 12 px / 50 % | Pista del interruptor / su pulgar |

Una pantalla usa como máximo **dos** radios distintos además del interruptor.

## Bordes, elevación y efectos

- **Sin sombras.** La elevación se expresa con `--card` sobre `--bg`, no con `box-shadow`.
- **Bordes**: 1 px `--control` en controles interactivos (3:1); 1 px `--line` en separadores (decorativos).
- **Sin degradados, desenfoques ni transparencias** en la extensión. Única excepción: el fondo `rgba(20,20,20,.94)` de los overlays inyectados.
- **Anillo de foco**: 2 px `--accent`, `outline-offset: 2px`.

## Tamaños mínimos de interacción

| Elemento | Alto mínimo |
|---|---|
| Botón principal | 36 px |
| Botón / selector estándar | 28 px (campos del registro: 32 px) |
| Pestaña | 34 px |
| Fila de interruptor | 28 px (más padding 7 px) |
| Interruptor | 44 × 24 px |

## Estructura del popup

- Ancho **fijo 300 px**, padding 16 px. Ningún elemento puede forzar scroll horizontal.
- Una sola columna. Cuadrículas solo de **2 columnas iguales** con hueco de 8 px (cifras, navegación, pestañas).
- Listas largas: contenedor con `max-height` y scroll propio (`#log`: 300 px), enfocable por teclado.

## Jerarquía de una pantalla (de arriba abajo)

1. **Identidad y estado**: escudo + título + sitio actual.
2. **Dato**: cifras o cifra hero.
3. **Acción principal**: un único botón `.primary`.
4. **Ajustes rápidos**: lista de interruptores.
5. **Avisos**: franja de estado (`role="status"`), solo cuando hay algo que decir.
6. **Navegación secundaria**: dos botones en cuadrícula al pie.

Cada nivel se separa del siguiente con `--space-3` o `--space-4`; dentro de un nivel, `--space-2`.
