// @vitest-environment node
import { PIN_SUPERVISOR_DE_PRUEBA } from '@ejemplo/erp-sintetico';
import { afterEach, describe, expect, it } from 'vitest';
import { GET as garantiasRuta } from '../app/api/sesion/[id]/garantias/route';
import { POST as mensajeRuta } from '../app/api/sesion/[id]/mensaje/route';
import { POST as revisionRuta } from '../app/api/sesion/[id]/revision/route';
import { POST as crearSesionRuta } from '../app/api/sesion/route';
import { Controlador, type EstadoApp } from '../lib/cliente/controlador';
import { agruparPorArea, filtrarCatalogo, sinTildes, sugerirFrases } from '../lib/cliente/frases';
import { deducirResultado, MESA_VACIA, reducirTurno, type Origen } from '../lib/cliente/mesa';
import { ErrorDeFlujo, interpretarLinea, leerNdjson } from '../lib/cliente/ndjson';
import { pasoActual, pasosCumplidos } from '../lib/cliente/recorridos';
import { resumirTraza } from '../lib/cliente/resumen';
import { buscarEnCatalogo } from '../lib/cliente/turnos';
import { catalogo, RECORRIDOS } from '../lib/servidor/catalogo';
import { registro, reiniciarRegistro } from '../lib/servidor/sesiones';
import type { LineaNdjson } from '../lib/servidor/tipos';

type Obj = Record<string, unknown>;

afterEach(async () => {
  await reiniciarRegistro();
});

const flujo = (...trozos: (string | Uint8Array)[]): ReadableStream<Uint8Array> =>
  new ReadableStream({
    start(c) {
      for (const t of trozos) c.enqueue(typeof t === 'string' ? new TextEncoder().encode(t) : t);
      c.close();
    },
  });

describe('lector de NDJSON', () => {
  it('entrega cada linea completa aunque llegue partida en varios trozos y sin salto final', async () => {
    const lineas: LineaNdjson[] = [];
    await leerNdjson(flujo('{"tipo":"aviso","codigo":"A","mens', 'aje":"uno"}\n{"tipo":"fin","horaServidor":"2026-03-31T12:00:00.000Z"}\n{"tipo":"aviso","codigo":"B","mensaje":"dos"}'), (l) => lineas.push(l));
    expect(lineas.map((l) => l.tipo)).toEqual(['aviso', 'fin', 'aviso']);
    expect(lineas[2]).toEqual({ tipo: 'aviso', codigo: 'B', mensaje: 'dos' });
  });

  it('no rompe un caracter multibyte partido entre dos trozos', async () => {
    const bytes = new TextEncoder().encode('{"tipo":"aviso","codigo":"X","mensaje":"niño y canción"}\n');
    const corte = bytes.indexOf(0xc3) + 1; // en medio de la "ñ"
    const lineas: LineaNdjson[] = [];
    await leerNdjson(flujo(bytes.slice(0, corte), bytes.slice(corte)), (l) => lineas.push(l));
    expect(lineas).toEqual([{ tipo: 'aviso', codigo: 'X', mensaje: 'niño y canción' }]);
  });

  it('ignora lineas vacias y tipos que no conoce, y falla con una linea que no es JSON', async () => {
    const lineas: LineaNdjson[] = [];
    await leerNdjson(flujo('\n{"tipo":"futuro","x":1}\n[1,2]\n{"tipo":"fin","horaServidor":"h"}\n'), (l) => lineas.push(l));
    expect(lineas).toEqual([{ tipo: 'fin', horaServidor: 'h' }]);
    expect(() => interpretarLinea('esto no es json')).toThrow(ErrorDeFlujo);
    await expect(leerNdjson(null, () => undefined)).rejects.toThrow(ErrorDeFlujo);
  });
});

const tarjeta = (intentId = 'int_1', mensajeId = 'm_tarjeta_1'): Obj => ({ type: 'ui.render', slot: 'main', message_id: mensajeId, intent_id: intentId, component: 'ConfirmationCard', component_version: 1, data: { proposal_id: 'prop_1' } });
const kpis = (intentId = 'int_2'): Obj => ({ type: 'ui.render', slot: 'main', message_id: 'm_kpis_01', intent_id: intentId, component: 'KpiTiles', component_version: 1, data: {} });
const toast = (nivel: string, mensaje: string, intentId = 'int_1'): Obj => ({ type: 'ui.toast', slot: 'toast', message_id: `m_toast_${mensaje.length}`, intent_id: intentId, component: 'StatusToast', component_version: 1, data: { nivel, mensaje } });
const cierre = (intentId = 'int_1', component: string | undefined = 'ConfirmationCard'): Obj => ({ type: 'ui.dismiss', message_id: 'm_cierre_01', intent_id: intentId, ...(component ? { component } : {}) });
const confirmar: Origen = { tipo: 'accion', accionId: 'confirmar', intentId: 'int_1', confirma: true };
const entrada: Origen = { tipo: 'entrada' };

describe('reduccion de sobres a estado de la mesa', () => {
  it('una frase que produce componentes reemplaza lo anterior; los toasts van a avisos', () => {
    const a = reducirTurno(MESA_VACIA, [tarjeta()], entrada, 'operador');
    expect(a.items.map((i) => [i.sobre['component'], i.rol, i.intentId])).toEqual([['ConfirmationCard', 'operador', 'int_1']]);
    const b = reducirTurno(a, [kpis(), toast('info', 'hola')], entrada, 'gerente');
    expect(b.items.map((i) => i.sobre['component'])).toEqual(['KpiTiles']);
    expect(b.avisos).toHaveLength(1);
    expect(b.version).toBe(a.version + 1);
  });

  it('una frase que no produce nada para dibujar (un aviso) deja la mesa como estaba', () => {
    const a = reducirTurno(MESA_VACIA, [tarjeta()], entrada, 'operador');
    const b = reducirTurno(a, [], entrada, 'operador');
    expect(b.items).toHaveLength(1);
  });

  it('ui.update reemplaza el componente de la misma intencion en su lugar', () => {
    const a = reducirTurno(MESA_VACIA, [kpis('int_2')], entrada, 'gerente');
    const b = reducirTurno(a, [{ ...kpis('int_2'), type: 'ui.update', message_id: 'm_kpis_02' }], { tipo: 'accion', accionId: 'x', intentId: 'int_2', confirma: false }, 'gerente');
    expect(b.items).toHaveLength(1);
    expect(b.items[0]?.id).toBe('m_kpis_02');
  });

  it('confirmacion aplicada: dismiss de la tarjeta + toast de exito => confirmada, y la tarjeta se queda en la mesa', () => {
    const a = reducirTurno(MESA_VACIA, [tarjeta()], entrada, 'operador');
    const b = reducirTurno(a, [cierre(), toast('exito', 'Egreso registrado')], confirmar, 'operador');
    expect(b.items[0]?.resultado).toEqual({ tipo: 'confirmada', mensaje: 'Egreso registrado' });
    expect(b.avisos).toHaveLength(1);
  });

  it('credencial rechazada: solo un toast => rechazada con su mensaje, la tarjeta sigue abierta', () => {
    const a = reducirTurno(MESA_VACIA, [tarjeta()], entrada, 'operador');
    const b = reducirTurno(a, [toast('aviso', 'Usuario o credencial incorrectos')], confirmar, 'operador');
    expect(b.items[0]?.resultado).toEqual({ tipo: 'rechazada', mensaje: 'Usuario o credencial incorrectos' });
    // El reintento correcto limpia el rechazo.
    const c = reducirTurno(b, [cierre(), toast('exito', 'Listo')], confirmar, 'operador');
    expect(c.items[0]?.resultado?.tipo).toBe('confirmada');
  });

  it('cancelar la tarjeta => cancelada; cerrar otro componente lo saca de la mesa', () => {
    const a = reducirTurno(MESA_VACIA, [tarjeta()], entrada, 'operador');
    const b = reducirTurno(a, [cierre()], { tipo: 'accion', accionId: 'cancelar', intentId: 'int_1', confirma: false }, 'operador');
    expect(b.items[0]?.resultado).toEqual({ tipo: 'cancelada' });
    const k = reducirTurno(MESA_VACIA, [kpis()], entrada, 'gerente');
    expect(reducirTurno(k, [cierre('int_2', 'KpiTiles')], { tipo: 'accion', accionId: 'cerrar', intentId: 'int_2', confirma: false }, 'gerente').items).toEqual([]);
  });

  it('deducirResultado mira solo la intencion de la accion', () => {
    expect(deducirResultado([cierre('otra'), toast('exito', 'x', 'otra')], confirmar, 'int_1')).toBeUndefined();
    expect(deducirResultado([cierre(), toast('exito', 'ok')], { tipo: 'entrada' }, 'int_1')).toBeUndefined();
    expect(deducirResultado([cierre()], confirmar, 'int_1')).toEqual({ tipo: 'confirmada' });
    expect(deducirResultado([toast('error', 'El token no es válido')], confirmar, 'int_1')).toEqual({ tipo: 'rechazada', mensaje: 'El token no es válido' });
  });
});

describe('catalogo de frases: busqueda, agrupacion y sugerencias', () => {
  const todo = catalogo();

  it('sinTildes normaliza tildes, signos y mayusculas', () => {
    expect(sinTildes('¿Cuánto  VENDIMOS este mes?')).toBe('cuanto vendimos este mes');
  });

  it('filtra por todas las palabras, ignorando tildes, y busca tambien por area o rol', () => {
    expect(filtrarCatalogo(todo, '').length).toBe(todo.length);
    expect(filtrarCatalogo(todo, 'cuanto vendimos').map((e) => e.id)).toContain('ven-01');
    expect(filtrarCatalogo(todo, 'xyz-no-existe')).toEqual([]);
    const caja = filtrarCatalogo(todo, 'caja');
    expect(caja.length).toBeGreaterThan(3);
    expect(filtrarCatalogo(todo, 'tesoreria').every((e) => e.area === 'tesoreria' || sinTildes(e.texto).includes('tesoreria'))).toBe(true);
  });

  it('agrupa por area conservando el orden de aparicion', () => {
    const grupos = agruparPorArea(filtrarCatalogo(todo, ''));
    expect(grupos.length).toBeGreaterThan(5);
    expect(new Set(grupos.map((g) => g.area)).size).toBe(grupos.length);
    expect(grupos.reduce((n, g) => n + g.entradas.length, 0)).toBe(todo.length);
    expect(grupos.every((g) => g.entradas.every((e) => e.area === g.area))).toBe(true);
  });

  it('sugiere frases parecidas a un texto libre, y nada si no se parece a ninguna', () => {
    const s = sugerirFrases('cuanto vendi este mes en total', todo);
    expect(s.length).toBeGreaterThan(0);
    expect(s.length).toBeLessThanOrEqual(3);
    expect(s[0]?.id).toBe('ven-01');
    expect(sugerirFrases('zzzz qqqq', todo)).toEqual([]);
    expect(sugerirFrases('   ', todo)).toEqual([]);
  });

  it('reconoce el texto exacto de una frase con la misma normalizacion del servidor', () => {
    expect(buscarEnCatalogo('  ¿CUÁNTO vendimos este mes?  ', todo)?.id).toBe('ven-01');
    expect(buscarEnCatalogo('algo que no existe', todo)).toBeUndefined();
  });
});

describe('pasos de los recorridos', () => {
  const r = (id: string) => RECORRIDOS.find((x) => x.id === id)!;
  const conTarjeta = (resultado?: Obj) => ({ ...reducirTurno(MESA_VACIA, [tarjeta()], entrada, 'operador'), items: [{ ...reducirTurno(MESA_VACIA, [tarjeta()], entrada, 'operador').items[0]!, ...(resultado ? { resultado } : {}) }] }) as never;

  it('se marcan por lo que paso, no por clics', () => {
    const idem = r('reintento-idempotente');
    expect(pasosCumplidos(idem, { frasesEnviadas: 0, mesa: MESA_VACIA, trazaDesdeInicio: [] })).toEqual([false, false, false]);
    expect(pasosCumplidos(idem, { frasesEnviadas: 1, mesa: conTarjeta({ tipo: 'confirmada' }), trazaDesdeInicio: [] })).toEqual([true, true, false]);
    const evento = { ts: 't', trace_id: 'a', intent_id: 'b', evento: 'confirmacion_idempotente' };
    const c = pasosCumplidos(idem, { frasesEnviadas: 1, mesa: conTarjeta({ tipo: 'confirmada' }), trazaDesdeInicio: [evento] });
    expect(c).toEqual([true, true, true]);
    expect(pasoActual(c)).toBe(3);
    const mala = r('credencial-incorrecta');
    const rechazo = { ts: 't', trace_id: 'a', intent_id: 'b', evento: 'confirmacion_rechazada' };
    expect(pasosCumplidos(mala, { frasesEnviadas: 1, mesa: conTarjeta({ tipo: 'rechazada', mensaje: 'x' }), trazaDesdeInicio: [rechazo] })).toEqual([true, true, false]);
    expect(pasosCumplidos(r('kpis-del-dia'), { frasesEnviadas: 1, mesa: reducirTurno(MESA_VACIA, [kpis()], entrada, 'gerente'), trazaDesdeInicio: [] })).toEqual([true]);
  });
});

describe('resumen de un turno desde la traza', () => {
  it('sale solo de los eventos: agente, herramientas pedidas, componente elegido y hechos', () => {
    const e = (evento: string, extra: Obj = {}) => ({ ts: 't', trace_id: 'a', intent_id: 'b', evento, ...extra });
    const r = resumirTraza([
      e('agente_inicio', { agente: 'caja' }),
      e('llm_respuesta', { agente: 'caja', llamadas: ['preparar_movimiento_caja'] }),
      e('propuesta_guardada', { agente: 'caja' }),
      e('llm_respuesta', { agente: 'caja', llamadas: ['render_ui'] }),
      e('directiva_final', { agente: 'caja', componente: 'ConfirmationCard' }),
      e('confirmacion_rechazada', { codigo: 'AUTORIZACION_INVALIDA' }),
    ]);
    expect(r.agentes).toEqual(['caja']);
    expect(r.herramientas).toEqual(['preparar_movimiento_caja']);
    expect(r.componente).toBe('ConfirmationCard');
    expect(r.hechos).toEqual(['El servidor guardó una propuesta: todavía no se escribió nada.', 'El servidor rechazó la confirmación: usuario o credencial del supervisor incorrectos.']);
    expect(resumirTraza([])).toEqual({ agentes: [], herramientas: [], hechos: [] });
  });
});

// ---- Controlador contra las rutas reales ----

/** `fetch` de pruebas que atiende las rutas de la API en proceso, sin red. */
function fetchLocal(registroDeLlamadas: { url: string; cuerpo?: string }[] = []): typeof fetch {
  return (async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = String(entrada);
    registroDeLlamadas.push({ url, ...(typeof init?.body === 'string' ? { cuerpo: init.body } : {}) });
    if (url === '/api/sesion') return crearSesionRuta(new Request('http://web.test/api/sesion', { method: 'POST' }));
    const m = /^\/api\/sesion\/([^/]+)\/(mensaje|garantias|revision)$/.exec(url);
    if (!m) throw new Error(`url inesperada ${url}`);
    const ctx = { params: Promise.resolve({ id: decodeURIComponent(m[1]!) }) };
    if (m[2] === 'revision') return revisionRuta(new Request(`http://web.test${url}`, { method: 'POST' }), ctx);
    return m[2] === 'mensaje' ? mensajeRuta(new Request(`http://web.test${url}`, { method: 'POST', body: init?.body as string }), ctx) : garantiasRuta(new Request(`http://web.test${url}`), ctx);
  }) as typeof fetch;
}

const tarjetaAbierta = (e: EstadoApp) => e.mesa.items.find((i) => i.sobre['component'] === 'ConfirmationCard');
const FRASE_EGRESO = 'sacá 800 de la caja para pagarle a un flete';

/** Simula lo que hace la ConfirmationCard al confirmar: arma el ui.action con el token que vive en el sobre. */
function accionConfirmar(e: EstadoApp, stepUp?: Obj, clave = 'idk_prueba_0001'): Obj {
  const sobre = tarjetaAbierta(e)!.sobre;
  const data = sobre['data'] as Obj;
  return { v: '1.1', type: 'ui.action', message_id: `m_${clave}`, intent_id: sobre['intent_id'], action_id: 'confirmar', proposal_id: data['proposal_id'], confirmation: { confirmation_token: data['confirmation_token'], idempotency_key: clave, ...(stepUp ? { step_up: stepUp } : {}) } };
}

describe('Controlador', () => {
  it('crea la sesion, se presenta con client.hello y alinea su reloj con el del servidor', async () => {
    const llamadas: { url: string; cuerpo?: string }[] = [];
    const c = new Controlador({ fetch: fetchLocal(llamadas), ahora: Date.now });
    await c.iniciar();
    expect(c.obtener().fase).toBe('lista');
    expect(c.obtener().sesion?.recorridos).toHaveLength(4);
    const hola = JSON.parse(llamadas.find((l) => l.url.endsWith('/mensaje'))!.cuerpo!) as { mensaje: Obj };
    expect(hola.mensaje['type']).toBe('client.hello');
    expect((hola.mensaje['supported_components'] as Obj)['ConfirmationCard']).toEqual(expect.any(Array));
    // El reloj de la pantalla va con el del ERP sintetico (31/03/2026), no con el del navegador.
    expect(new Date(c.reloj()).toISOString().slice(0, 10)).toBe('2026-03-31');
    await c.iniciar();
    expect(llamadas.filter((l) => l.url === '/api/sesion')).toHaveLength(1);
  });

  it('egreso con supervisor de punta a punta: tarjeta, rechazo, reintento correcto, traza en vivo y garantias', async () => {
    const c = new Controlador({ fetch: fetchLocal(), ahora: Date.now });
    await c.iniciar();
    await c.enviarFrase(FRASE_EGRESO);
    let e = c.obtener();
    expect(e.rol).toBe('operador');
    expect(e.turnos).toHaveLength(1);
    expect(e.turnos[0]).toMatchObject({ tipo: 'frase', estado: 'listo', texto: FRASE_EGRESO });
    expect(e.turnos[0]?.resumen).toMatchObject({ agentes: ['caja'], componente: 'ConfirmationCard' });
    expect(e.traza.length).toBeGreaterThan(3);
    expect(tarjetaAbierta(e)?.rol).toBe('operador');
    expect(e.garantias?.todasOk).toBe(true);
    // La tarjeta nace con su vencimiento en el futuro respecto del reloj de la pantalla.
    const expira = Date.parse(String((tarjetaAbierta(e)!.sobre['data'] as Obj)['expira_en']));
    expect(expira - c.reloj()).toBeGreaterThan(8 * 60_000);

    await c.enviarDesdeComponente(accionConfirmar(e, { usuario: 'supervisor1', pin: '0000' }) as never);
    e = c.obtener();
    expect(tarjetaAbierta(e)?.resultado).toMatchObject({ tipo: 'rechazada', mensaje: expect.stringContaining('incorrectos') });
    expect(e.garantias?.escriturasConfirmadas).toBe(0);
    expect(e.turnos.at(-1)?.texto).not.toContain('0000');

    await c.enviarDesdeComponente(accionConfirmar(e, { usuario: 'supervisor1', pin: PIN_SUPERVISOR_DE_PRUEBA }) as never);
    e = c.obtener();
    expect(tarjetaAbierta(e)?.resultado?.tipo).toBe('confirmada');
    expect(e.mesa.avisos).toHaveLength(1);
    expect(e.garantias).toMatchObject({ todasOk: true, escriturasConfirmadas: 1 });
    // Una confirmacion con credenciales nunca se guarda para reenviarla.
    expect(e.puedeReenviar).toBe(false);
    // La traza que se ve es la que mando el servidor, sin secretos.
    const crudo = e.traza.map((x) => JSON.stringify(x)).join('\n');
    expect(crudo).not.toContain(JSON.stringify(PIN_SUPERVISOR_DE_PRUEBA));
    expect(crudo).not.toContain(String((tarjetaAbierta(e)!.sobre['data'] as Obj)['confirmation_token']));
  });

  it('reintento idempotente: reenvia el MISMO mensaje, avisa y el contador de escrituras no cambia', async () => {
    const llamadas: { url: string; cuerpo?: string }[] = [];
    const c = new Controlador({ fetch: fetchLocal(llamadas), ahora: Date.now });
    await c.iniciar();
    await c.enviarFrase('registrá un egreso de caja de 85 por limpieza');
    await c.enviarDesdeComponente(accionConfirmar(c.obtener(), undefined, 'idk_reintento_abc') as never);
    expect(c.obtener().garantias?.escriturasConfirmadas).toBe(1);
    expect(c.obtener().puedeReenviar).toBe(true);

    await c.reenviarConfirmacion();
    const e = c.obtener();
    const confirmaciones = llamadas.filter((l) => l.cuerpo?.includes('idk_reintento_abc')).map((l) => l.cuerpo);
    expect(confirmaciones).toHaveLength(2);
    expect(confirmaciones[0]).toBe(confirmaciones[1]);
    expect(e.avisosMesa.map((a) => a.codigo)).toEqual(['CONFIRMACION_REPETIDA']);
    expect(e.garantias?.escriturasConfirmadas).toBe(1);
    expect(e.escriturasAntes).toBe(1);
    expect(e.garantias?.todasOk).toBe(true);
  });

  it('texto libre sin guion: aviso SIN_GUION con frases parecidas, sin tocar la mesa', async () => {
    const c = new Controlador({ fetch: fetchLocal(), ahora: Date.now });
    await c.iniciar();
    await c.enviarFrase('resumen del día');
    const antes = c.obtener().mesa;
    await c.enviarFrase('cuanto vendi este mes en total');
    const t = c.obtener().turnos.at(-1)!;
    expect(t.avisos.map((a) => a.codigo)).toEqual(['SIN_GUION']);
    expect(t.sugerencias.map((s) => s.id)).toContain('ven-01');
    expect(c.obtener().mesa.items).toEqual(antes.items);
  });

  it('responder una aclaracion cuyo guion termino da un aviso claro en la conversacion, no un error', async () => {
    const c = new Controlador({ fetch: fetchLocal(), ahora: Date.now });
    await c.iniciar();
    await c.enviarFrase(catalogo().find((g) => g.id === 'sto-05')!.texto);
    const aclaracion = c.obtener().mesa.items.find((i) => i.sobre['component'] === 'Clarification')!;
    const opcion = ((aclaracion.sobre['data'] as Obj)['opciones'] as Obj[])[0]!['id'];
    await c.enviarDesdeComponente({ v: '1.1', type: 'ui.action', message_id: 'm_elegir_001', intent_id: aclaracion.intentId, action_id: 'elegir', option_id: opcion } as never);
    const t = c.obtener().turnos.at(-1)!;
    expect(t.estado).toBe('listo');
    expect(t.avisos.map((a) => a.codigo)).toEqual(['GUION_TERMINADO']);
    expect(t.texto).toMatch(/^Elegí «/);
  });

  it('recuperacion ante 410: avisa, crea otra sesion sola y reintenta la frase', async () => {
    const c = new Controlador({ fetch: fetchLocal(), ahora: Date.now });
    await c.iniciar();
    const primera = c.obtener().sesion!.sesionId;
    await c.enviarFrase('resumen del día');
    expect(c.obtener().mesa.items).toHaveLength(1);
    // El servidor "se reinicio": la sesion ya no existe.
    await reiniciarRegistro();
    await c.enviarFrase(FRASE_EGRESO);
    const e = c.obtener();
    expect(e.avisoSesion).toBe('La sesión de demo se reinició; empezamos una nueva.');
    expect(e.sesion?.sesionId).not.toBe(primera);
    expect(registro().obtener(e.sesion!.sesionId)).toBeDefined();
    expect(e.fase).toBe('lista');
    expect(e.ocupado).toBe(false);
    // La frase se reintento en la sesion nueva: hay tarjeta, y el turno perdido quedo marcado.
    expect(tarjetaAbierta(e)).toBeDefined();
    expect(e.turnos.some((t) => t.estado === 'error')).toBe(true);
    expect(e.turnos.at(-1)).toMatchObject({ estado: 'listo', texto: FRASE_EGRESO });
  });

  it('una accion sobre una tarjeta de una sesion que murio NO se reintenta: la propuesta ya no existe', async () => {
    const llamadas: { url: string; cuerpo?: string }[] = [];
    const c = new Controlador({ fetch: fetchLocal(llamadas), ahora: Date.now });
    await c.iniciar();
    await c.enviarFrase(FRASE_EGRESO);
    const accion = accionConfirmar(c.obtener(), { usuario: 'supervisor1', pin: PIN_SUPERVISOR_DE_PRUEBA });
    await reiniciarRegistro();
    await c.enviarDesdeComponente(accion as never);
    const e = c.obtener();
    expect(e.avisoSesion).toContain('se reinició');
    expect(e.mesa.items).toEqual([]);
    expect(llamadas.filter((l) => l.cuerpo?.includes(JSON.stringify(PIN_SUPERVISOR_DE_PRUEBA)))).toHaveLength(1);
  });

  it('reiniciar descarta todo y arma una sesion nueva', async () => {
    const c = new Controlador({ fetch: fetchLocal(), ahora: Date.now });
    await c.iniciar();
    await c.enviarFrase('resumen del día');
    const id = c.obtener().sesion!.sesionId;
    await c.reiniciar();
    const e = c.obtener();
    expect(e.sesion?.sesionId).not.toBe(id);
    expect(e.turnos).toEqual([]);
    // Solo queda la traza de la revision automatica de la sesion nueva (iniciada por el servidor).
    expect(e.traza.every((ev) => ev['iniciada_por'] === 'servidor')).toBe(true);
    expect(e.mesa.items).toEqual([]);
  });

  it('si el servidor no responde, la pantalla lo dice y deja reintentar', async () => {
    const c = new Controlador({ fetch: (async () => Response.json({ codigo: 'ERROR_INTERNO', mensaje: 'Algo falló en el servidor. Probá de nuevo.' }, { status: 500 })) as typeof fetch, ahora: Date.now });
    await c.iniciar();
    expect(c.obtener()).toMatchObject({ fase: 'error', error: 'Algo falló en el servidor. Probá de nuevo.' });
  });

  it('iniciarRecorrido manda la frase con el rol del recorrido', async () => {
    const c = new Controlador({ fetch: fetchLocal(), ahora: Date.now });
    await c.iniciar();
    await c.iniciarRecorrido(RECORRIDOS.find((r) => r.id === 'kpis-del-dia')!);
    const e = c.obtener();
    expect(e.rol).toBe('gerente');
    expect(e.recorrido?.id).toBe('kpis-del-dia');
    expect(e.mesa.items.map((i) => i.sobre['component'])).toEqual(['KpiTiles']);
  });
});

describe('Controlador: parte del dia', () => {
  const listo = (e: EstadoApp) => {
    expect(e.parte.estado).toBe('listo');
    return e.parte as Extract<EstadoApp['parte'], { estado: 'listo' }>;
  };

  it('al abrir ya trae el parte del servidor y su traza automatica en la cinta, sin turnos de la persona', async () => {
    const c = new Controlador({ fetch: fetchLocal(), ahora: Date.now });
    await c.iniciar();
    const e = c.obtener();
    expect(listo(e).fecha).toBe('31/03/2026');
    expect(listo(e).avisos.length).toBeGreaterThan(10);
    expect(e.turnos).toEqual([]);
    expect(e.traza.length).toBeGreaterThan(3);
    expect(e.traza.every((ev) => ev['iniciada_por'] === 'servidor')).toBe(true);
    expect(e.accionesHechas).toEqual([]);
    expect(e.garantias).toBeUndefined();
  });

  it('tocar una recomendacion manda la tool y los args tal cual los dio el servidor, como turno de la persona con su rol', async () => {
    const llamadas: { url: string; cuerpo?: string }[] = [];
    const c = new Controlador({ fetch: fetchLocal(llamadas), ahora: Date.now });
    await c.iniciar();
    const aviso = listo(c.obtener()).avisos.find((a) => a.id === 'alerta_vencimiento_fpr_0008')!;
    const accion = aviso.acciones[0]!;
    await c.accionarDesdeParte(accion, aviso.titulo);
    const e = c.obtener();
    const enviado = JSON.parse(llamadas.filter((l) => l.url.endsWith('/mensaje')).at(-1)!.cuerpo!) as { rol: string; mensaje: Obj };
    expect(enviado.rol).toBe('gerente');
    expect(enviado.mensaje['comando']).toEqual({ tool: accion.tool, args: accion.args });
    expect(e.turnos).toHaveLength(1);
    expect(e.turnos[0]).toMatchObject({ desdeParte: true, rol: 'gerente', estado: 'listo', texto: `Preparar el pago: ${aviso.titulo}` });
    expect(tarjetaAbierta(e)?.rol).toBe('gerente');
    expect(e.garantias?.todasOk).toBe(true);
    expect(e.accionEnCurso).toBeUndefined();
    expect(e.ocupado).toBe(false);
  });

  it('un aviso queda hecho SOLO cuando el servidor confirma la propuesta: preparar, cancelar o una credencial incorrecta no lo marcan', async () => {
    const c = new Controlador({ fetch: fetchLocal(), ahora: Date.now });
    await c.iniciar();
    const aviso = listo(c.obtener()).avisos.find((a) => a.id === 'alerta_vencimiento_fpr_0008')!;
    const accion = aviso.acciones[0]!;
    await c.accionarDesdeParte(accion, aviso.titulo);
    expect(c.obtener().accionesHechas).toEqual([]);
    const data = tarjetaAbierta(c.obtener())!.sobre['data'] as Obj;
    const stepUp = data['step_up'] === 'supervisor' ? { usuario: 'supervisor1', pin: '0000' } : undefined;
    if (stepUp) {
      await c.enviarDesdeComponente(accionConfirmar(c.obtener(), stepUp, 'idk_parte_0001') as never);
      expect(tarjetaAbierta(c.obtener())?.resultado?.tipo).toBe('rechazada');
      expect(c.obtener().accionesHechas).toEqual([]);
    }
    await c.enviarDesdeComponente(accionConfirmar(c.obtener(), stepUp ? { usuario: 'supervisor1', pin: PIN_SUPERVISOR_DE_PRUEBA } : undefined, 'idk_parte_0002') as never);
    expect(tarjetaAbierta(c.obtener())?.resultado?.tipo).toBe('confirmada');
    expect(c.obtener().accionesHechas).toEqual([accion.id]);
    expect(c.obtener().garantias?.escriturasConfirmadas).toBe(1);
    // Seguir con otra cosa no lo des-marca.
    await c.enviarFrase('resumen del día');
    expect(c.obtener().accionesHechas).toEqual([accion.id]);
  });

  it('una recomendacion de lectura no se marca hecha ni escribe nada', async () => {
    const c = new Controlador({ fetch: fetchLocal(), ahora: Date.now });
    await c.iniciar();
    const aviso = listo(c.obtener()).avisos.find((a) => a.id === 'alerta_limite_cli_07')!;
    await c.accionarDesdeParte(aviso.acciones[0]!, aviso.titulo);
    const e = c.obtener();
    expect(e.mesa.items.map((i) => i.sobre['component'])).toEqual(['DetailCard']);
    expect(e.mesa.items[0]?.rol).toBe('lectura');
    expect(e.accionesHechas).toEqual([]);
    expect(e.garantias?.escriturasConfirmadas).toBe(0);
  });

  it('reintentar la revision vuelve a pedirla; si falla queda el error y la app sigue usable', async () => {
    let fallar = true;
    const base = fetchLocal();
    const c = new Controlador({ fetch: (async (u: RequestInfo | URL, i?: RequestInit) => (String(u).endsWith('/revision') && fallar ? Response.json({ codigo: 'ERROR_INTERNO', mensaje: 'Algo falló en el servidor. Probá de nuevo.' }, { status: 500 }) : base(u, i))) as typeof fetch, ahora: Date.now });
    await c.iniciar();
    await c.reintentarRevision();
    expect(c.obtener().parte).toEqual({ estado: 'error', mensaje: 'Algo falló en el servidor. Probá de nuevo.' });
    await c.enviarFrase('resumen del día');
    expect(c.obtener().mesa.items.map((i) => i.sobre['component'])).toEqual(['KpiTiles']);
    fallar = false;
    const trazaAntes = c.obtener().traza.length;
    await c.reintentarRevision();
    expect(listo(c.obtener()).avisos.length).toBeGreaterThan(10);
    expect(c.obtener().traza.length).toBeGreaterThan(trazaAntes);
  });
});
