// Genera los iconos PNG (escudo morado con barra diagonal blanca) sin dependencias.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const result = Buffer.alloc(body.length + 8);
  result.writeUInt32BE(data.length, 0);
  body.copy(result, 4);
  result.writeUInt32BE(zlib.crc32(body), body.length + 4);
  return result;
}

// Escudo en una rejilla de 128: las dos curvas inferiores se aproximan con puntos.
function bezier(a, b, c, d) {
  return Array.from({ length: 24 }, (_, i) => {
    const t = (i + 1) / 24;
    const u = 1 - t;
    return [0, 1].map((k) => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k]);
  });
}
const SHIELD = [
  [64, 6], [116, 24], [116, 62],
  ...bezier([116, 62], [116, 92], [94, 112], [64, 123]),
  ...bezier([64, 123], [34, 112], [12, 92], [12, 62]),
  [12, 24],
];

function inShield(x, y) {
  let inside = false;
  for (let i = 0, j = SHIELD.length - 1; i < SHIELD.length; j = i, i += 1) {
    const [xi, yi] = SHIELD[i];
    const [xj, yj] = SHIELD[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Barra diagonal de (40,84) a (88,40), con los extremos redondeados.
function inSlash(x, y) {
  const t = Math.max(0, Math.min(1, ((x - 40) * 48 + (y - 84) * -44) / (48 * 48 + 44 * 44)));
  return Math.hypot(x - 40 - 48 * t, y - 84 + 44 * t) <= 9;
}

// Cada píxel promedia 4×4 muestras para que los bordes no salgan escalonados.
function pixel(px, py, size) {
  let shield = 0;
  let slash = 0;
  for (let i = 0; i < 16; i += 1) {
    const x = ((px + ((i % 4) + 0.5) / 4) / size) * 128;
    const y = ((py + (Math.floor(i / 4) + 0.5) / 4) / size) * 128;
    if (!inShield(x, y)) continue;
    shield += 1;
    if (inSlash(x, y)) slash += 1;
  }
  if (!shield) return [0, 0, 0, 0];
  const white = slash / shield;
  const mix = [124, 58, 237].map((value) => Math.round(value + (255 - value) * white));
  return [...mix, Math.round((shield / 16) * 255)];
}

function png(size) {
  const rows = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      rows.set(pixel(x, y, size), y * (size * 4 + 1) + 1 + x * 4);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const folder = path.join(__dirname, '..', 'extension-bloqueadora', 'icons');
fs.mkdirSync(folder, { recursive: true });
for (const size of [16, 48, 128]) fs.writeFileSync(path.join(folder, `icon${size}.png`), png(size));
