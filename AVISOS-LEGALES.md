# Avisos de licencia y atribuciones

Este repositorio mezcla código propio con datos de terceros que tienen sus propias licencias.

## Listas de filtros: EasyList y EasyPrivacy
- Origen: https://easylist.to/ — © The EasyList authors.
- Licencia: **CC BY-SA 3.0** (https://creativecommons.org/licenses/by-sa/3.0/). EasyList y EasyPrivacy se publican también bajo GPLv3+.
- Se usan para generar, con `herramientas/convertir-lista.js`, estos archivos, que son **obras derivadas**:
  `extension-bloqueadora/rules/anuncios.json`, `extension-bloqueadora/rules/privacidad.json`,
  `extension-bloqueadora/cosmetic/generico.css`, `extension-bloqueadora/cosmetic/sitios.json` y
  `extension-bloqueadora/cosmetic/excepciones.js`.
- Esos archivos generados se distribuyen bajo la misma licencia (**CC BY-SA 3.0**), con atribución a los autores de EasyList. Se han omitido los filtros que Chrome no puede expresar y el formato se ha convertido.

## Avisos de cookies: Easylist Cookie List
- Origen: https://easylist.to/ — © The EasyList authors (lista publicada en https://secure.fanboy.co.nz/fanboy-cookiemonster.txt).
- Licencia de la lista: **CC BY 3.0** (https://creativecommons.org/licenses/by/3.0/), según su cabecera. El repositorio de EasyList está además bajo GPLv3+ / CC BY-SA 3.0.
- Se usa solo la parte de ocultación para generar `extension-bloqueadora/cosmetic/avisos.css` y `avisos-sitios.json` (obras derivadas, con atribución a los autores de EasyList). No se usan sus reglas de red.

## SponsorBlock
- Origen: https://sponsor.ajay.app/ — base de datos de tramos de vídeo de SponsorBlock.
- Licencia de los datos: **CC BY-NC-SA 4.0** (https://creativecommons.org/licenses/by-nc-sa/4.0/): atribución, **uso no comercial** y compartir igual.
- La extensión consulta su API en tiempo de ejecución; no incluye los datos. El cliente (`extension-bloqueadora/content/sponsor-*.js`) es propio y no copia código de SponsorBlock.

## Filtros de uBlock Origin (uAssets)
- Origen: https://github.com/uBlockOrigin/uAssets — filtros de la comunidad de uBlock Origin (GPL-3.0).
- Los ajustes que fijan `adBlocksFound`, `hasAllowedInstreamAd`, `adBlockMessageViewModel` y `adPlacements` en la página de YouTube son los mismos que publican esos filtros. En `content/youtube-injector.js` están **escritos de nuevo, con código propio**: no se copia ningún scriptlet ni código de uBlock Origin.

## Código propio
El código propio (extensión, pruebas y herramientas) se publica bajo la **licencia MIT**: ver [LICENSE](LICENSE).

La MIT **no cubre** los archivos generados a partir de EasyList/EasyPrivacy (arriba), que siguen bajo CC BY-SA 3.0, ni los datos de SponsorBlock.

## Marcas
YouTube, Twitch y el resto de nombres citados pertenecen a sus propietarios. Este proyecto no está afiliado a ellos.
