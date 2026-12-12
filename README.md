# Bloqueador Multi-Plataforma (Manifest V3)

[![Tests](https://github.com/adrimartineztorres/bloqueador-multiplataforma/actions/workflows/tests.yml/badge.svg)](https://github.com/adrimartineztorres/bloqueador-multiplataforma/actions/workflows/tests.yml)

La extensión está en `extension-bloqueadora/`. Requiere Chrome 118 o superior (o un navegador Chromium equivalente).

## Cargarla en Chrome

1. Abre `chrome://extensions/`.
2. Activa **Modo de desarrollador** (arriba a la derecha).
3. Pulsa **Cargar descomprimida** y elige la carpeta `extension-bloqueadora`.
4. Recarga las pestañas de YouTube y Twitch que ya estuvieran abiertas.

Tras modificar el código, pulsa el botón de recargar en la tarjeta de la extensión y recarga la pestaña.

## Consentimiento de datos

La primera vez, la ventana del icono pregunta. Hasta que pulses «Aceptar» no hay registro ni estadísticas, no se borran cookies y no se consulta SponsorBlock; el bloqueo funciona igual. La política publicada está en `web/privacidad.html`.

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

Con **Avisos de cookies** (encendido de inicio) se ocultan con CSS los banners de consentimiento que reconoce la [Easylist Cookie List](https://easylist.to/) (CC BY 3.0, ver `rules/AVISO.txt`): selectores genéricos en `cosmetic/avisos.css` (solo en el marco principal) y propios de cada sitio en `cosmetic/avisos-sitios.json`, que se leen bajo demanda. Tiene su propio interruptor y funciona aunque apagues el bloqueo de anuncios; en un sitio en pausa no actúa.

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

Solo si la extensión está **cargada descomprimida** (por ejemplo, bajada de GitHub): como mucho una vez al día consulta la última versión publicada en [Releases](https://github.com/adrimartineztorres/bloqueador-multiplataforma/releases) y, si es mayor, el popup muestra «Hay una versión nueva» con el enlace. La consulta es una petición pública a `api.github.com` sin enviar ningún dato tuyo (GitHub ve tu dirección IP, como en cualquier petición). Instalada desde la Chrome Web Store no consulta nada: Chrome la actualiza solo. El código está en `actualizar.js`.

## Cookies de rastreo

Con **Borrar cookies de rastreo** (encendido de inicio) las cookies de publicidad y analítica conocidas (lista en `cookies.js`) se borran nada más crearse, aunque pulses «Aceptar». No toca la sesión ni tu respuesta al aviso. La web guarda que aceptaste y puede seguir registrando tu IP y lo que lees; `localStorage` no se limpia.

## Listas de bloqueo

Además de `rules.json`, incluye [EasyList y EasyPrivacy](https://easylist.to/) (CC BY-SA 3.0, ver `rules/AVISO.txt`; `cookies.txt` sale de `https://secure.fanboy.co.nz/fanboy-cookiemonster.txt`) y oculta los huecos de anuncios en las páginas. Para esto último pide acceso a todas las webs. Para actualizarlas, descarga `easylist.txt` y `easyprivacy.txt` en una carpeta y ejecuta:

```
node herramientas/convertir-lista.js <carpeta con easylist.txt, easyprivacy.txt y cookies.txt>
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
- **Listas** (`listas.yml`): cada lunes baja EasyList y EasyPrivacy y regenera las reglas. Si hay cambios y los tests pasan, sube la rama `listas/AAAA-MM-DD` (y abre la Pull Request si en *Settings → Actions → General* está activado «Allow GitHub Actions to create and approve pull requests»). No publica nada: tú revisas, fusionas y subes la versión. Se puede lanzar a mano desde la pestaña *Actions*.
- **Release** (`release.yml`): al subir una etiqueta `vX.Y.Z` que coincide con la versión del manifest, pasa los tests, genera el zip y publica la Release con él. Es la Release que lee el aviso de versión nueva. Ejemplo: `git tag v1.9.2 && git push origin v1.9.2`.

## Pruebas

Las pruebas y las herramientas de `herramientas/` necesitan Node 22.2 o superior (probado con Node 26).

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

## Antes de publicar en la Chrome Web Store

- Regenerar `extension-bloqueadora.zip` justo antes de subirlo, con `node herramientas/empaquetar.js`. El zip actual puede no coincidir con la carpeta.
- Los borradores de descripción, justificación de permisos y declaración de privacidad están en `docs/chrome-web-store.md` (carpeta local, no está en el repositorio). Faltan las capturas y publicar la declaración en una dirección pública.
- Decidir si se mantiene `declarativeNetRequestFeedback`. No solo sirve al registro: también da la cifra **en esta página** (ver «Registro»).
- Justificar ante la revisión que en Twitch el código del worker de la propia página se copia detrás de la intercepción. No se usa `eval` ni se descarga código de terceros, pero un revisor puede preguntar.
- Los iconos (escudo con barra) se generan con `node herramientas/generar-iconos.js`.

Firefox no está adaptado: necesitaría `background.scripts`, `browser_specific_settings` y probar los dos módulos.

## Otros pendientes

- Falta probar en un navegador el reproductor de YouTube con lector de pantalla (botón de patrocinios y aviso) y también la ventana del icono.

## Licencias

Ver [AVISOS-LEGALES.md](AVISOS-LEGALES.md): EasyList/EasyPrivacy (CC BY-SA 3.0), SponsorBlock (CC BY-NC-SA 4.0) y el código propio bajo licencia MIT ([LICENSE](LICENSE)).
