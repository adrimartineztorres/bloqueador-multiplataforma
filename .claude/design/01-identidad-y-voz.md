# 01 · Identidad y voz

## Carácter

Una herramienta **discreta, fiable y clara**: trabaja en segundo plano y, cuando se abre, dice con pocas palabras qué está haciendo. No presume, no insiste, no adorna.

## Nombre

- Producto: **Bloqueador Multi-Plataforma** (README, web, Release).
- En el navegador (título del popup): **Bloqueador**.
- No se añaden sufijos, lemas ni variantes («Pro», «Ultra»…).

## El escudo (único elemento de marca gráfico)

Fuente: SVG inline en `popup/popup.html`, `viewBox="0 0 128 128"`.

- Silueta: escudo con el borde superior inclinado.
- Interior: **un símbolo de estado** trazado en blanco, redondeado, grosor 13 sobre 128.

| Estado (`data-state`) | Relleno | Símbolo |
|---|---|---|
| `on` | `--fill` (violeta) | Marca de verificación |
| `paused` | `--control` (gris) | Dos barras verticales |
| `off`, `none` | `--control` (gris) | Raya horizontal |

Reglas:

- Tamaño en el popup: **36 × 36 px**. Nunca por debajo de 16 px (los iconos del navegador `icons/icon16|48|128.png` son la versión rasterizada).
- El estado se lee por la **forma del símbolo**, no solo por el color.
- No se le añaden sombras, degradados, contornos ni textos.
- Se regenera con `herramientas/generar-iconos.js`; no se retocan los PNG a mano.
- Aparece **solo** en la cabecera del popup y como icono de la extensión. Prohibido en overlays sobre otras webs, listas o estados vacíos.

## Voz

| Rasgo | Sí | No |
|---|---|---|
| Directa | «Pausar en este sitio» | «Haz clic aquí para pausar temporalmente el funcionamiento» |
| Cercana | Tuteo: «Las borra aunque aceptes» | «Usted puede…» |
| Concreta | «Bloquea publicidad y rastreadores» | «Protección avanzada de última generación» |
| Serena | «Cambios sin aplicar» | «¡Atención! ¡Recarga ya!» |

Reglas de redacción:

1. **Español de España**, tuteo, minúscula tras el primer término (`Saltar patrocinios`, no `Saltar Patrocinios`).
2. Botones: **verbo en infinitivo** + objeto («Recargar pestaña», «Borrar»). Máximo 3 palabras si caben.
3. Interruptores: **sustantivo o infinitivo** como etiqueta + descripción opcional en una línea de 12 px.
4. Estados vacíos: dicen qué pasa y, si procede, qué hacer. Sin disculpas ni humor.
5. Errores: qué ha fallado + qué puede hacer la persona. Sin códigos internos a la vista.
6. Cifras: separador de miles local (`toLocaleString('es-ES')`), números tabulares.
7. Sin signos de exclamación, sin emoji, sin mayúsculas sostenidas (la única excepción es la etiqueta «BLOQUEADOS HOY», ver [03](03-tipografia.md)).
8. Los textos de accesibilidad (`aria-label`) también en español y descriptivos.

## Fuera de la extensión

La web (`web/`) y los README pueden usar un tono algo más explicativo y emoji de apoyo en la documentación de GitHub, pero **nunca dentro de la interfaz de la extensión**. Ver [07](07-patrones-de-pantalla.md) para la web.
