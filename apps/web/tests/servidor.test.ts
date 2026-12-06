// @vitest-environment node
import { ContractValidator } from '@agentic-erp/core';
import { PIN_SUPERVISOR_DE_PRUEBA } from '@ejemplo/erp-sintetico';
import { afterEach, describe, expect, it } from 'vitest';
import { POST as crearSesionRuta } from '../app/api/sesion/route';
import { GET as garantiasRuta } from '../app/api/sesion/[id]/garantias/route';
import { POST as mensajeRuta } from '../app/api/sesion/[id]/mensaje/route';
import { buscarFrase, catalogo, guionDeFrase, normalizarTexto, RECORRIDOS } from '../lib/servidor/catalogo';
import { directorioContratos } from '../lib/servidor/contratos';
import { estadoModoReal } from '../lib/servidor/modoReal';
import { crearRelojDeSesion, INICIO_RELOJ_ERP, RegistroSesiones, registro, reiniciarRegistro, SesionWeb } from '../lib/servidor/sesiones';
import type { LineaNdjson, RespuestaCrearSesion, RespuestaGarantias } from '../lib/servidor/tipos';

type Obj = Record<string, unknown>;

const validador = new ContractValidator(directorioContratos());
afterEach(async () => {
  await reiniciarRegistro();
});

const ctxDe = (id: string) => ({ params: Promise.resolve({ id }) });

async function nueva(): Promise<RespuestaCrearSesion> {
  const res = await crearSesionRuta(new Request('http://web.test/api/sesion', { method: 'POST' }));
  expect(res.status).toBe(201);
  return (await res.json()) as RespuestaCrearSesion;
}

async function leerLineas(res: Response): Promise<LineaNdjson[]> {
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toContain('application/x-ndjson');
  const texto = await res.text();
  return texto
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as LineaNdjson);
}

const enviarCrudo = (id: string, cuerpo: string): Promise<Response> => mensajeRuta(new Request('http://web.test/api/sesion/x/mensaje', { method: 'POST', body: cuerpo }), ctxDe(id));
const enviar = (id: string, rol: string, mensaje: Obj): Promise<Response> => enviarCrudo(id, JSON.stringify({ rol, mensaje }));

let contador = 0;
const texto = (text: string): Obj => ({ v: '1.0', type: 'user.input', message_id: `m_${++contador}`, text });

const sobresDe = (lineas: LineaNdjson[]): Obj[] => lineas.flatMap((l) => (l.tipo === 'sobre' ? [l.sobre] : []));
const avisosDe = (lineas: LineaNdjson[]) => lineas.flatMap((l) => (l.tipo === 'aviso' ? [l] : []));
const trazasDe = (lineas: LineaNdjson[]) => lineas.flatMap((l) => (l.tipo === 'traza' ? [l.evento] : []));
const tarjetaDe = (sobres: Obj[]): Obj => sobres.find((s) => s['component'] === 'ConfirmationCard')!;
const toastDe = (sobres: Obj[]): Obj => (sobres.find((s) => s['component'] === 'StatusToast') as Obj).data as Obj;

function confirmar(tarjeta: Obj, pin: string | undefined, claveIdempotencia = `idk_${++contador}_demo`): Obj {
  const data = tarjeta['data'] as Obj;
  return {
    v: '1.1',
    type: 'ui.action',
    message_id: `m_${++contador}`,
    intent_id: tarjeta['intent_id'],
    action_id: 'confirmar',
    proposal_id: data['proposal_id'],
    confirmation: { confirmation_token: data['confirmation_token'], idempotency_key: claveIdempotencia, ...(pin ? { step_up: { usuario: 'supervisor1', pin } } : {}) },
  };
}

const movimientos = (id: string): number => registro().obtener(id)!.despliegue.erp.datos.movimientos.length;
const validos = (sobres: Obj[]): void => {
  for (const s of sobres) expect(validador.validarSobre(s), JSON.stringify(s['component'])).toEqual({ ok: true, errores: [] });
};

describe('POST /api/sesion', () => {
  it('devuelve id opaco, catalogo, recorridos, roles, credenciales de demo y estado del modo real', async () => {
    const s = await nueva();
    expect(s.sesionId).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(s.roles).toEqual(expect.arrayContaining(['operador', 'supervisor', 'gerente']));
    expect(s.credencialesDemo).toEqual({ rol: 'supervisor', usuario: 'supervisor1', pin: PIN_SUPERVISOR_DE_PRUEBA });
    expect(s.modoReal.activo).toBe(false);
    expect(s.guiones.length).toBeGreaterThan(60);
    expect(s.recorridos.map((r) => r.id)).toEqual(['egreso-con-supervisor', 'credencial-incorrecta', 'reintento-idempotente', 'kpis-del-dia']);
    const egreso = s.guiones.find((g) => g.id === 'caj-05')!;
    expect(egreso).toMatchObject({ rol: 'operador', area: 'caja', componente: 'ConfirmationCard', stepUp: true });
    expect(egreso.recorridos).toEqual(['egreso-con-supervisor', 'credencial-incorrecta']);
    for (const r of RECORRIDOS) expect(s.guiones.some((g) => g.id === r.guionId)).toBe(true);
  });

  it('cada sesion tiene su propio ERP', async () => {
    const a = await nueva();
    const b = await nueva();
    expect(registro().obtener(a.sesionId)!.despliegue.erp).not.toBe(registro().obtener(b.sesionId)!.despliegue.erp);
  });
});

describe('reloj de la sesion', () => {
  it('arranca en la fecha de referencia del ERP y avanza con el tiempo real transcurrido', () => {
    let real = 5_000_000;
    const reloj = crearRelojDeSesion(() => real);
    expect(reloj().toISOString()).toBe('2026-03-31T12:00:00.000Z');
    real += 90_000;
    expect(reloj().getTime()).toBe(INICIO_RELOJ_ERP + 90_000);
  });

  it('el servidor informa su hora al crear la sesion y en la linea fin, y la tarjeta vence en el futuro de ESA hora', async () => {
    const s = await nueva();
    expect(Date.parse(s.horaServidor)).toBeGreaterThanOrEqual(INICIO_RELOJ_ERP);
    expect(s.usuarios).toEqual(expect.arrayContaining([{ rol: 'supervisor', usuario: 'supervisor1' }]));
    const lineas = await leerLineas(await enviar(s.sesionId, 'operador', texto('sacá 800 de la caja para pagarle a un flete')));
    const fin = lineas.at(-1);
    expect(fin?.tipo).toBe('fin');
    const hora = Date.parse((fin as { horaServidor: string }).horaServidor);
    const expira = Date.parse(String((tarjetaDe(sobresDe(lineas))['data'] as Obj)['expira_en']));
    expect(hora).toBeGreaterThanOrEqual(Date.parse(s.horaServidor));
    expect(expira - hora).toBeGreaterThan(8 * 60_000);
    expect(expira - hora).toBeLessThanOrEqual(10 * 60_000);
  });
});

describe('recorridos con el supervisor', () => {
  it('egreso: frase -> tarjeta con step_up y total -> credencial correcta -> toast de exito y un movimiento nuevo', async () => {
    const { sesionId } = await nueva();
    const inicio = movimientos(sesionId);
    const l1 = await leerLineas(await enviar(sesionId, 'operador', texto('sacá 800 de la caja para pagarle a un flete')));
    const sobres1 = sobresDe(l1);
    validos(sobres1);
    const tarjeta = tarjetaDe(sobres1);
    const data = tarjeta['data'] as Obj;
    expect(data['step_up']).toBe('supervisor');
    expect(data['total']).toEqual({ monto: '800.00', moneda: 'USD' });
    expect(typeof data['confirmation_token']).toBe('string');
    expect(movimientos(sesionId)).toBe(inicio);
    expect(l1.at(-1)).toEqual({ tipo: 'fin', horaServidor: expect.any(String) });
    expect(trazasDe(l1).map((e) => e.evento)).toEqual(expect.arrayContaining(['intencion_inicio', 'tool_llamada']));

    const l2 = await leerLineas(await enviar(sesionId, 'operador', confirmar(tarjeta, PIN_SUPERVISOR_DE_PRUEBA)));
    const sobres2 = sobresDe(l2);
    validos(sobres2);
    expect(toastDe(sobres2)['nivel']).not.toBe('error');
    expect(movimientos(sesionId)).toBe(inicio + 1);
  });

  it('credencial incorrecta: rechazo, la propuesta sigue abierta, ningun movimiento y el reintento correcto funciona', async () => {
    const { sesionId } = await nueva();
    const inicio = movimientos(sesionId);
    const tarjeta = tarjetaDe(sobresDe(await leerLineas(await enviar(sesionId, 'operador', texto('sacá 800 de la caja para pagarle a un flete')))));

    const l1 = await leerLineas(await enviar(sesionId, 'operador', confirmar(tarjeta, '0000')));
    const sobres1 = sobresDe(l1);
    validos(sobres1);
    expect(toastDe(sobres1)).toMatchObject({ nivel: 'aviso', mensaje: expect.stringContaining('incorrectos') });
    expect(movimientos(sesionId)).toBe(inicio);
    // La tarjeta sigue abierta: el rechazo es corregible y la propuesta no se consumio.
    expect(trazasDe(l1).some((e) => e.evento === 'confirmacion_rechazada' && e['codigo'] === 'AUTORIZACION_INVALIDA')).toBe(true);

    const l2 = await leerLineas(await enviar(sesionId, 'operador', confirmar(tarjeta, PIN_SUPERVISOR_DE_PRUEBA)));
    expect(toastDe(sobresDe(l2))['nivel']).not.toBe('error');
    expect(movimientos(sesionId)).toBe(inicio + 1);
  });

  it('reintento idempotente: la misma idempotency_key dos veces deja un solo movimiento y la segunda se marca idempotente', async () => {
    const { sesionId } = await nueva();
    const inicio = movimientos(sesionId);
    const tarjeta = tarjetaDe(sobresDe(await leerLineas(await enviar(sesionId, 'operador', texto('registrá un egreso de caja de 85 por limpieza')))));
    expect([undefined, 'none']).toContain((tarjeta['data'] as Obj)['step_up']);
    const mensaje = confirmar(tarjeta, undefined, 'idk_reintento_0001');

    const l1 = await leerLineas(await enviar(sesionId, 'operador', mensaje));
    expect(movimientos(sesionId)).toBe(inicio + 1);
    expect(trazasDe(l1).some((e) => e.evento === 'confirmacion_aplicada' && e['idempotente'] === false)).toBe(true);

    const l2 = await leerLineas(await enviar(sesionId, 'operador', { ...mensaje, message_id: 'm_reenvio' }));
    validos(sobresDe(l2));
    expect(movimientos(sesionId)).toBe(inicio + 1);
    expect(trazasDe(l2).map((e) => e.evento)).toContain('confirmacion_idempotente');
    expect(avisosDe(l2)).toEqual([{ tipo: 'aviso', codigo: 'CONFIRMACION_REPETIDA', mensaje: expect.any(String) }]);
    expect(avisosDe(l1)).toEqual([]);
    expect(toastDe(sobresDe(l2))['nivel']).toBe('exito');
  });

  it('KPIs del dia: resumen del dia devuelve KpiTiles del dia de referencia', async () => {
    const { sesionId } = await nueva();
    const sobres = sobresDe(await leerLineas(await enviar(sesionId, 'gerente', texto('resumen del día'))));
    validos(sobres);
    const kpis = sobres.find((s) => s['component'] === 'KpiTiles')!;
    expect(kpis).toBeDefined();
    expect((kpis['data'] as Obj)['periodo']).toMatchObject({ desde: '2026-03-31', hasta: '2026-03-31' });
  });
});

describe('texto libre y errores', () => {
  it('texto sin guion: aviso SIN_GUION y cero llamadas al modelo', async () => {
    const { sesionId } = await nueva();
    const lineas = await leerLineas(await enviar(sesionId, 'operador', texto('contame un chiste sobre inventarios')));
    expect(lineas).toEqual([{ tipo: 'aviso', codigo: 'SIN_GUION', mensaje: expect.any(String) }, { tipo: 'fin', horaServidor: expect.any(String) }]);
    const sw = registro().obtener(sesionId)!;
    expect(sw.proveedor.llamadas).toBe(0);
    // Lo unico que hay en la traza es la revision automatica de la apertura: el texto sin guion no registro nada.
    expect(sw.traza.eventos.every((e) => e['iniciada_por'] === 'servidor')).toBe(true);
  });

  it('responder una aclaracion o un formulario cuyo guion ya termino da GUION_TERMINADO y no toca el modelo', async () => {
    const { sesionId } = await nueva();
    const sw = registro().obtener(sesionId)!;
    const aclaracion = sobresDe(await leerLineas(await enviar(sesionId, 'operador', texto(catalogo().find((g) => g.id === 'sto-05')!.texto)))).find((s) => s['component'] === 'Clarification')!;
    const llamadas = sw.proveedor.llamadas;
    const opcion = ((aclaracion['data'] as Obj)['opciones'] as Obj[])[0]!['id'];
    const elegir = { v: '1.1', type: 'ui.action', message_id: 'm_elegir', intent_id: aclaracion['intent_id'], action_id: 'elegir', option_id: opcion };
    const l1 = await leerLineas(await enviar(sesionId, 'operador', elegir));
    expect(l1).toEqual([{ tipo: 'aviso', codigo: 'GUION_TERMINADO', mensaje: expect.stringContaining('termina acá') }, { tipo: 'fin', horaServidor: expect.any(String) }]);
    const formulario = { v: '1.1', type: 'user.input', message_id: 'm_form', text: 'Completé el formulario.', context: { respuesta_formulario: { intent_id: 'int_x', valores: { cantidad: 3 } } } };
    const l2 = await leerLineas(await enviar(sesionId, 'operador', formulario));
    expect(avisosDe(l2).map((a) => a.codigo)).toEqual(['GUION_TERMINADO']);
    expect(sw.proveedor.llamadas).toBe(llamadas);
  });

  it('la frase se reconoce sin importar mayusculas, espacios ni signos finales', () => {
    expect(buscarFrase('  SACÁ   800 de la caja para pagarle a un flete!! ')?.id).toBe('caj-05');
    expect(buscarFrase('¿Cuánto vendimos este mes?')?.id).toBe('ven-01');
    expect(normalizarTexto('Hola, ¿me ayudás?')).toBe('hola, ¿me ayudás');
    expect(buscarFrase('algo que no existe')).toBeUndefined();
  });

  it('sesion inexistente: 410 SESION_REINICIADA en mensaje y en garantias', async () => {
    for (const res of [await enviar('no-existe', 'operador', texto('hola')), await garantiasRuta(new Request('http://web.test/g'), ctxDe('no-existe'))]) {
      expect(res.status).toBe(410);
      expect(await res.json()).toEqual({ codigo: 'SESION_REINICIADA', mensaje: expect.any(String) });
    }
  });

  it('valida cuerpo, rol y mensaje con errores {codigo,mensaje}', async () => {
    const { sesionId } = await nueva();
    const casos: [Response, number, string][] = [
      [await enviarCrudo(sesionId, 'no es json'), 400, 'CUERPO_INVALIDO'],
      [await enviarCrudo(sesionId, '[]'), 400, 'CUERPO_INVALIDO'],
      [await enviar(sesionId, 'admin', texto('hola')), 400, 'ROL_INVALIDO'],
      [await enviar(sesionId, 'operador', { v: '1.0', type: 'nada' }), 400, 'MENSAJE_INVALIDO'],
      [await enviarCrudo(sesionId, JSON.stringify({ rol: 'operador', mensaje: texto('x'.repeat(40_000)) })), 413, 'CUERPO_MUY_GRANDE'],
    ];
    for (const [res, status, codigo] of casos) {
      expect(res.status).toBe(status);
      const cuerpo = (await res.json()) as Obj;
      expect(Object.keys(cuerpo).sort()).toEqual(['codigo', 'mensaje']);
      expect(cuerpo['codigo']).toBe(codigo);
    }
  });

  it('modo directo y client.hello pasan por Sesion.manejar sin guion ni modelo', async () => {
    const { sesionId } = await nueva();
    const hola = await leerLineas(await enviar(sesionId, 'gerente', { v: '1.0', type: 'client.hello', message_id: 'h1' }));
    expect(hola).toEqual([{ tipo: 'fin', horaServidor: expect.any(String) }]);
    const directo = sobresDe(await leerLineas(await enviar(sesionId, 'gerente', { v: '1.1', type: 'user.input', message_id: 'd1', comando: { tool: 'resumen_gestion', args: {} } })));
    validos(directo);
    expect(directo.some((s) => s['component'] === 'KpiTiles')).toBe(true);
    expect(registro().obtener(sesionId)!.proveedor.llamadas).toBe(0);
  });

  it('un guion a medio consumir no contamina el turno siguiente', async () => {
    const { sesionId } = await nueva();
    const sw = registro().obtener(sesionId)!;
    // Queda cargado (y sin consumir) el guion del egreso de otra frase anterior.
    sw.proveedor.cargarGuion(guionDeFrase(buscarFrase('sacá 800 de la caja para pagarle a un flete')!));
    const l = await leerLineas(await enviar(sesionId, 'gerente', texto('resumen del día')));
    expect(sobresDe(l).some((s) => s['component'] === 'KpiTiles')).toBe(true);
    expect(avisosDe(l)).toEqual([]);
    expect(sw.proveedor.herramientasPedidas).toEqual(['resumen_gestion', 'render_ui']);
  });
});

describe('seguridad y garantias', () => {
  it('tras el recorrido del supervisor ni el modelo ni la traza vieron el token ni la credencial, y /garantias da todo en verde', async () => {
    const { sesionId } = await nueva();
    const lineas: LineaNdjson[] = [];
    const l1 = await leerLineas(await enviar(sesionId, 'operador', texto('sacá 800 de la caja para pagarle a un flete')));
    const tarjeta = tarjetaDe(sobresDe(l1));
    const token = String((tarjeta['data'] as Obj)['confirmation_token']);
    lineas.push(...l1, ...(await leerLineas(await enviar(sesionId, 'operador', confirmar(tarjeta, '0000')))), ...(await leerLineas(await enviar(sesionId, 'operador', confirmar(tarjeta, PIN_SUPERVISOR_DE_PRUEBA)))));

    const sw = registro().obtener(sesionId)!;
    expect(token.length).toBeGreaterThan(16);
    const visto = JSON.stringify(sw.proveedor.peticiones);
    for (const secreto of [token, JSON.stringify(PIN_SUPERVISOR_DE_PRUEBA), JSON.stringify('0000'), 'confirmation_token']) expect(visto).not.toContain(secreto);
    expect(sw.proveedor.herramientasPedidas.some((n) => n.startsWith('confirmar_'))).toBe(false);
    const trazaAlCliente = JSON.stringify(trazasDe(lineas));
    for (const secreto of [token, JSON.stringify(PIN_SUPERVISOR_DE_PRUEBA), JSON.stringify('0000')]) {
      expect(trazaAlCliente).not.toContain(secreto);
      expect(sw.traza.serializado()).not.toContain(secreto);
    }
    // El token SI viaja a la superficie dentro del sobre (contrato: x-hidden).
    expect(JSON.stringify(sobresDe(l1))).toContain(token);

    const res = await garantiasRuta(new Request('http://web.test/g'), ctxDe(sesionId));
    expect(res.status).toBe(200);
    const crudo = await res.text();
    const g = JSON.parse(crudo) as RespuestaGarantias;
    expect(g.todasOk).toBe(true);
    expect(g.garantias.length).toBeGreaterThanOrEqual(4);
    expect(g.garantias.every((x) => x.ok)).toBe(true);
    expect(g.escriturasConfirmadas).toBe(1);
    expect(g.llamadasAlModelo).toBeGreaterThan(0);
    for (const secreto of [token, PIN_SUPERVISOR_DE_PRUEBA, '0000']) expect(crudo).not.toContain(secreto);
    expect(Object.keys(g).sort()).toEqual(['escriturasConfirmadas', 'garantias', 'llamadasAlModelo', 'todasOk', 'turnos']);
  });

  it('las garantias detectan una filtracion (no son texto fijo)', async () => {
    const { sesionId } = await nueva();
    const tarjeta = tarjetaDe(sobresDe(await leerLineas(await enviar(sesionId, 'operador', texto('sacá 800 de la caja para pagarle a un flete')))));
    const sw = registro().obtener(sesionId)!;
    sw.proveedor.peticiones.push({ system: '', messages: [{ role: 'user', text: String((tarjeta['data'] as Obj)['confirmation_token']) }], tools: [], toolMode: 'auto', etiqueta: 'prueba' });
    const g = (await (await garantiasRuta(new Request('http://web.test/g'), ctxDe(sesionId))).json()) as RespuestaGarantias;
    expect(g.garantias.find((x) => x.id === 'modelo-sin-secretos')!.ok).toBe(false);
    expect(g.todasOk).toBe(false);
  });
});

describe('modo real', () => {
  const completo = { AGENTIC_WEB_MODO_REAL: '1', LLM_BASE_URL: 'https://llm.example/v1', LLM_API_KEY: 'k', LLM_MODEL: 'm' };
  it('con opt-in y LLM_* completos, en local, esta disponible', () => {
    expect(estadoModoReal(completo).disponible).toBe(true);
  });
  it('con VERCEL definida nunca esta disponible, aunque esten el opt-in y las LLM_*', () => {
    expect(estadoModoReal({ ...completo, VERCEL: '1' }).disponible).toBe(false);
    expect(estadoModoReal({ ...completo, VERCEL_ENV: 'production' }).disponible).toBe(false);
  });
  it('sin opt-in o con configuracion incompleta tampoco', () => {
    expect(estadoModoReal({ ...completo, AGENTIC_WEB_MODO_REAL: undefined }).disponible).toBe(false);
    expect(estadoModoReal({ ...completo, LLM_API_KEY: undefined }).disponible).toBe(false);
    expect(estadoModoReal({}).disponible).toBe(false);
  });
});

describe('registro de sesiones', () => {
  const falsa = (id: string, ahora: number): Promise<SesionWeb> => {
    const d = { cerrar: async () => undefined } as never;
    return Promise.resolve(new SesionWeb(id, d, {} as never, {} as never, ahora));
  };

  it('desaloja la menos usada al llegar al tope y cierra su despliegue', async () => {
    let t = 0;
    const r = new RegistroSesiones({ max: 2, ttlMs: 1_000_000, reloj: () => t, crearSesion: falsa });
    const a = await r.crear();
    t = 1;
    const b = await r.crear();
    t = 2;
    r.obtener(a.id); // a pasa a ser la mas reciente
    t = 3;
    const c = await r.crear();
    expect(r.cantidad).toBe(2);
    expect(r.obtener(b.id)).toBeUndefined();
    expect(b.cerrada).toBe(true);
    expect(r.obtener(a.id)).toBe(a);
    expect(r.obtener(c.id)).toBe(c);
    await r.cerrarTodo();
  });

  it('vence por inactividad', async () => {
    let t = 0;
    const r = new RegistroSesiones({ max: 5, ttlMs: 30 * 60_000, reloj: () => t, crearSesion: falsa });
    const a = await r.crear();
    t = 29 * 60_000;
    expect(r.obtener(a.id)).toBe(a);
    t = 29 * 60_000 + 30 * 60_000 + 1;
    expect(r.obtener(a.id)).toBeUndefined();
    expect(a.cerrada).toBe(true);
    await r.cerrarTodo();
  });

  it('procesa los mensajes de una sesion en serie', async () => {
    const sw = await falsa('s', 0);
    const orden: string[] = [];
    const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));
    await Promise.all([
      sw.ejecutar(async () => {
        await pausa(30);
        orden.push('a');
      }),
      sw.ejecutar(async () => {
        orden.push('b');
      }),
    ]);
    expect(orden).toEqual(['a', 'b']);
  });
});

describe('catalogo completo', () => {
  it('cada frase corre con su guion, da el componente esperado y todos los sobres validan contra contracts/genui', async () => {
    const { sesionId, guiones } = await nueva();
    for (const g of guiones) {
      const lineas = await leerLineas(await enviar(sesionId, g.rol, texto(g.texto)));
      const sobres = sobresDe(lineas);
      validos(sobres);
      expect(avisosDe(lineas), g.id).toEqual([]);
      const principal = sobres.filter((s) => s['type'] === 'ui.render' && s['slot'] === 'main').at(-1);
      expect(principal?.['component'], g.id).toBe(g.componente);
    }
    const g = (await (await garantiasRuta(new Request('http://web.test/g'), ctxDe(sesionId))).json()) as RespuestaGarantias;
    expect(g.todasOk).toBe(true);
    expect(catalogo().length).toBe(guiones.length);
  });
});
