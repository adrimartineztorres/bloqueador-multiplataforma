// Empaqueta extension-bloqueadora/ en un zip para la Chrome Web Store, sin dependencias.
// Uso: node herramientas/empaquetar.js [ruta-de-salida.zip]
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const SOURCE = path.join(__dirname, '..', 'extension-bloqueadora');
const DEFAULT_OUTPUT = path.join(__dirname, '..', 'extension-bloqueadora.zip');
// _metadata/ lo genera Chrome al cargar la extensión y no va en el paquete.
const EXCLUDED_DIRS = new Set(['_metadata']);

// Devuelve las rutas relativas (con «/») de los archivos que entran en el zip, ordenadas.
function listFiles(source = SOURCE, dir = '') {
  return fs.readdirSync(path.join(source, dir), { withFileTypes: true })
    .flatMap((entry) => {
      const rel = path.posix.join(dir, entry.name);
      if (entry.isDirectory()) return EXCLUDED_DIRS.has(entry.name) ? [] : listFiles(source, rel);
      return entry.isFile() ? [rel] : [];
    })
    .sort();
}

// Fecha y hora en el formato de MS-DOS que usa el zip.
function dosDateTime(date) {
  const year = Math.max(date.getFullYear(), 1980);
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

// Construye el zip en memoria: cabecera local + datos por archivo, directorio central y cierre.
function buildZip(source = SOURCE) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const name of listFiles(source)) {
    const file = path.join(source, name);
    const data = fs.readFileSync(file);
    const compressed = zlib.deflateRawSync(data, { level: 9 });
    const crc = zlib.crc32(data);
    const nameBytes = Buffer.from(name, 'utf8');
    const { time, date } = dosDateTime(fs.statSync(file).mtime);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // versión necesaria: 2.0
    local.writeUInt16LE(0x0800, 6); // nombres en UTF-8
    local.writeUInt16LE(8, 8); // método: deflate
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBytes, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4); // creado con: 2.0
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    // Campo extra, comentario, disco, atributos internos y externos: a cero.
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBytes);

    offset += local.length + nameBytes.length + compressed.length;
  }

  const directory = Buffer.concat(centrals);
  const count = centrals.length / 2;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(count, 8);
  end.writeUInt16LE(count, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

// Escribe el zip en la ruta indicada y devuelve cuántos archivos lleva.
function pack(output = DEFAULT_OUTPUT, source = SOURCE) {
  fs.writeFileSync(output, buildZip(source));
  return listFiles(source).length;
}

module.exports = { listFiles, buildZip, pack, SOURCE };

if (require.main === module) {
  const output = path.resolve(process.argv[2] || DEFAULT_OUTPUT);
  const count = pack(output);
  const relative = path.relative(process.cwd(), output);
  const shown = relative && !relative.startsWith('..') && !path.isAbsolute(relative) ? relative : output;
  console.log(`${shown}: ${count} archivos`);
}
