# 03 · Tipografía

## Familia

```css
font: 14px/1.4 system-ui, sans-serif;
```

Solo la **fuente del sistema**. Sin `@font-face`, sin Google Fonts, sin fuentes en paquete. Motivos: legibilidad óptima a 12 px, respeto a las preferencias del usuario, cero peso y cero peticiones de red (la extensión no debe contactar con terceros para dibujarse).

Excepción: los overlays inyectados en YouTube usan `Roboto, Arial, sans-serif` a 13 px para integrarse con el reproductor.

## Escala

| Rol | Tamaño | Peso | Línea | Uso | Ejemplo en código |
|---|---|---|---|---|---|
| Cifra hero | 40 px | 700 | 1,1 | «Bloqueados hoy» | `.today strong` |
| Cifra | 24–26 px | 700 | 1,1 | Contadores de página / total | `.figures strong`, `dd` del panel |
| Título de pantalla | 16 px | 600 | 1,4 | Estado en la cabecera | `h1` |
| Título de sección | 14 px | 600 | 1,4 | «Sitios en pausa» | `h2` |
| Cuerpo / control | 14 px | 400 | 1,4 | Etiquetas, botones, campos | `body` |
| Dato de lista | 13 px | 400 | 1,4 | Filas del registro | `li.entry` |
| Secundario | 12 px | 400 | 1,4 | Descripciones, host, ayudas, nav | `small`, `p`, `#host` |
| Etiqueta de cifra | 12 px | 400, mayúsculas, `letter-spacing: .04em` | 1,4 | «BLOQUEADOS HOY» | `.today` |

**Mínimo absoluto: 12 px.** Nada por debajo.

## Jerarquía

1. **Peso y tamaño, no color**, definen la jerarquía. El color solo refuerza (`--soft` para lo secundario).
2. Máximo **3 niveles** visibles en una pantalla: cifra/título → etiqueta → descripción.
3. Una sola cifra hero por pantalla.

## Reglas

- **Números tabulares siempre** que cambien o se alineen: `font-variant-numeric: tabular-nums`.
- **Sin cursiva ni subrayado decorativo.** El subrayado queda para los enlaces.
- **Sin negrita en párrafos.** Peso 600 solo en títulos, pestaña seleccionada y encabezados de día.
- **Mayúsculas por CSS** (`text-transform`) y solo en la etiqueta de cifra; nunca teclear el texto en mayúsculas.
- **Texto que puede desbordar** (dominios, URLs): `overflow-wrap: anywhere` o `text-overflow: ellipsis` con `white-space: nowrap` en filas de una línea.
- **Tamaños en px** dentro del popup (ventana fija de 300 px); en la web, `rem`.
- Compatibilidad con zoom del navegador al 200 % sin perder información.

## Web pública

`font: 16px/1.6 system-ui, sans-serif`, `h1` 2rem. Mismo principio: fuente del sistema.
