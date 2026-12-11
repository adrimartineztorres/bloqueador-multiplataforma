# 02 · Color

Definido en [`tokens.css`](tokens.css). Contraste verificado contra WCAG 2.2 AA: **texto ≥ 4,5:1, controles y bordes de interacción ≥ 3:1**, en claro y en oscuro.

## Paleta

### Neutros (base de todo)

| Token | Claro | Oscuro | Uso |
|---|---|---|---|
| `--bg` | `#ffffff` | `#18181b` | Fondo de pantalla y de controles |
| `--card` | `#f4f4f5` | `#27272a` | Superficies elevadas: cifras, avisos, botón deshabilitado |
| `--text` | `#18181b` | `#f4f4f5` | Texto principal |
| `--soft` | `#52525b` | `#c4c4cc` | Texto secundario, descripciones, ayudas |
| `--line` | `#d4d4d8` | `#3f3f46` | Separadores y bordes decorativos |
| `--control` | `#71717a` | `#8b8b94` | Borde de controles; interruptor apagado; escudo en pausa |

### Acento (la marca)

| Token | Claro | Oscuro | Uso |
|---|---|---|---|
| `--fill` | `#7c3aed` | `#7c3aed` | **Relleno**: botón principal, interruptor activo, escudo activo. Siempre con texto/símbolo blanco encima |
| `--accent` | `#6d28d9` | `#c4b5fd` | **Texto y trazos**: cifras clave, enlaces, pestaña seleccionada, anillo de foco |

`--fill` y `--accent` son dos tokens porque cumplen funciones distintas: el relleno no cambia entre temas (el blanco encima mantiene contraste); el texto necesita aclararse en oscuro.

### Semántica de contenido (capa de contenido)

| Token | Claro | Oscuro | Significado |
|---|---|---|---|
| `--tint-net` | `#fee2e2` | `#4c1d1d` | Fila de bloqueo de **red** |
| `--tint-vid` | `#e0e7ff` | `#26294d` | Fila de **vídeo** (anuncio saltado) |
| `--tint-spo` | `#dcfce7` | `#14391f` | Fila de **patrocinio** |
| `--big` | `#2f7d4f` | `#6ee7a0` | Cifra grande «Bloqueados hoy» (resultado positivo) |

## Reglas de uso

1. **Proporción**: ~90 % neutros, ~8 % tintes de contenido, ~2 % violeta. Si el violeta ocupa más, sobra.
2. **Un solo relleno violeta por pantalla** (el botón `.primary`). Los interruptores activos son la excepción, porque son estado, no decoración.
3. **Los tintes solo van en filas de contenido** (registro). Nunca en botones, cabeceras ni bordes.
4. **Nunca se transmite un significado solo con color.** Las filas del registro llevan además hora, dominio y tipo; el escudo cambia de símbolo.
5. **Sin colores nuevos.** Si hace falta uno, se añade primero a `tokens.css` en claro y oscuro, se calcula el contraste y se documenta aquí.
6. **Sin degradados, transparencias decorativas ni sombras de color.**
7. **Blanco puro (`#fff`)** solo para texto/símbolos sobre `--fill` y para el pulgar del interruptor.
8. **Modo de alto contraste (`forced-colors`)**: usar palabras clave del sistema (`CanvasText`, `Canvas`, `Highlight`, `HighlightText`, `ButtonText`). Ver [08](08-accesibilidad.md).

## Overlays sobre páginas ajenas

Los avisos inyectados (p. ej. el de «Deshacer» en patrocinios) usan un contenedor **neutro oscuro** (`rgba(20,20,20,.94)`, texto `#fff`), sin violeta ni escudo, para no competir con el reproductor y sentirse nativos. Los botones internos: `#444` sobre ese fondo.

El único color funcional permitido en ellos son los de categoría de SponsorBlock sobre la barra de progreso, porque identifican datos del contenido.

## Web pública (`web/`)

Usa los mismos tokens: acento `#6d28d9` / `#7c3aed`, no `#4f46e5` (índigo, heredado y fuera de sistema). Ver «Deuda conocida» en [09](09-checklist.md).
