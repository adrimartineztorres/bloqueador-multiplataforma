# 07 · Patrones de pantalla

Plantillas para cada tipo de superficie. Un diseño nuevo debe encajar en una de ellas o añadir una aquí.

## A. Popup de la extensión (300 px)

```
┌──────────────────────────────┐
│ [escudo] Estado (h1)         │  Identidad y estado
│          dominio.com         │
│ ┌────────────┐ ┌───────────┐ │
│ │ 12         │ │ 3.402     │ │  Dato (2 cifras)
│ │ en esta p. │ │ en total  │ │
│ └────────────┘ └───────────┘ │
│ [   Pausar en este sitio   ] │  Acción principal (única)
│ Anuncios y avisos       (●)  │
│ Cookies de rastreo      (●)  │  Interruptores
│ YouTube                 (●)  │
│ ┌──────────────────────────┐ │
│ │ Cambios sin aplicar [↻]  │ │  Aviso (solo si procede)
│ └──────────────────────────┘ │
│ [Estadísticas][Registro y …] │  Navegación secundaria
└──────────────────────────────┘
```

Mientras no se haya respondido, la tarjeta de consentimiento ([05](05-componentes.md)) va bajo la acción principal y antes de los interruptores.

Reglas: orden fijo de arriba abajo (ver [04](04-espaciado-y-jerarquia.md)); una sola acción principal; los ajustes extensos van a la vista secundaria, no al popup principal.

## B. Vista secundaria (Registro y ajustes)

```
┌──────────────────────────────┐
│ ← Volver                     │  Enlace de vuelta, arriba izquierda
│ [ Registro ][ Ajustes ]      │  Pestañas (2)
│        BLOQUEADOS HOY        │
│            1.284             │  Cifra hero
│ [Todo ▾][ Buscar…  ][Borrar] │  Controles
│ ── lunes ─────────────────── │
│ 10:42  doubleclick.net   3   │  Filas con tinte
└──────────────────────────────┘
```

Reglas: «← Volver» es siempre el primer elemento enfocable; el `h1` real de la vista va oculto visualmente (`.screen`) para lectores de pantalla.

## C. Panel lateral / en página (`panel/`)

Superficie con alto flexible (`min-height: 100vh`), `padding 14px 16px`, cifras en cuadrícula de 2 con borde sutil (`rgb(128 128 128 / 30%)`) para adaptarse automáticamente a claro/oscuro, cifra violeta de 26 px. Mismas reglas de color, tipografía y jerarquía que el popup.

## D. Overlay inyectado en YouTube o Twitch

- Caja neutra oscura, esquina del reproductor, **sin marca**.
- Texto en una o dos líneas, una acción como máximo («Deshacer»), cerrable.
- No tapa los controles del reproductor ni el contenido. No roba el foco.
- Nunca usa el violeta ni el escudo. Ver [02](02-color.md).

## E. Página web pública (`web/`, GitHub Pages)

Una página, ancho máximo ~760 px, mismos tokens de color y fuente del sistema.

Orden: título → subtítulo (una frase) → botón de descarga → cifras (visitas, descargas, versión) → instalación (lista numerada) → qué hace (lista) → pie con nota de privacidad.

Reglas:

1. **Un solo botón principal**: «Descargar última versión», color `--fill`.
2. Cifras en tarjetas `--card`, sin imágenes ni capturas decorativas. Si se añaden capturas, son reales, con `alt` descriptivo.
3. Sin carruseles, vídeos de fondo, cabeceras gigantes ni lemas de marketing.
4. Soporta claro y oscuro con `prefers-color-scheme`.
5. El contenido (qué hace, cómo se instala) pesa más que la marca: sin logotipo repetido.

## F. README del perfil y de repositorios

Insignias en un mismo estilo (`for-the-badge`) y con colores del sistema: violeta `6d28d9` para el producto. Sin tarjetas de estadísticas ni contadores de visitas del perfil.

## G. Estado vacío / error

Texto en `--soft`, una frase que dice qué ocurre y, si procede, un único botón estándar con la acción. Sin ilustraciones ni emoji.

## Si necesitas una pantalla que no está aquí

1. Elige la plantilla más cercana.
2. Compón solo con componentes de [05](05-componentes.md).
3. Documenta la nueva plantilla en este archivo, con su esquema.
