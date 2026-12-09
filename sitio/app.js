// Opcional: sin este script la pagina se lee completa. Solo hace vivo el ejemplo de la tarjeta.
(function () {
  var tarjeta = document.querySelector('[data-tarjeta]');
  if (!tarjeta) return;
  var salida = tarjeta.querySelector('[data-resultado]');
  var botones = tarjeta.querySelectorAll('[data-decision]');
  botones.forEach(function (b) {
    b.addEventListener('click', function () {
      salida.textContent = b.getAttribute('data-texto');
    });
  });
})();
