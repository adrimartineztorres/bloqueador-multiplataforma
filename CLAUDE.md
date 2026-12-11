# Bloqueador Multi-Plataforma

Extensión de Chrome (Manifest V3, Chrome 118+) que bloquea anuncios y rastreadores, salta patrocinios y oculta avisos de cookies en YouTube y Twitch. Todo el código de la extensión está en `extension-bloqueadora/`; la web pública (GitHub Pages) está en `web/`.

## Comandos

- Tests: `node --test "tests/*.test.js"`
- Empaquetar el zip: `node herramientas/empaquetar.js`
- Probarla: `chrome://extensions` → Modo de desarrollador → Cargar descomprimida → `extension-bloqueadora/`
- Release: la etiqueta `vX.Y.Z` debe coincidir con `version` de `extension-bloqueadora/manifest.json`.

## Convenciones

- Todo texto visible y toda documentación, en **español** (tuteo).
- `docs/` es solo local y está en `.gitignore`: no lo añadas al repositorio.
- No copies código ni iconos de terceros (SponsorBlock es GPL-3.0; ver `AVISOS-LEGALES.md`).
- Cualquier cambio de comportamiento lleva su test en `tests/`.

## Sistema de diseño (fuente única de verdad)

Antes de crear o modificar **cualquier** pantalla, componente, estilo, icono, texto de interfaz o recurso visual, lee `.claude/design/README.md` y el módulo que corresponda. No inventes colores, tamaños, radios, sombras ni componentes que no estén ahí; si falta algo, propón añadirlo al sistema y documéntalo antes de usarlo.

@.claude/design/README.md
