# Sistema de diseño · Bloqueador Multi-Plataforma

**Esta carpeta es la única fuente de verdad visual del proyecto.** Si el código y estos documentos discrepan, se corrige el código, o se actualiza el documento en el mismo cambio. Nunca se deja la discrepancia.

## Origen

Parte de dos fuentes:

1. **Los estilos reales de la extensión** (`extension-bloqueadora/popup/popup.css`, `panel/panel.css`): paleta violeta y zinc, escudo, interruptores, pestañas, listas. Aportan los valores concretos.
2. **Los principios de marca de Apple** ([Human Interface Guidelines › Branding](https://developer.apple.com/design/human-interface-guidelines/branding)). Aportan el criterio: acento con moderación, la marca cede ante el contenido, componentes familiares, sin logotipo por todas partes.

Esa página de Apple no define paleta ni tipografía; los valores son propios. No se usan marcas, logotipos ni tipografías propietarias de Apple, Google, YouTube ni Twitch.

## Cómo usarlo

| Si vas a… | Lee |
|---|---|
| Decidir si algo encaja con la marca | [00-principios.md](00-principios.md) |
| Tocar el escudo, el nombre o escribir un texto | [01-identidad-y-voz.md](01-identidad-y-voz.md) |
| Poner un color | [02-color.md](02-color.md) |
| Poner un texto o un tamaño | [03-tipografia.md](03-tipografia.md) |
| Separar, alinear, redondear, jerarquizar | [04-espaciado-y-jerarquia.md](04-espaciado-y-jerarquia.md) |
| Crear o cambiar un componente | [05-componentes.md](05-componentes.md) |
| Estados, foco, movimiento | [06-estados-y-movimiento.md](06-estados-y-movimiento.md) |
| Diseñar una pantalla nueva | [07-patrones-de-pantalla.md](07-patrones-de-pantalla.md) |
| Accesibilidad | [08-accesibilidad.md](08-accesibilidad.md) |
| Revisar antes de terminar | [09-checklist.md](09-checklist.md) |

Referencias ejecutables:

- [`tokens.css`](tokens.css): variables CSS oficiales. El `:root` de `popup.css` debe coincidir con él.
- [`muestrario.html`](muestrario.html): página que renderiza los componentes reales con el CSS real. Ábrela en el navegador para ver el aspecto de referencia, en claro y en oscuro.

## Reglas que no se negocian

1. **Tokens, no valores sueltos.** Todo color, tamaño, radio y duración sale de `tokens.css`.
2. **El violeta es escaso.** Solo acción principal, interruptor activo, pestaña seleccionada, cifras clave, enlaces y foco.
3. **La marca cede ante el contenido.** El escudo solo en la cabecera del popup. Nunca en los avisos sobre YouTube o Twitch ni repetido en listas.
4. **Componentes nativos y conocidos.** `<button>`, `<select>`, `<input>`, `role="switch"`. Sin librerías de UI ni componentes inventados.
5. **Claro y oscuro siempre.** Cada color nuevo se define en los dos temas y cumple contraste AA.
6. **Funciona sin color ni animación.** Estado = forma/texto + color. Respeta `prefers-reduced-motion` y `forced-colors`.
7. **Español, tuteo, directo.** Sin exclamaciones ni emoji en la interfaz de la extensión.
8. **Nada genérico.** No se aceptan degradados, sombras difusas, tarjetas de cristal, fuentes web ni iconos de librerías que no estén en este sistema.
