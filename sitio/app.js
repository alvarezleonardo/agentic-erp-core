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
    salida.classList.add('tenue');
    botones.forEach(function (b) { b.disabled = true; });
  });
  botonConfirmar.addEventListener('click', function (e) {
    salida2.textContent = texto(e.currentTarget);
    sello.hidden = false;
    botonConfirmar.disabled = true;
  });
})();

// Recorrido del diagrama de arquitectura (#armado). Opcional: sin este script se ve el diagrama completo
// y la lista de pasos queda en el <details>. Los pasos y sus textos viven en el HTML ([data-recorrido], traducidos
// por pagina); los elementos del SVG que toca cada paso llevan data-p="1 3 ...". Nada sale a la red.
(function () {
  var cont = document.querySelector('[data-recorrido]');
  if (!cont) return;
  var svgs = document.querySelectorAll('svg.dg');
  var items = cont.querySelectorAll('ol > li');
  var pasos = [];
  items.forEach(function (li) {
    pasos.push({ titulo: li.querySelector('strong').textContent, texto: li.querySelector('span').textContent });
  });
  if (!pasos.length || !svgs.length) return;

  function el(tag, clase, texto) {
    var e = document.createElement(tag);
    if (clase) e.className = clase;
    if (texto) e.textContent = texto;
    return e;
  }
  var d = cont.dataset;
  var lista = cont.querySelector('ol');
  lista.className = 'rec-lista';
  lista.setAttribute('aria-label', d.nombre);
  var botonesPaso = [];
  items.forEach(function (li, i) {
    var b = el('button', 'rec-paso', pasos[i].titulo);
    b.type = 'button';
    b.addEventListener('click', function () { ir(i); });
    li.textContent = '';
    li.appendChild(b);
    botonesPaso.push(b);
  });

  var barra = el('div', 'rec-barra');
  var ant = el('button', 'btn suave chico', d.anterior);
  var sig = el('button', 'btn chico', d.siguiente);
  var todo = el('button', 'btn suave chico', d.todo);
  [ant, sig, todo].forEach(function (b) { b.type = 'button'; });
  var estado = el('span', 'rec-estado', d.pista);
  barra.appendChild(ant); barra.appendChild(sig); barra.appendChild(todo); barra.appendChild(estado);
  var texto = el('p', 'rec-texto');
  texto.setAttribute('aria-live', 'polite');
  cont.insertBefore(barra, lista);
  cont.insertBefore(texto, lista);

  var actual = -1;
  function ir(i) {
    actual = i;
    var n = i + 1;
    svgs.forEach(function (svg) {
      svg.classList.toggle('recorre', i >= 0);
      svg.querySelectorAll('[data-p]').forEach(function (e) {
        e.classList.toggle('on', i >= 0 && (' ' + e.getAttribute('data-p') + ' ').indexOf(' ' + n + ' ') !== -1);
      });
    });
    botonesPaso.forEach(function (b, k) {
      if (k === i) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    });
    texto.textContent = i >= 0 ? pasos[i].titulo + '. ' + pasos[i].texto : '';
    estado.textContent = i >= 0 ? d.pasoDe.replace('{n}', n).replace('{t}', pasos.length) : d.pista;
    ant.setAttribute('aria-disabled', String(i <= 0));
    sig.setAttribute('aria-disabled', String(i >= pasos.length - 1));
    todo.setAttribute('aria-disabled', String(i < 0));
  }
  ant.addEventListener('click', function () { if (actual > 0) ir(actual - 1); });
  sig.addEventListener('click', function () { if (actual < pasos.length - 1) ir(actual + 1); });
  todo.addEventListener('click', function () { if (actual >= 0) ir(-1); });
  ir(-1);
  cont.hidden = false;
})();
