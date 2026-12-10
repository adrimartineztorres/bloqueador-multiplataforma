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

## SponsorBlock
- Origen: https://sponsor.ajay.app/ — base de datos de tramos de vídeo de SponsorBlock.
- Licencia de los datos: **CC BY-NC-SA 4.0** (https://creativecommons.org/licenses/by-nc-sa/4.0/): atribución, **uso no comercial** y compartir igual.
- La extensión consulta su API en tiempo de ejecución; no incluye los datos. El cliente (`extension-bloqueadora/content/sponsor-*.js`) es propio y no copia código de SponsorBlock.

## Código propio
El resto del código (extensión, pruebas y herramientas) es de su autor. **Todavía no se ha elegido una licencia para él**: mientras no haya un archivo `LICENSE`, se aplican todos los derechos reservados y el código se publica para que pueda leerse, no para reutilizarlo.

## Marcas
YouTube, Twitch y el resto de nombres citados pertenecen a sus propietarios. Este proyecto no está afiliado a ellos.
