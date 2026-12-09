// Opcional: sin este script la pagina se lee completa (los dos pasos de la escena quedan a la vista).
// Con el script, Aceptar muestra el paso 2 (la tarjeta de confirmacion) y Confirmar la sella. Nada se envia a ningun lado.
(function () {
  var tarjeta = document.querySelector('[data-tarjeta]');
  var paso2 = document.querySelector('[data-paso2]');
  if (!tarjeta || !paso2) return;
  var salida = tarjeta.querySelector('[data-resultado]');
  var salida2 = paso2.querySelector('[data-resultado2]');
  var sello = paso2.querySelector('[data-sello]');
  var botonConfirmar = paso2.querySelector('[data-confirmar]');
  var botones = tarjeta.querySelectorAll('button');

  function texto(b) { return b.getAttribute('data-texto') || ''; }

  tarjeta.querySelector('[data-aceptar]').addEventListener('click', function (e) {
    salida.textContent = texto(e.currentTarget);
    paso2.classList.add('visible');
    botones.forEach(function (b) { b.disabled = true; });
    var h = paso2.querySelector('h2');
    h.setAttribute('tabindex', '-1');
    h.focus({ preventScroll: true });
    paso2.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  });
  tarjeta.querySelector('[data-descartar]').addEventListener('click', function (e) {
    salida.textContent = texto(e.currentTarget);
    salida.style.color = 'var(--tenue)';
    botones.forEach(function (b) { b.disabled = true; });
  });
  botonConfirmar.addEventListener('click', function (e) {
    salida2.textContent = texto(e.currentTarget);
    sello.hidden = false;
    botonConfirmar.disabled = true;
  });
})();
