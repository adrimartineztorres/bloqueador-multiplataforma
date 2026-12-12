// Cookies de publicidad y rastreo conocidas, por nombre. La sesión y la respuesta
// al aviso de cookies no están aquí a propósito.
'use strict';

(() => {
  const NAMES = new Set([
    '_ga', '_gid', '_gat', '__gads', '__gpi', '__eoi', '_fbp', '_fbc', '_uetsid', '_uetvid',
    '_pubcid', '_ttp', '_scid', '__qca', '_clck', '_clsk', '_cc_id', '_pin_unauth', 'cto_bundle', 'cto_bidid', 'compass_uid',
  ]);
  const PREFIXES = ['_ga_', '_gat_', '_gcl_', '__utm', '_hj', '_pk_', '_lr_', '_chartbeat', 'permutive'];

  globalThis.isTrackingCookie = (name) => NAMES.has(name) || PREFIXES.some((prefix) => name.startsWith(prefix));
})();
