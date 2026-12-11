---
paths:
  - "extension-bloqueadora/popup/**"
  - "extension-bloqueadora/panel/**"
  - "extension-bloqueadora/content/sponsor-ui.js"
  - "web/**"
  - "**/*.css"
---

# Regla de diseño

Estás tocando interfaz. Antes de escribir nada, aplica el sistema de diseño oficial de `.claude/design/`:

1. Lee `.claude/design/README.md` (reglas que no se negocian) y el módulo que corresponda: color (`02`), tipografía (`03`), espacio (`04`), componentes (`05`), estados (`06`), patrones (`07`), accesibilidad (`08`).
2. Usa solo los tokens de `.claude/design/tokens.css`. Ningún color, tamaño, radio o duración suelto.
3. Reutiliza los componentes de `05-componentes.md`; no inventes otros.
4. Claro y oscuro, foco visible, `prefers-reduced-motion` y `forced-colors`.
5. Textos en español, tuteo, sin exclamaciones ni emoji.
6. Al terminar, repasa `.claude/design/09-checklist.md` y mira el resultado junto a `.claude/design/muestrario.html`.
