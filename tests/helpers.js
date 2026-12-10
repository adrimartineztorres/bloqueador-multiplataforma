const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..', 'extension-bloqueadora');

// Ejecuta un script de la extensión en un contexto aislado que hace de página.
function loadScript(relative, globals = {}) {
  const context = {
    console, URL, URLSearchParams, Response, Request, Headers, Blob,
    setTimeout, clearTimeout, setInterval, clearInterval,
    ...globals,
  };
  context.window = context;
  context.self = context;
  vm.createContext(context);
  for (const file of [].concat(relative)) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), context, { filename: file });
  }
  return context;
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 60));

module.exports = { loadScript, tick, ROOT };
