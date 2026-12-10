# Especificación Técnica: Extensión Bloqueadora Multi-Plataforma (Manifest V3)

## 1. Objetivo del Proyecto

Desarrollar una extensión para Google Chrome (con posibilidad de adaptación a otros navegadores Chromium y Firefox) utilizando **Manifest V3**, preparada para pruebas locales y futura publicación en la **Chrome Web Store**. La extensión debe cumplir con las siguientes funciones manteniendo un **uso óptimo de recursos (cero lag, bajo consumo de CPU/RAM y sin fugas de memoria)**:

1. **Bloqueo general:** Bloquear anuncios, spam y rastreadores a nivel de red.
2. **YouTube:** Detectar e ignorar/saltar anuncios integrados en los vídeos sin interrumpir la reproducción normal ni romper el reproductor.
3. **Twitch:** Bloquear anuncios integrados en el stream (SSAI) en segundo plano, evitando congelamientos, pantallas negras o caída de FPS durante la visualización.

## 2. Arquitectura y Restricciones Técnicas (Cero Lag)

### A. Bloqueo de Red (Anuncios, Spam y Rastreadores)

* **Tecnología:** `declarativeNetRequest` (API nativa de Manifest V3).
* **Regla de rendimiento:** Todo el bloqueo de dominios de publicidad, telemetría, rastreadores y spam debe definirse en archivos de reglas estáticas (`rules.json`) procesadas nativamente por el motor del navegador en C++, evitando el uso de listeners en JavaScript que consuman CPU en segundo plano.

### B. Módulo YouTube (Inyección en `MAIN` world + DOM ligero)

YouTube inyecta la publicidad dentro de las respuestas JSON de su API interna y en el propio flujo del reproductor.

* **Nivel 1 (Intercepción de API):** Inyectar un script en el contexto `MAIN` de la página en `document_start` para interceptar `window.fetch` y `XMLHttpRequest` (o los objetos iniciales `ytInitialPlayerResponse`), eliminando las claves relacionadas con anuncios (`adPlacements`, `playerAds`, `adSlots`) antes de que el reproductor las procese.
* **Nivel 2 (Fallback en reproductor):** Implementar un `MutationObserver` ligero y optimizado:
  * **Alcance estricto:** Observar únicamente el contenedor del reproductor (`#movie_player`), nunca `document.body` completo, para evitar sobrecargar la CPU.
  * **Acción:** Si un anuncio logra iniciarse, silenciar el vídeo temporalmente, acelerar o forzar el salto al final del segmento y hacer clic automático en el botón de saltar anuncio, restaurando el estado original (volumen/velocidad) inmediatamente después.

### C. Módulo Twitch (Intercepción de Manifiestos HLS en Segundo Plano)

Twitch utiliza *Server-Side Ad Insertion* (SSAI), incrustando los anuncios directamente en la lista de reproducción `.m3u8`. Bloquear la URL directamente congela el stream.

* **Estrategia sin lag:** Interceptar las peticiones `fetch` de los manifiestos `.m3u8` desde el contexto `MAIN` en `document_start` (y/o delegando el procesamiento pesado a un **Web Worker** para no bloquear el hilo principal de la UI ni causar *stuttering* en el vídeo).
* **Manejo de segmentos:** Al detectar etiquetas de anuncio en el manifiesto (ej. `stitched-ad` o metadatos de publicidad de Twitch):
  * Solicitar en segundo plano un flujo alternativo/limpio o filtrar los segmentos de anuncio manteniendo el búfer del reproductor activo.
  * Evitar bucles infinitos de reintentos que saturen la red o la CPU.

## 3. Control de Recursos y Cumplimiento Chrome Web Store

Para asegurar que la extensión sea aprobada por Google y funcione fluida en sesiones largas:

1. **Cero código remoto:** Todo el JavaScript, CSS y listas de reglas (`rules.json`) deben ir empaquetados localmente dentro de la extensión. Prohibido usar `eval()`, `new Function()` o cargar scripts externos.
2. **Permisos mínimos (Principio de menor privilegio):** Solicitar únicamente `declarativeNetRequest`, `scripting`, `storage` y los `host_permissions` estrictamente necesarios (`*://*.youtube.com/*`, `*://*.twitch.tv/*`, etc.).
3. **Prevención de fugas de memoria (*Memory Leaks*):**
   * Desconectar observadores (`observer.disconnect()`) al cambiar de vídeo o destruir componentes.
   * No almacenar grandes arrays o historiales infinitos en el `background.js` (Service Worker), ya que MV3 lo suspende tras periodos de inactividad.

## 4. Estructura de Archivos Requerida

Por favor, genera el proyecto siguiendo esta estructura modular:

```text
extension-bloqueadora/
├── manifest.json              # Configuración Manifest V3, permisos y declaración de scripts
├── rules.json                 # Reglas declarativeNetRequest para trackers, spam y ads comunes
├── background.js              # Service Worker mínimo (gestión de estado, estadísticas o toggles)
├── content/
│   ├── youtube-injector.js    # Script en MAIN world para limpiar respuestas y auto-skip en YT
│   └── twitch-injector.js     # Script en MAIN world para intercepción HLS (.m3u8) sin lag
└── popup/
    ├── popup.html             # Interfaz minimalista (activar/desactivar por módulo)
    ├── popup.css              # Estilos limpios
    └── popup.js               # Lógica de estado conectada a chrome.storage.local
```

## 5. Instrucciones de Entrega para el Desarrollo

1. **Código completo y funcional:** No dejes funciones vacías ni comentarios `// TODO`.
2. **Manifest V3 estricto:** Usa `"world": "MAIN"` y `"run_at": "document_start"` en el `manifest.json` (o mediante `chrome.scripting.registerContentScripts`) para los scripts de YouTube y Twitch.
3. **Gestión de errores:** Incluye bloques `try/catch` en las intercepciones de `fetch`/JSON para garantizar que, si YouTube o Twitch cambian su estructura, la página siga funcionando con normalidad sin romperse.
4. **Paso a paso:** Empieza generando el `manifest.json`, el `rules.json` base y el `background.js`, y luego implementa cada módulo (`youtube-injector.js`, `twitch-injector.js` y el `popup`) explicando brevemente cómo cargarla en `chrome://extensions/` para probarla.