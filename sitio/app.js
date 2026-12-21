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
// Movimiento: un punto recorre las flechas del paso (geometria real del path), con el color de quien actua
// (data-actor en cada <li>, data-a en un tramo que cambia de actor). Sin movimiento si se pide movimiento reducido.
(function () {
  var MS_POR_PASO = 4000;   // tiempo de cada paso en Reproducir
  var MS_POR_UNIDAD = 4;    // velocidad del punto: ms por unidad del viewBox
  var MS_MINIMO = 600;      // minimo por flecha
  var MS_PAUSA = 350;       // pausa entre vueltas del punto
  var NS = 'http://www.w3.org/2000/svg';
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

  var reducido = window.matchMedia('(prefers-reduced-motion: reduce)');
  var angosto = window.matchMedia('(max-width: 48rem)');
  var barra = el('div', 'rec-barra');
  var ant = el('button', 'btn suave chico', d.anterior);
  var sig = el('button', 'btn chico', d.siguiente);
  var todo = el('button', 'btn suave chico', d.todo);
  [ant, sig, todo].forEach(function (b) { b.type = 'button'; });
  var estado = el('span', 'rec-estado', d.pista);
  var play = el('button', 'btn suave chico rec-play', d.reproducir);
  play.type = 'button';
  play.hidden = reducido.matches;
  barra.appendChild(ant); barra.appendChild(sig); barra.appendChild(todo); barra.appendChild(play); barra.appendChild(estado);
  var texto = el('p', 'rec-texto');
  texto.setAttribute('aria-live', 'polite');
  cont.insertBefore(barra, lista);
  cont.insertBefore(texto, lista);

  // Marca "no pasa por el modelo" (paso 6): contorno punteado y etiqueta sobre el nodo del modelo, medidos del propio SVG.
  svgs.forEach(function (svg) {
    var nodo = svg.querySelector('rect.dg-nm');
    if (!nodo || !d.salta) return;
    var x = +nodo.getAttribute('x'), y = +nodo.getAttribute('y'), w = +nodo.getAttribute('width'), h = +nodo.getAttribute('height');
    var g = document.createElementNS(NS, 'g');
    g.setAttribute('class', 'dg-salta');
    g.setAttribute('aria-hidden', 'true');
    var r = document.createElementNS(NS, 'rect');
    ['x', 'y', 'width', 'height', 'rx'].forEach(function (a) { r.setAttribute(a, nodo.getAttribute(a)); });
    var t = document.createElementNS(NS, 'text');
    t.setAttribute('x', x + w - 6);
    t.setAttribute('y', y - 5);
    t.setAttribute('text-anchor', 'end');
    t.textContent = d.salta;
    g.appendChild(r); g.appendChild(t);
    svg.appendChild(g);
  });

  var punto = null, raf = 0, svgPunto = null;
  function detener() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    if (punto && punto.parentNode) punto.parentNode.removeChild(punto);
    punto = null; svgPunto = null;
  }
  function visible() {
    for (var k = 0; k < svgs.length; k++) if (svgs[k].getClientRects().length) return svgs[k];
    return null;
  }
  function mover(i) {
    detener();
    if (i < 0 || reducido.matches || document.hidden) return;
    var svg = visible();
    if (!svg) return;
    var n = i + 1, tramos = [], total = 0;
    svg.querySelectorAll('path.dg-a[data-p]').forEach(function (p) {
      if ((' ' + p.getAttribute('data-p') + ' ').indexOf(' ' + n + ' ') === -1) return;
      var len = p.getTotalLength(), ms = Math.max(MS_MINIMO, len * MS_POR_UNIDAD);
      tramos.push({ p: p, len: len, ms: ms, actor: p.getAttribute('data-a') || items[i].getAttribute('data-actor') || 'servidor' });
      total += ms;
    });
    if (!tramos.length) return;
    punto = document.createElementNS(NS, 'circle');
    punto.setAttribute('r', '7');
    punto.setAttribute('aria-hidden', 'true');
    punto.setAttribute('class', 'dg-punto');
    svg.appendChild(punto);
    svgPunto = svg;
    var t0 = null, pegado = punto;
    function cuadro(ahora) {
      if (pegado !== punto) return;
      if (t0 === null) t0 = ahora;
      var t = (ahora - t0) % (total + MS_PAUSA);
      if (t >= total) {
        punto.setAttribute('visibility', 'hidden');
      } else {
        var k = 0;
        while (k < tramos.length - 1 && t >= tramos[k].ms) { t -= tramos[k].ms; k++; }
        var tr = tramos[k], pt = tr.p.getPointAtLength(tr.len * Math.min(1, t / tr.ms));
        punto.setAttribute('cx', pt.x);
        punto.setAttribute('cy', pt.y);
        punto.setAttribute('data-actor', tr.actor);
        punto.setAttribute('visibility', 'visible');
      }
      raf = requestAnimationFrame(cuadro);
    }
    cuadro(performance.now());
  }

  var actual = -1, timer = 0, reproduciendo = false;
  function parar() {
    reproduciendo = false;
    clearTimeout(timer);
    play.textContent = d.reproducir;
  }
  function reproducir() {
    if (reducido.matches) return;
    if (actual < 0 || actual >= pasos.length - 1) ir(0, true);
    reproduciendo = true;
    play.textContent = d.pausar;
    timer = setTimeout(avanzar, MS_POR_PASO);
  }
  function avanzar() {
    if (!reproduciendo) return;
    ir(actual + 1, true);
    if (actual >= pasos.length - 1) { parar(); return; }
    timer = setTimeout(avanzar, MS_POR_PASO);
  }
  function ir(i, auto) {
    if (!auto) parar();
    actual = i;
    var n = i + 1;
    svgs.forEach(function (svg) {
      svg.classList.toggle('recorre', i >= 0);
      svg.classList.toggle('salta', n === 6);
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
    mover(i);
  }
  ant.addEventListener('click', function () { if (actual > 0) ir(actual - 1); });
  sig.addEventListener('click', function () { if (actual < pasos.length - 1) ir(actual + 1); });
  todo.addEventListener('click', function () { if (actual >= 0) ir(-1); });
  play.addEventListener('click', function () { if (reproduciendo) parar(); else reproducir(); });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { parar(); detener(); } else mover(actual);
  });
  function alCambiar() { mover(actual); }
  function alReducir() {
    play.hidden = reducido.matches;
    if (reducido.matches) parar();
    mover(actual);
  }
  [[angosto, alCambiar], [reducido, alReducir]].forEach(function (par) {
    if (par[0].addEventListener) par[0].addEventListener('change', par[1]); else par[0].addListener(par[1]);
  });
  ir(-1);
  cont.hidden = false;
})();

// Simulador de doble confirmacion (#pruebas). Opcional: sin este script se lee el texto con el resultado del ejemplo real
// y el bloque interactivo queda oculto. Modela por separado lo que recuerda el Confirmador (si la propuesta ya esta confirmada)
// y lo que guardo el servidor por clave (si ya aplico), y de ese estado salen los contadores. Nada sale a la red ni se guarda.
// Espeja examples/erp-sintetico/src/idempotencia.ts: el Confirmador resuelve solo una propuesta ya confirmada; si la respuesta
// se pierde no recuerda nada y el reintento llega al servidor, que repite su respuesta sin repetir el efecto.
(function () {
  var cont = document.querySelector('[data-sim]');
  if (!cont) return;
  var d = cont.dataset;
  var btnConfirmar = cont.querySelector('[data-sim-confirmar]');
  var btnReiniciar = cont.querySelector('[data-sim-reiniciar]');
  var interruptor = cont.querySelector('[data-sim-perder]');
  var log = cont.querySelector('[data-sim-log]');
  var vacio = cont.querySelector('[data-sim-vacio]');
  var anuncio = cont.querySelector('[data-sim-anuncio]');
  var alt = document.querySelector('[data-sim-alt]');
  var nodos = {};
  cont.querySelectorAll('[data-sim-c]').forEach(function (n) { nodos[n.getAttribute('data-sim-c')] = n; });
  if (!btnConfirmar || !btnReiniciar || !interruptor || !log || !anuncio) return;
  var MAX_LOG = 20;

  var s;
  function nuevo() {
    return {
      enviadas: 0, llamadas: 0,
      confirmadaEnConfirmador: false,  // lo que recuerda el Confirmador por propuesta
      aplicadaEnServidor: false,       // lo que guardo el servidor por clave
      movimientosErp: 0,               // estado del ERP: solo el servidor lo escribe
      perderPrimera: interruptor.checked  // se lee al arrancar la corrida
    };
  }

  // Un toque en Confirmar. Devuelve el evento: 'aplicada', 'idem', 'sin' o 'rep'.
  function confirmar() {
    s.enviadas++;
    if (s.confirmadaEnConfirmador) return 'idem';          // el Confirmador resuelve sin llamar al servidor
    s.llamadas++;
    var repite = s.aplicadaEnServidor;                      // el servidor reconoce la clave
    if (!repite) { s.aplicadaEnServidor = true; s.movimientosErp++; }
    if (s.perderPrimera && s.llamadas === 1) return 'sin'; // aplico, pero la respuesta no llega: el Confirmador no recuerda nada
    s.confirmadaEnConfirmador = true;
    return repite ? 'rep' : 'aplicada';
  }

  function pintar(clave) {
    Object.keys(nodos).forEach(function (k) {
      var n = nodos[k], v = String(s[k === 'erp' ? 'movimientosErp' : k]);
      if (n.textContent === v) return;
      n.textContent = v;
      if (k === clave || clave === '*') {
        n.classList.remove('sube');
        void n.offsetWidth;
        n.classList.add('sube');
      }
    });
  }

  btnConfirmar.addEventListener('click', function () {
    var ev = confirmar();
    var cuenta = d.toque.replace('{n}', s.enviadas);
    var li = document.createElement('li');
    li.className = 'sim-ev sim-' + ev;
    var cab = document.createElement('strong');
    cab.textContent = cuenta + ': ' + d['ev' + ev.charAt(0).toUpperCase() + ev.slice(1)];
    var fr = document.createElement('span');
    fr.textContent = d['fr' + ev.charAt(0).toUpperCase() + ev.slice(1)];
    li.appendChild(cab); li.appendChild(fr);
    log.appendChild(li);
    while (log.children.length > MAX_LOG) log.removeChild(log.firstChild);
    vacio.hidden = true;
    pintar('*');
    anuncio.textContent = cuenta + ': ' + d['ev' + ev.charAt(0).toUpperCase() + ev.slice(1)] + '. ' + d['fr' + ev.charAt(0).toUpperCase() + ev.slice(1)] +
      ' ' + [nodos.enviadas, nodos.llamadas, nodos.erp].map(function (n) { return n.parentNode.querySelector('dt').textContent + ' ' + n.textContent; }).join(', ') + '.';
  });

  function reiniciar() {
    s = nuevo();
    log.textContent = '';
    vacio.hidden = false;
    anuncio.textContent = '';
    pintar('');
  }
  btnReiniciar.addEventListener('click', reiniciar);

  // Cambiar el interruptor: si todavia no hubo ninguna llamada al servidor, vale para esta corrida; si ya la hubo, no cambia
  // la corrida en marcha (no se reescribe lo que ya paso) y se avisa que rige desde el proximo Reiniciar.
  interruptor.addEventListener('change', function () {
    if (s.llamadas === 0) { s.perderPrimera = interruptor.checked; anuncio.textContent = ''; }
    else anuncio.textContent = d.nota;
  });

  s = nuevo();
  pintar('');
  if (alt) alt.hidden = true;
  cont.hidden = false;
})();
