(function () {
  var repo = 'adrimartineztorres/bloqueador-multiplataforma';
  var ns = 'adrimartineztorres-bloqueador', clave = 'visitas';
  var fmt = function (n) { return Number(n).toLocaleString('es-ES'); };
  var poner = function (id, v) { document.getElementById(id).textContent = v; };

  // La demostración se reproduce una vez: pedirla de nuevo la reinicia.
  var repetir = document.getElementById('repetir');
  if (repetir) repetir.addEventListener('click', function () { document.getElementById('demo').src = 'demo.svg?' + Date.now(); });

  // Visitas: una por sesión (hit); si ya se contó, solo se lee (get).
  var yaContada = false;
  try { yaContada = sessionStorage.getItem('visita-contada') === '1'; } catch (e) {}
  fetch('https://abacus.jasoncameron.dev/' + (yaContada ? 'get' : 'hit') + '/' + ns + '/' + clave)
    .then(function (r) { return r.json(); })
    .then(function (d) {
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
        var zip = (rel[0].assets || []).filter(function (a) { return /\.zip$/.test(a.name); })[0];
        // Solo se enlaza a descargas de este proyecto: lo que devuelve la API no se da por bueno sin comprobarlo.
        if (zip && zip.browser_download_url.indexOf('https://github.com/' + repo + '/releases/download/') === 0) {
          document.getElementById('descargar').href = zip.browser_download_url;
        }
      }
    })
    .catch(function () { poner('descargas', '—'); poner('version', '—'); });
})();
