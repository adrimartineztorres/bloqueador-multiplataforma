# Bloqueador Multi-Plataforma (Manifest V3)

[![Tests](https://github.com/adrimartineztorres/bloqueador-multiplataforma/actions/workflows/tests.yml/badge.svg)](https://github.com/adrimartineztorres/bloqueador-multiplataforma/actions/workflows/tests.yml)

La extensión está en `extension/`. Requiere Chrome 118 o superior (o un navegador Chromium equivalente).

## Cargarla en Chrome

1. Abre `chrome://extensions/`.
2. Activa **Modo de desarrollador** (arriba a la derecha).
3. Pulsa **Cargar descomprimida** y elige la carpeta `extension`.
4. Recarga las pestañas de YouTube y Twitch que ya estuvieran abiertas.

Tras modificar el código, pulsa el botón de recargar en la tarjeta de la extensión y recarga la pestaña.

## Otros navegadores

La misma carpeta funciona en otros navegadores Chromium de ordenador. La 1.11.1 se probó en Windows con Edge 159, Brave 1.101 y Opera 142: carga, bloqueo por reglas, ocultación, borrado de cookies y panel. No se probaron vídeos reales de YouTube o Twitch.

Para cargarla descomprimida, sigue los mismos pasos en `edge://extensions`, `brave://extensions` u `opera://extensions`.

Para **Firefox** (140 o superior; 142 en Android) hay un zip propio: `node tools/package.js --firefox`. Lleva los mismos archivos con otro manifiesto. En Firefox no se muestran las cifras de anuncios y rastreadores bloqueados, y en Android las estadísticas se abren en una pestaña. Todavía no está publicada en addons.mozilla.org, y la versión estable de Firefox solo instala extensiones firmadas.

## Consentimiento de datos

La primera vez, la ventana del icono pregunta. Hasta que pulses «Aceptar» no hay registro ni estadísticas, no se borran cookies y no se consulta SponsorBlock; el bloqueo funciona igual. La política publicada está en `web/privacy.html`.

## Cómo funciona

| Módulo | Archivo | Técnica |
|---|---|---|
| Red | `rules.json` | Reglas estáticas `declarativeNetRequest`; las evalúa el navegador. El icono muestra cuántas peticiones se bloquean. |
| YouTube | `content/youtube-injector.js` | Quita las claves de anuncios de las respuestas; si un anuncio empieza igualmente, lo silencia, lo salta y restaura volumen y velocidad. |
| Patrocinios | `content/sponsor-*.js` | Activado por defecto. Ver más abajo. |
| Twitch | `content/twitch-injector.js` | Intercepta los `.m3u8` dentro del Web Worker del reproductor. Con anuncios, pide un flujo alternativo limpio; si no lo hay, filtra los segmentos de anuncio. |

Los scripts de YouTube y Twitch se registran desde `background.js` con `world: "MAIN"` y `runAt: "document_start"`, para que cada interruptor del popup los active o desactive de verdad.

## Patrocinios (SponsorBlock)

Viene activado: se puede apagar en el popup con **Saltar patrocinios** (recarga la pestaña de YouTube para que surta efecto). Usa la base de datos de [SponsorBlock](https://sponsor.ajay.app/) (CC BY-NC-SA 4.0: uso no comercial y con atribución). El cliente es propio; no se ha copiado código ni iconos de su extensión (GPL-3.0).

- **Categorías:** 8, cada una en «Saltar sin preguntar», «Preguntar antes» o «No saltar». De inicio, las ocho saltan sin preguntar.
- **En el reproductor:** botón de doble flecha en los controles de la derecha, tramos en color sobre la barra y aviso con «Deshacer» y voto.
- **Aportar:** abre el botón, pulsa «Marcar inicio» y «Marcar fin», elige categoría, «Enviar» y confirma. Es **público**. Lee antes sus [normas](https://wiki.sponsor.ajay.app/w/Guidelines): los envíos erróneos pueden hacer que bloqueen tu identificador.
- **Privacidad:** para consultar se envían 4 caracteres del hash del vídeo. Al votar o enviar van el vídeo y un identificador aleatorio guardado en tu navegador (se pierde si desinstalas).
- **Vídeos incrustados con lista:** si el vídeo incrustado lleva lista de reproducción (parámetro `list`, o `playlist` con otros vídeos), no se consultan ni se saltan patrocinios, porque no se sabe qué vídeo suena. Un `playlist` con el mismo vídeo (bucle) sí funciona.
- **No incluye:** silenciar tramos, capítulos, «momento destacado», etiquetas de vídeo entero, lista blanca de canales, estadísticas ni nombre de usuario.

## Avisos de cookies

Con **Avisos de cookies** (encendido de inicio) se ocultan con CSS los banners de consentimiento que reconoce la [Easylist Cookie List](https://easylist.to/) (CC BY 3.0, ver `rules/NOTICE.txt`): selectores genéricos en `cosmetic/banners.css` (solo en el marco principal) y propios de cada sitio en `cosmetic/banner-sites.json`, que se leen bajo demanda. Tiene su propio interruptor y funciona aunque apagues el bloqueo de anuncios; en un sitio en pausa no actúa.

- **Solo oculta:** no pulsa «Rechazar» ni guarda tu respuesta. Sin tocar nada, la web no recibe consentimiento.
- **No cubre los «muros de cookies» de pago** (`Aceptar y leer gratis` o `Suscribirme`) que usan, por ejemplo, El País, El Mundo o Xataka: esa lista no los oculta a propósito, porque la página queda inservible. Comprobado en Chrome 158.
- Comprobado: con una página local, el selector genérico se oculta con el interruptor encendido y no con él apagado; el contenido normal no se toca. En Marca, con y sin el interruptor, la memoria fue la misma (930 y 929 MB en 11 procesos).

## Avisos antibloqueo

**YouTube:** además de quitar los anuncios, se quita el mensaje «los bloqueadores de anuncios no están permitidos» (`enforcementMessageViewModel`) de las respuestas del reproductor. Si aun así llega a pintarse, se elimina el diálogo, se libera el scroll y se reanuda el vídeo que pausó. No se puede garantizar que YouTube no te detecte: es una carrera continua. Comprobado en Chrome 158 simulando el diálogo; el mensaje real no he podido provocarlo.

**Resto de webs:**

Se bloquea el sistema de mensajes de Google (`fundingchoicesmessages.google.com`) en todas las webs, con el interruptor **Anuncios y avisos**. Algunas webs usan ese sistema también para su aviso de cookies, que tampoco saldrá. Los avisos hechos con otro sistema no quedan cubiertos.

## Privacidad en las direcciones y las cabeceras

Con «Anuncios y avisos» activado (y salvo en los sitios en pausa):

- **Enlaces limpios:** al abrir una página se quitan de la dirección los parámetros de rastreo (`utm_*`, `fbclid`, `gclid`, `msclkid`…). La lista está en `background.js` (`TRACKING_PARAMS`).
- **«No me rastrees»:** las peticiones llevan la cabecera `Sec-GPC: 1` (Global Privacy Control), salvo las que cubre una de las 1 365 excepciones de EasyList: ahí Chrome da prioridad a la excepción (según la documentación de la API; no lo he probado). Lo mismo pasa con la limpieza de parámetros.
- **Permitir en esta página:** junto a cada dominio bloqueado del panel hay un botón «Permitir» que lo deja pasar solo en ese sitio y recarga la pestaña; los permitidos salen arriba con «Quitar». Máximo 100. No se puede permitir una fila «patrón: …».

Comprobado en Chrome 158 real: los parámetros se quitan, un servidor local recibe `Sec-GPC: 1`, las direcciones sin parámetros no entran en bucle y el permiso solo afecta al sitio elegido. Los parámetros no se quitan con una expresión regular porque la lista no cabe en los 2 KB que Chrome admite y rechazaría todas las reglas dinámicas, la pausa incluida.

## Aviso de versión nueva

Solo si la extensión está **cargada descomprimida** (por ejemplo, bajada de GitHub): como mucho una vez al día consulta la última versión publicada en [Releases](https://github.com/adrimartineztorres/bloqueador-multiplataforma/releases) y, si es mayor, el popup muestra «Hay una versión nueva» con el enlace. La consulta es una petición pública a `api.github.com` sin enviar ningún dato tuyo (GitHub ve tu dirección IP, como en cualquier petición). Instalada desde la Chrome Web Store no consulta nada: Chrome la actualiza solo. El código está en `update-check.js`.

## Cookies de rastreo

Con **Borrar cookies de rastreo** (encendido de inicio), las cookies de publicidad y analítica conocidas (lista en `cookies.js`) se borran en cuanto se crean, también si pulsas «Aceptar» en el aviso. No cierra tu sesión ni cambia tu respuesta al aviso.

Esto no te hace anónimo: la web puede seguir viendo tu IP y lo que visitas en ella. Tampoco se borran las cookies que no están en la lista ni lo que la web guarde en `localStorage` (otro almacén del navegador).

## Listas de bloqueo

Además de `rules.json`, incluye [EasyList y EasyPrivacy](https://easylist.to/) (CC BY-SA 3.0, ver `rules/NOTICE.txt`; `cookies.txt` sale de `https://secure.fanboy.co.nz/fanboy-cookiemonster.txt`) y oculta los huecos de anuncios en las páginas. Para esto último pide acceso a todas las webs. Para actualizarlas, descarga `easylist.txt` y `easyprivacy.txt` en una carpeta y ejecuta:

```
node tools/convert-lists.js <carpeta con easylist.txt, easyprivacy.txt y cookies.txt>
```

Sin carpeta muestra cómo usarlo. Si falta una lista o no es válida, avisa y no cambia ningún archivo.

## La ventana del icono

Muestra el sitio actual, lo bloqueado **en esta página** (el mismo número que el icono) y **en total** (desde la última puesta a cero; solo con la extensión cargada descomprimida). Son peticiones de anuncios y rastreadores bloqueadas por la red. **Pausar en este sitio** deja pasar todo en ese dominio y sus subdominios, y recarga la pestaña. Arriba dice el estado (Protegido, En pausa, Desactivado), debajo están los interruptores y **Registro y ajustes** abre otra pantalla con dos pestañas: el registro (por días, con búsqueda y filtros) y los ajustes (sitios en pausa con «Reanudar» y categorías de patrocinios). La ventana sigue WCAG 2.2 AA en contraste y teclado, y respeta el modo oscuro, el alto contraste y el movimiento reducido.

## Estadísticas en vivo

En la ventana del icono, **Estadísticas** abre un panel lateral que se queda abierto mientras navegas: anuncios y rastreadores bloqueados por la red, actuaciones en YouTube y Twitch, patrocinios saltados y los 10 dominios más bloqueados. **Poner a cero** reinicia los totales. Anuncios, rastreadores y dominios, igual que en el registro, solo se cuentan con la extensión cargada descomprimida. Las cifras de YouTube y Twitch son veces que actuó, no número de anuncios.

### En esta página

Arriba del panel lateral, **En esta página** muestra el sitio de la pestaña activa y dos listas con scroll propio, que se actualizan solas y siguen a la pestaña que mires:

- **Scripts y peticiones bloqueados:** dominio y número de veces. Con la extensión cargada descomprimida sale también el tipo (script, imagen…). Instalada desde la tienda, Chrome solo dice qué regla saltó: el dominio se deduce de la regla, no hay tipo fiable y las reglas sin dominio salen con el trozo de dirección que bloquean, por ejemplo «patrón: /pixelcounter.». Hay 15 reglas por lista que agrupan de 2 a decenas de miles de dominios (la 1266 de anuncios tiene 48 762): Chrome no dice cuál saltó, así que salen como «grupo de N dominios» y no tienen botón «Permitir». Medido: de las reglas de anuncios y privacidad, entre el 62 % y el 65 % dan un dominio; el resto son trozos de dirección o grupos. Comprobado en un Chrome real simulando la versión de la tienda: en Marca, 10 coincidencias salieron como 7 entradas, dos de ellas «patrón: …». Además Chrome limita esa consulta a 20 cada 10 minutos (comprobado): el panel pregunta cada 35 s, así que esta lista va con retraso; si Chrome la rechaza, deja de preguntar, lo avisa y reintenta a los 5 minutos.
- **Cookies borradas:** nombre y dominio, nunca el valor. Solo salen las que reconoce `cookies.js`. Una cookie de un tercero se atribuye a una página si su dominio coincide con el sitio o con algo bloqueado en ella; si no, se borra igual pero no sale en ninguna lista. El barrido de las cookies que ya existían se hace al arrancar y cada vez que cambia un ajuste, una pausa o un permiso, y no se anota.

Los datos van en `chrome.storage.session`: no hay historial, se reinician al navegar a otra dirección (una recarga con la misma dirección no los reinicia), se borran al cerrar la pestaña o el navegador y solo guardan dominios, nunca direcciones. Los totales de antes están debajo, plegados en **Totales**.

## Registro

El popup muestra las últimas 200 anotaciones: anuncios de YouTube y Twitch, patrocinios saltados y dominios bloqueados. Los dominios solo se anotan con la extensión cargada descomprimida (Chrome no ofrece ese detalle a las extensiones instaladas desde la tienda). Requiere el permiso `declarativeNetRequestFeedback`, que Chrome describe como acceso al historial de navegación. Ese permiso también da la cifra **en esta página** de la ventana del icono: sin él dejaría de verse y habría que adaptar `popup/popup.js`.

## Acciones de GitHub

- **Tests** (`tests.yml`): se ejecutan los tests en cada subida y en cada Pull Request.
- **Listas** (`lists.yml`): cada lunes baja EasyList y EasyPrivacy y regenera las reglas. Si hay cambios y los tests pasan, sube la rama `listas/AAAA-MM-DD` (y abre la Pull Request si en *Settings → Actions → General* está activado «Allow GitHub Actions to create and approve pull requests»). No publica nada: tú revisas, fusionas y subes la versión. Se puede lanzar a mano desde la pestaña *Actions*.
- **Release** (`release.yml`): al subir una etiqueta `vX.Y.Z` que coincide con la versión del manifest, pasa los tests, genera el zip y publica la Release con él. Es la Release que lee el aviso de versión nueva. Ejemplo: `git tag v1.9.2 && git push origin v1.9.2`.

## Pruebas

Las pruebas y las herramientas de `tools/` necesitan Node 22.2 o superior (probado con Node 26).

```
node --test "tests/*.test.js"
```

## Límites conocidos

- **YouTube:** en vídeos con anuncios hay una espera antes de que arranquen. Medido en 4 vídeos sin sesión iniciada: 6–12 s abriendo el enlace y 10–26 s entrando con un clic desde la búsqueda. El anuncio no aparece. Al no reproducirse los anuncios, YouTube responde con una orden de espera (`backoff`) y retiene el vídeo aunque el navegador la ignore. Se probaron varios arreglos sin eliminarla. Si molesta más que los anuncios, desactiva el interruptor de YouTube en el popup.
- **Twitch:** si el manifiesto solo trae anuncios y no hay flujo alternativo, el anuncio se ve. Es deliberado: vaciar la lista congelaría el vídeo.
- **Twitch:** al pasar al flujo alternativo y volver puede haber un pequeño salto.
- **Twitch:** la espera del flujo limpio tiene un tope de unos 4 s; si vence, se recortan los anuncios de la lista original.
- **Patrocinios en vídeos incrustados:** si la web que incrusta el vídeo lo cambia por otro con la API del reproductor, sin cambiar la dirección, no está cubierto: se pueden aplicar los tramos del vídeo anterior.
- **Panel «En esta página» en la versión instalada:** la consulta de Chrome (20 cada 10 minutos) es común a toda la extensión, no a cada panel. Con el panel abierto en dos ventanas, o abriéndolo y cerrándolo varias veces, se pasa del límite y se queda 5 minutos con el aviso.
- **Incógnito:** si permites la extensión en incógnito, el registro y los totales guardan el sitio y la hora de los bloqueos de esas pestañas, sin límite de tiempo, como en las demás. Pulsa «Borrar» en el registro si no lo quieres.
- YouTube y Twitch cambian a menudo. Si algo cambia, el código deja pasar la respuesta original y habrá que actualizar claves, selectores o marcadores.
- Con EasyList y EasyPrivacy dentro, las listas solo se actualizan al regenerarlas (ver más abajo). Se omiten los filtros que Chrome no puede expresar: ventanas emergentes, expresiones regulares, sustituciones y selectores avanzados.

## Licencias

Ver [LEGAL-NOTICES.md](LEGAL-NOTICES.md): EasyList/EasyPrivacy (CC BY-SA 3.0), SponsorBlock (CC BY-NC-SA 4.0) y el código propio bajo licencia MIT ([LICENSE](LICENSE)).

## 🇬🇧 English

The extension lives in `extension/`. It requires Chrome 118 or later (or an equivalent Chromium browser). The extension's interface is in Spanish; button and switch names are quoted as they appear, with a translation.

### Loading it in Chrome

1. Open `chrome://extensions/`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick the `extension` folder.
4. Reload any YouTube and Twitch tabs that were already open.

After changing the code, click the reload button on the extension's card and reload the tab.

### Other browsers

The same folder works in other desktop Chromium browsers. Version 1.11.1 was tested on Windows with Edge 159, Brave 1.101 and Opera 142: loading, rule-based blocking, element hiding, cookie removal and the panel. Real YouTube or Twitch videos were not tested.

To load it unpacked, follow the same steps at `edge://extensions`, `brave://extensions` or `opera://extensions`.

For **Firefox** (140 or later; 142 on Android) there is a separate zip: `node tools/package.js --firefox`. It contains the same files with a different manifest. Firefox does not show the blocked ads and trackers figures, and on Android the statistics open in a tab. It is not published on addons.mozilla.org yet, and the stable version of Firefox only installs signed extensions.

### Data consent

The first time, the toolbar popup asks. Until you click «Aceptar» (Accept) there is no log or statistics, no cookies are deleted and SponsorBlock is not contacted; blocking works all the same. The published policy is in `web/privacy.html`.

### How it works

| Module | File | Technique |
|---|---|---|
| Network | `rules.json` | Static `declarativeNetRequest` rules, evaluated by the browser. The icon shows how many requests were blocked. |
| YouTube | `content/youtube-injector.js` | Removes the ad keys from the responses; if an ad starts anyway, it mutes it, skips it and restores volume and speed. |
| Sponsors | `content/sponsor-*.js` | On by default. See below. |
| Twitch | `content/twitch-injector.js` | Intercepts the `.m3u8` playlists inside the player's Web Worker. When there are ads, it asks for a clean alternative stream; if there is none, it filters out the ad segments. |

The YouTube and Twitch scripts are registered from `background.js` with `world: "MAIN"` and `runAt: "document_start"`, so that each switch in the popup really turns them on or off.

### Sponsors (SponsorBlock)

It is on by default and can be turned off in the popup with **Saltar patrocinios** (Skip sponsors); reload the YouTube tab for it to take effect. It uses the [SponsorBlock](https://sponsor.ajay.app/) database (CC BY-NC-SA 4.0: non-commercial use, with attribution). The client is our own; no code or icons were copied from their extension (GPL-3.0).

- **Categories:** 8, each set to «Saltar sin preguntar» (skip automatically), «Preguntar antes» (ask first) or «No saltar» (don't skip). By default all eight are skipped automatically.
- **In the player:** a double-arrow button in the right-hand controls, colored segments on the progress bar, and a notice with «Deshacer» (Undo) and voting.
- **Contributing:** open the button, click «Marcar inicio» (mark start) and «Marcar fin» (mark end), choose a category, «Enviar» (submit) and confirm. It is **public**. Read their [guidelines](https://wiki.sponsor.ajay.app/w/Guidelines) first: wrong submissions can get your ID blocked.
- **Privacy:** to look up segments, 4 characters of the video's hash are sent. When voting or submitting, the video and a random ID stored in your browser are sent (it is lost if you uninstall).
- **Embedded videos with a playlist:** if the embedded video carries a playlist (`list` parameter, or `playlist` with other videos), sponsors are neither looked up nor skipped, because there is no way to know which video is playing. A `playlist` with the same video (loop) does work.
- **Not included:** muting segments, chapters, «highlight», full-video labels, channel allowlist, statistics or username.

### Cookie banners

With **Avisos de cookies** (Cookie banners, on by default), the consent banners recognized by the [Easylist Cookie List](https://easylist.to/) (CC BY 3.0, see `rules/NOTICE.txt`) are hidden with CSS: generic selectors in `cosmetic/banners.css` (main frame only) and per-site ones in `cosmetic/banner-sites.json`, read on demand. It has its own switch and works even if you turn ad blocking off; it does nothing on a paused site.

- **It only hides:** it does not click «Reject» or save your answer. If you touch nothing, the site receives no consent.
- **Paid «cookie walls» are not covered** (`Accept and read for free` or `Subscribe`), such as those used by El País, El Mundo or Xataka: that list deliberately does not hide them, because the page would become unusable. Checked on Chrome 158.
- Checked: on a local page, the generic selector is hidden with the switch on and not with it off; normal content is left alone. On Marca, memory use was the same with and without the switch (930 and 929 MB across 11 processes).

### Anti-adblock notices

**YouTube:** besides removing ads, the «ad blockers are not allowed» message (`enforcementMessageViewModel`) is removed from the player responses. If it still gets drawn, the dialog is deleted, scrolling is restored and the video it paused is resumed. There is no guarantee that YouTube won't detect you: it is an ongoing race. Checked on Chrome 158 by simulating the dialog; I have not been able to trigger the real message.

**Other sites:**

Google's messaging system (`fundingchoicesmessages.google.com`) is blocked on all sites, with the **Anuncios y avisos** (Ads and notices) switch. Some sites also use that system for their cookie banner, which will not appear either. Notices built with other systems are not covered.

### Privacy in addresses and headers

With «Anuncios y avisos» on (and except on paused sites):

- **Clean links:** when a page is opened, tracking parameters are removed from the address (`utm_*`, `fbclid`, `gclid`, `msclkid`…). The list is in `background.js` (`TRACKING_PARAMS`).
- **«Do not track me»:** requests carry the `Sec-GPC: 1` header (Global Privacy Control), except those covered by one of EasyList's 1,365 exceptions: there Chrome gives the exception priority (according to the API documentation; I have not tested it). The same applies to parameter cleaning.
- **Allow on this page:** next to each blocked domain in the panel there is a «Permitir» (Allow) button that lets it through on that site only and reloads the tab; allowed ones are listed at the top with «Quitar» (Remove). Maximum 100. A «patrón: …» (pattern) row cannot be allowed.

Checked on a real Chrome 158: parameters are removed, a local server receives `Sec-GPC: 1`, addresses without parameters do not loop, and the permission only affects the chosen site. Parameters are not removed with a regular expression because the list does not fit in the 2 KB Chrome allows, and it would reject all the dynamic rules, pausing included.

### New version notice

Only if the extension is **loaded unpacked** (for example, downloaded from GitHub): at most once a day it checks the latest version published in [Releases](https://github.com/adrimartineztorres/bloqueador-multiplataforma/releases) and, if it is newer, the popup shows «Hay una versión nueva» (There is a new version) with the link. The check is a public request to `api.github.com` that sends none of your data (GitHub sees your IP address, as with any request). When installed from the Chrome Web Store it checks nothing: Chrome updates it automatically. The code is in `update-check.js`.

### Tracking cookies

With **Borrar cookies de rastreo** (Delete tracking cookies, on by default), known advertising and analytics cookies (list in `cookies.js`) are deleted as soon as they are created, even if you click «Accept» on the banner. It does not sign you out or change your answer to the banner.

This does not make you anonymous: the site can still see your IP address and what you visit on it. Cookies that are not on the list, and whatever the site stores in `localStorage` (another browser storage area), are not deleted either.

### Blocking lists

Besides `rules.json`, it includes [EasyList and EasyPrivacy](https://easylist.to/) (CC BY-SA 3.0, see `rules/NOTICE.txt`; `cookies.txt` comes from `https://secure.fanboy.co.nz/fanboy-cookiemonster.txt`) and hides the empty ad slots in pages. For the latter it asks for access to all sites. To update them, download `easylist.txt` and `easyprivacy.txt` into a folder and run:

```
node tools/convert-lists.js <folder with easylist.txt, easyprivacy.txt and cookies.txt>
```

Without a folder it shows how to use it. If a list is missing or invalid, it warns you and changes no files.

### The toolbar popup

It shows the current site, what has been blocked **on this page** (the same number as the icon) and **in total** (since the last reset; only with the extension loaded unpacked). These are ad and tracker requests blocked at network level. **Pausar en este sitio** (Pause on this site) lets everything through on that domain and its subdomains, and reloads the tab. The status is shown at the top (Protected, Paused, Off), the switches are below, and **Registro y ajustes** (Log and settings) opens another screen with two tabs: the log (by day, with search and filters) and the settings (paused sites with «Reanudar» (Resume), and sponsor categories). The popup follows WCAG 2.2 AA for contrast and keyboard use, and respects dark mode, high contrast and reduced motion.

### Live statistics

In the toolbar popup, **Estadísticas** (Statistics) opens a side panel that stays open while you browse: ads and trackers blocked at network level, actions taken on YouTube and Twitch, sponsors skipped and the 10 most blocked domains. **Poner a cero** (Reset) restarts the totals. Ads, trackers and domains, as in the log, are only counted with the extension loaded unpacked. The YouTube and Twitch figures are the number of times it acted, not the number of ads.

#### On this page

At the top of the side panel, **En esta página** (On this page) shows the active tab's site and two independently scrolling lists, which update on their own and follow the tab you are looking at:

- **Blocked scripts and requests:** domain and number of times. With the extension loaded unpacked, the type is shown too (script, image…). When installed from the store, Chrome only says which rule matched: the domain is inferred from the rule, there is no reliable type, and rules without a domain show the piece of address they block, for example «patrón: /pixelcounter.». There are 15 rules per list that group from 2 to tens of thousands of domains (ad rule 1266 has 48,762): Chrome does not say which one matched, so they show as «grupo de N dominios» (group of N domains) and have no «Permitir» button. Measured: of the ad and privacy rules, 62% to 65% yield a domain; the rest are pieces of addresses or groups. Checked on a real Chrome simulating the store version: on Marca, 10 matches showed as 7 entries, two of them «patrón: …». Chrome also limits that query to 20 every 10 minutes (verified): the panel asks every 35 s, so this list lags; if Chrome refuses, it stops asking, says so and retries after 5 minutes.
- **Deleted cookies:** name and domain, never the value. Only those recognized by `cookies.js` appear. A third-party cookie is attributed to a page if its domain matches the site or something blocked on it; otherwise it is deleted anyway but does not show in any list. The sweep of already existing cookies runs at startup and every time a setting, a pause or a permission changes, and is not recorded.

The data is kept in `chrome.storage.session`: there is no history, it resets when you navigate to another address (reloading the same address does not reset it), it is deleted when you close the tab or the browser, and it only stores domains, never addresses. The previous totals are below, folded under **Totales** (Totals).

### Log

The popup shows the last 200 entries: YouTube and Twitch ads, skipped sponsors and blocked domains. Domains are only recorded with the extension loaded unpacked (Chrome does not give that detail to extensions installed from the store). It requires the `declarativeNetRequestFeedback` permission, which Chrome describes as access to your browsing history. That permission also provides the **on this page** figure in the popup: without it, the figure would disappear and `popup/popup.js` would need adapting.

### GitHub Actions

- **Tests** (`tests.yml`): the tests run on every push and every Pull Request.
- **Lists** (`lists.yml`): every Monday it downloads EasyList and EasyPrivacy and regenerates the rules. If there are changes and the tests pass, it pushes the `listas/YYYY-MM-DD` branch (and opens the Pull Request if «Allow GitHub Actions to create and approve pull requests» is enabled in *Settings → Actions → General*). It publishes nothing: you review, merge and bump the version. It can be run manually from the *Actions* tab.
- **Release** (`release.yml`): when you push a `vX.Y.Z` tag matching the manifest version, it runs the tests, builds the zip and publishes the Release with it. That is the Release the new version notice reads. Example: `git tag v1.9.2 && git push origin v1.9.2`.

### Testing

The tests and the tools in `tools/` need Node 22.2 or later (tested with Node 26).

```
node --test "tests/*.test.js"
```

### Known limitations

- **YouTube:** on videos with ads there is a wait before they start. Measured on 4 videos while signed out: 6–12 s opening the link and 10–26 s clicking through from search. The ad does not appear. Since the ads are not played, YouTube answers with a wait order (`backoff`) and holds the video back even if the browser ignores it. Several fixes were tried without removing it. If it bothers you more than the ads, turn off the YouTube switch in the popup.
- **Twitch:** if the manifest contains only ads and there is no alternative stream, the ad is shown. This is deliberate: emptying the list would freeze the video.
- **Twitch:** there may be a small jump when switching to the alternative stream and back.
- **Twitch:** the wait for the clean stream is capped at about 4 s; if it runs out, the ads are cut from the original list.
- **Sponsors on embedded videos:** if the embedding site swaps the video using the player API without changing the address, this is not covered: the previous video's segments may be applied.
- **«En esta página» panel in the installed version:** Chrome's query limit (20 every 10 minutes) is shared by the whole extension, not per panel. With the panel open in two windows, or opened and closed several times, the limit is exceeded and the notice stays for 5 minutes.
- **Incognito:** if you allow the extension in incognito, the log and totals store the site and time of blocks in those tabs, with no time limit, as with any other. Click «Borrar» (Clear) in the log if you don't want that.
- YouTube and Twitch change often. If something changes, the code lets the original response through and keys, selectors or markers will need updating.
- With EasyList and EasyPrivacy bundled, the lists are only updated by regenerating them (see above). Filters that Chrome cannot express are omitted: pop-ups, regular expressions, replacements and advanced selectors.

### Licenses

See [LEGAL-NOTICES.md](LEGAL-NOTICES.md) (in Spanish): EasyList/EasyPrivacy (CC BY-SA 3.0), SponsorBlock (CC BY-NC-SA 4.0) and our own code under the MIT license ([LICENSE](LICENSE)).
