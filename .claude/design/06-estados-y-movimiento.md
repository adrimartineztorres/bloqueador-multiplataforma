# 06 · Estados, interacción y movimiento

## Estados de un control interactivo

| Estado | Tratamiento |
|---|---|
| Reposo | Borde `--control`, fondo `--bg` |
| Hover | Sin cambio de color obligatorio; el cursor es `pointer`. Si se añade, solo un cambio sutil de fondo hacia `--card` |
| Foco de teclado | `:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }`. **Nunca** `outline: none` sin sustituto |
| Activo / pulsado | Sin animación de rebote; el cambio es inmediato |
| Seleccionado / activado | Interruptor: `--fill`. Pestaña: subrayado `--accent` + peso 600 |
| Deshabilitado | Borde discontinuo, fondo `--card`, texto `--soft`, `cursor: default`. Con motivo visible |
| Cargando | Texto: «Comprobando…» (con puntos suspensivos reales `…`). Sin spinners |
| Vacío | Fila `li.empty` con texto |
| Error | Texto claro + qué hacer. Sin rojo como único indicador |

## Estados del escudo (estado global de la extensión)

`on` · `paused` (sitio en pausa) · `off` (funciones apagadas) · `none` (página donde no actúa). Cambian relleno **y** símbolo ([01](01-identidad-y-voz.md)). El título `h1` (`aria-live="polite"`) los anuncia con texto.

## Interacciones

- **Todo es operable con teclado**, en orden visual: Tab recorre, Espacio activa interruptores, Enter activa botones, flechas cambian de pestaña.
- **Foco gestionado** al cambiar de vista: «Registro y ajustes» mueve el foco a la nueva vista; «← Volver» lo devuelve al botón que la abrió (`aria-expanded` actualizado).
- **Cambios inmediatos**, sin diálogos de confirmación, salvo acciones destructivas (borrar registro): confirmar sin `alert()`, con un segundo paso en la propia interfaz.
- **Nada se mueve solo.** Sin carruseles, autoplay ni cierres temporizados de avisos importantes. Los avisos de «Deshacer» en patrocinios son la excepción, con tiempo suficiente y controlables.
- **Sin sonidos ni vibración.**

## Movimiento

| Cuándo | Qué | Duración | Curva |
|---|---|---|---|
| Interruptor | Desplazamiento del pulgar (`transform`) | 0,15 s | por defecto (`ease`) |
| Todo lo demás | Sin animación | — | — |

Reglas:

1. El movimiento **confirma un cambio**; nunca decora ni llama la atención.
2. Solo `transform` y `opacity`; nunca `width`, `height` o `top/left`.
3. Máximo 0,2 s. Sin rebotes ni elasticidad.
4. **Obligatorio** respetar `@media (prefers-reduced-motion: reduce) { … transition: none; }` en cualquier transición nueva.
5. Sin efectos de brillo, desenfoque, partículas ni parallax.

## Efectos visuales

Ninguno. Ni sombras, ni degradados, ni cristal translúcido, ni desenfoque de fondo (ver [04](04-espaciado-y-jerarquia.md)). La identidad se sostiene con color, forma del escudo y tipografía, no con efectos.
