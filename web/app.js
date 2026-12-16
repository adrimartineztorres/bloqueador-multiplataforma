(function () {
  var repo = 'adrimartineztorres/youtube-twitch-ad-blocker';
  var ns = 'adrimartineztorres-bloqueador', clave = 'visitas';
  var fmt = function (n) { return Number(n).toLocaleString('es-ES'); };
  var poner = function (id, v) { document.getElementById(id).textContent = v; };

  // Visitas: una por sesión (hit); si ya se contó, solo se lee (get).
  var yaContada = false;
  try { yaContada = sessionStorage.getItem('visita-contada') === '1'; } catch (e) {}
  fetch('https://abacus.jasoncameron.dev/' + (yaContada ? 'get' : 'hit') + '/' + ns + '/' + clave)
    .then(function (r) { return r.json(); })
    .then(function (d) {
      if (!Number.isFinite(d.value)) throw new Error('Respuesta del contador no válida');
      poner('visitas', fmt(d.value));
      try { sessionStorage.setItem('visita-contada', '1'); } catch (e) {}
    })
    .catch(function () { poner('visitas', '—'); });

  // Descargas y versión: API pública de GitHub.
  fetch('https://api.github.com/repos/' + repo + '/releases')
    .then(function (r) { return r.json(); })
    .then(function (rel) {
      var total = 0;
      rel.forEach(function (r) { (r.assets || []).forEach(function (a) { total += a.download_count; }); });
      poner('descargas', fmt(total));
      if (rel[0]) {
        poner('version', rel[0].tag_name);
        // Cada versión trae también extension-firefox.zip, que no sirve en Chrome: se busca por nombre exacto.
        var zip = (rel[0].assets || []).filter(function (a) { return a.name === 'extension.zip'; })[0];
        // Solo se enlaza a descargas de este proyecto: lo que devuelve la API no se da por bueno sin comprobarlo.
        if (zip && zip.browser_download_url.indexOf('https://github.com/' + repo + '/releases/download/') === 0) {
          document.getElementById('descargar').href = zip.browser_download_url;
        }
      }
    })
    .catch(function () { poner('descargas', '—'); poner('version', '—'); });
})();
