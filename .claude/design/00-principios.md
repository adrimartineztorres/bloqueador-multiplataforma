# 00 · Principios

Adaptación de los principios de marca de Apple (HIG › Branding) a una extensión de navegador pequeña y utilitaria. Cada principio acaba en una regla comprobable.

| # | Principio de Apple | Cómo se aplica aquí | Regla comprobable |
|---|---|---|---|
| 1 | Voz y tono propios en todo el texto visible | Frases cortas, tuteo, verbos de acción, sin jerga técnica | Ver [01](01-identidad-y-voz.md). Ningún texto con «!» ni emoji en la extensión |
| 2 | Color de marca con moderación: abruma y diluye su impacto | El violeta marca lo accionable y lo importante, nada más | Como máximo **un** elemento de relleno violeta por pantalla (el botón principal) |
| 3 | Color en la capa de contenido, no en todos los controles | Las categorías (red, vídeo, patrocinio) se distinguen con tintes suaves de fila, no con controles de colores | Los controles son neutros (`--control`), salvo su estado activo |
| 4 | Tipografía propia solo si es legible y accesible | Se usa la fuente del sistema: lectura óptima a 12 px, respeta zoom y ajustes del usuario | `font: ... system-ui, sans-serif`. Sin `@font-face` |
| 5 | Componentes familiares | Botón, interruptor, pestañas, lista y campo de búsqueda se comportan como en el sistema operativo | Ver [05](05-componentes.md). Prohibido reinventar un componente que ya exista |
| 6 | La marca cede ante el contenido | El espacio es para cifras, estados y controles, no para decorar | El escudo aparece **una vez**, en la cabecera del popup |
| 7 | Patrones estándar, ubicaciones esperadas | Cabecera arriba, acción principal debajo de las cifras, ajustes detrás de «Registro y ajustes», «← Volver» arriba a la izquierda | Ver [07](07-patrones-de-pantalla.md) |
| 8 | Sin logotipo por todas partes | Los avisos que se inyectan en YouTube o Twitch son neutros y no llevan marca | Ningún overlay con escudo ni nombre |
| 9 | La pantalla de lanzamiento no es publicidad | No hay splash ni onboarding bloqueante: la extensión funciona nada más instalarla | No añadir pantallas de bienvenida modales |
| 10 | Respetar las marcas ajenas | No usar nombres ni logotipos de YouTube, Twitch, Google, Apple o SponsorBlock como identidad propia | Ver `AVISOS-LEGALES.md` |

## Cómo decidir ante la duda

1. ¿Ayuda a la persona a ver el estado o a actuar? Si no, sobra.
2. ¿Ya existe un componente que lo resuelve? Úsalo.
3. ¿Haría falta un color nuevo? Casi seguro que no: usa un token existente o un neutro.
4. ¿Se entiende sin color, sin animación y con zoom al 200 %? Si no, no está terminado.
