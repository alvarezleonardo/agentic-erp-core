// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET as especialistaRuta } from '../app/api/sesion/[id]/especialista/[nombre]/route';
import { DELETE as memoriaRuta } from '../app/api/sesion/[id]/especialista/[nombre]/memoria/route';
import { POST as rondaRuta } from '../app/api/sesion/[id]/especialista/[nombre]/ronda/route';
import { GET as garantiasRuta } from '../app/api/sesion/[id]/garantias/route';
import { POST as mensajeRuta } from '../app/api/sesion/[id]/mensaje/route';
import { POST as crearSesionRuta } from '../app/api/sesion/route';
import { Controlador } from '../lib/cliente/controlador';
import { reiniciarLimite } from '../lib/servidor/limiteIp';
import { INICIADA_POR_SERVIDOR } from '../lib/servidor/parte';
import { registro, reiniciarRegistro } from '../lib/servidor/sesiones';
import type { LineaNdjson, RespuestaCrearSesion, RespuestaEspecialista, RespuestaGarantias, VistaEspecialista } from '../lib/servidor/tipos';

type Obj = Record<string, unknown>;

afterEach(async () => {
  vi.unstubAllEnvs();
  reiniciarLimite();
  await reiniciarRegistro();
});

const ctxDe = (id: string, nombre = 'tesoreria') => ({ params: Promise.resolve({ id, nombre }) });
async function nueva(): Promise<RespuestaCrearSesion> {
  const res = await crearSesionRuta(new Request('http://web.test/api/sesion', { method: 'POST' }));
  expect(res.status).toBe(201);
  return (await res.json()) as RespuestaCrearSesion;
}
const vistaDe = async (res: Response): Promise<VistaEspecialista> => {
  expect(res.status).toBe(200);
  return ((await res.json()) as RespuestaEspecialista).especialista;
};
const estadoDe = async (id: string, nombre = 'tesoreria'): Promise<VistaEspecialista> => vistaDe(await especialistaRuta(new Request('http://web.test/e'), ctxDe(id, nombre)));
const revisar = async (id: string, nombre = 'tesoreria'): Promise<VistaEspecialista> => vistaDe(await rondaRuta(new Request('http://web.test/r', { method: 'POST' }), ctxDe(id, nombre)));
const borrar = async (id: string, nombre = 'tesoreria'): Promise<VistaEspecialista> => vistaDe(await memoriaRuta(new Request('http://web.test/m', { method: 'DELETE' }), ctxDe(id, nombre)));

let n = 0;
/** Lo que manda la pantalla al tocar Aceptar o Descartar: el identificador de la recomendacion y nada mas. */
const accion = (v: VistaEspecialista, accionId: 'aceptar' | 'descartar'): Obj => ({ v: '1.1', type: 'ui.action', message_id: `m_esp_${++n}`, intent_id: v.recomendacion!.intentId, action_id: accionId, recomendacion_id: v.recomendacion!.id });
async function enviar(id: string, rol: string, mensaje: Obj): Promise<LineaNdjson[]> {
  const res = await mensajeRuta(new Request('http://web.test/m', { method: 'POST', body: JSON.stringify({ rol, mensaje }) }), ctxDe(id));
  expect(res.status).toBe(200);
  return (await res.text())
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as LineaNdjson);
}
const sobresDe = (ls: LineaNdjson[]): Obj[] => ls.flatMap((l) => (l.tipo === 'sobre' ? [l.sobre] : []));
const situacionDe = (v: VistaEspecialista): string => String((v.recomendacion!.sobre['data'] as Obj)['situacion']);

describe('ronda del especialista al crear la sesion', () => {
  it('trae una recomendacion con su evidencia (incluida la inflacion con origen y fecha) y sin tool ni args', async () => {
    const s = await nueva();
    const v = s.especialista;
    expect(v).toMatchObject({ estado: 'recomendacion', rondas: 1, modelo: 'guionado', silenciadas: [], silencioDias: 14 });
    const sobre = v.recomendacion!.sobre;
    expect(sobre['component']).toBe('Recommendation');
    const data = sobre['data'] as Obj;
    expect(data['situacion']).toBe('pagos_sin_cobertura');
    expect(JSON.stringify(sobre)).not.toMatch(/"(tool|args)"/);
    const evidencia = data['evidencia'] as { etiqueta: string; fuente: Obj }[];
    const inflacion = evidencia.find((e) => e.etiqueta.startsWith('Inflación mensual'))!;
    expect(inflacion.fuente['origen']).toContain('Banco Central');
    expect(inflacion.fuente['actualizado_en']).toBeTruthy();
    // El texto del consejo no lleva digitos: las cifras son del servidor.
    expect(`${String(data['consejo'])}${String(data['motivo'])}`).not.toMatch(/\d/);
  });

  it('todos sus eventos de traza llevan iniciada_por servidor, no hay eventos de la persona y no se escribe nada', async () => {
    const s = await nueva();
    const traza = s.especialista.traza!;
    expect(traza.length).toBeGreaterThan(8);
    for (const e of traza) expect(e['iniciada_por']).toBe(INICIADA_POR_SERVIDOR);
    const nombres = traza.map((e) => e.evento);
    expect(nombres).toEqual(expect.arrayContaining(['ronda_inicio', 'agente_inicio', 'llm_respuesta', 'directiva_final', 'recomendacion_emitida', 'ronda_fin']));
    expect(nombres).not.toContain('propuesta_guardada');
    expect(JSON.stringify(traza)).not.toContain('confirmar_');
    expect(traza.find((e) => e.evento === 'intencion_inicio')).toMatchObject({ rol: 'lectura', modo: 'ronda' });
    // Todo lo que la ronda dejo en la traza del servidor esta marcado: ninguno sin marca salvo los de la revision automatica (tambien marcados).
    const sw = registro().obtener(s.sesionId)!;
    expect(sw.traza.eventos.every((e) => e['iniciada_por'] === INICIADA_POR_SERVIDOR)).toBe(true);
    expect(sw.trazaEmitida).toContain('recomendacion_emitida');
  });

  it('no cuenta como mensaje de la persona ni como turno: las llamadas al modelo se anotan aparte y las garantias se cumplen', async () => {
    const s = await nueva();
    const sw = registro().obtener(s.sesionId)!;
    expect(sw.turnos.total).toBe(0);
    expect(sw.proveedor.llamadas).toBe(0);
    expect(sw.proveedor.llamadasRonda).toBe(3);
    expect(sw.proveedor.herramientasPedidasRonda).toEqual(['sugerir_recomendaciones_tesoreria', 'consultar_indicador', 'render_ui']);
    const g = (await (await garantiasRuta(new Request('http://web.test/g'), ctxDe(s.sesionId))).json()) as RespuestaGarantias;
    expect(g).toMatchObject({ todasOk: true, escriturasConfirmadas: 0, llamadasAlModelo: 0, turnos: 0 });
  });

  it('el modelo de la ronda solo ve lecturas: ninguna escritura declarada ni pedida', async () => {
    const s = await nueva();
    const sw = registro().obtener(s.sesionId)!;
    const declaradas = sw.proveedor.peticionesRonda.flatMap((p) => p.tools.map((t) => t.name));
    expect(declaradas.length).toBeGreaterThan(0);
    expect(declaradas.some((t) => t.startsWith('preparar_') || t.startsWith('confirmar_'))).toBe(false);
  });
});

describe('modo de la ronda: guionado en la demo, real solo en local', () => {
  it('en Vercel nunca hay modelo real aunque este el opt-in y la configuracion completa', async () => {
    vi.stubEnv('VERCEL', '1');
    vi.stubEnv('AGENTIC_WEB_MODO_REAL', '1');
    vi.stubEnv('LLM_BASE_URL', 'http://localhost:9');
    vi.stubEnv('LLM_API_KEY', 'x');
    vi.stubEnv('LLM_MODEL', 'm');
    const s = await nueva();
    expect(s.modoReal.activo).toBe(false);
    expect(s.especialista.modelo).toBe('guionado');
    expect(s.especialista.estado).toBe('recomendacion');
    expect(registro().obtener(s.sesionId)!.proveedor.esReal).toBe(false);
  });

  it('sin el opt-in explicito tampoco: corre con el guion', async () => {
    vi.stubEnv('LLM_BASE_URL', 'http://localhost:9');
    vi.stubEnv('LLM_API_KEY', 'x');
    vi.stubEnv('LLM_MODEL', 'm');
    const s = await nueva();
    expect(s.especialista.modelo).toBe('guionado');
  });
});

describe('aceptar y descartar', () => {
  it('aceptar manda solo el id: el servidor la resuelve con el rol y muestra el resultado de la accion', async () => {
    const s = await nueva();
    const m = accion(s.especialista, 'aceptar');
    expect(Object.keys(m).sort()).toEqual(['action_id', 'intent_id', 'message_id', 'recomendacion_id', 'type', 'v']);
    const ls = await enviar(s.sesionId, 'operador', m);
    const sobres = sobresDe(ls);
    expect(sobres.map((x) => `${String(x['type'])}:${String(x['component'])}`)).toEqual(['ui.dismiss:Recommendation', 'ui.render:ConfirmationCard']);
    // La corrida de la persona no lleva la marca del servidor.
    for (const l of ls) if (l.tipo === 'traza') expect(l.evento['iniciada_por']).toBeUndefined();
    const v = await estadoDe(s.sesionId);
    expect(v).toMatchObject({ estado: 'resuelta', desenlace: 'aceptada' });
    expect(v.memoria.recuerdos[0]).toMatchObject({ situacion: 'pagos_sin_cobertura', desenlace: 'aceptada' });
  });

  it('descartar la retira, queda anotada en la memoria y no escribe nada', async () => {
    const s = await nueva();
    const ls = await enviar(s.sesionId, 'lectura', accion(s.especialista, 'descartar'));
    expect(sobresDe(ls).map((x) => `${String(x['type'])}:${String(x['component'])}`)).toEqual(['ui.dismiss:Recommendation']);
    const v = await estadoDe(s.sesionId);
    expect(v).toMatchObject({ estado: 'resuelta', desenlace: 'descartada' });
    expect(v.recomendacion).toBeUndefined();
    expect(v.memoria.recuerdos[0]).toMatchObject({ situacion: 'pagos_sin_cobertura', desenlace: 'rechazada', fecha: '31/03/2026' });
    // No se puede accionar dos veces.
    const otra = await enviar(s.sesionId, 'operador', accion(s.especialista, 'aceptar'));
    expect(sobresDe(otra).some((x) => x['component'] === 'ConfirmationCard')).toBe(false);
    expect(JSON.stringify(sobresDe(otra))).toContain('ya se resolvió');
  });

  it('un id que no existe no hace nada: avisa que no la encuentra', async () => {
    const s = await nueva();
    const m = { ...accion(s.especialista, 'aceptar'), recomendacion_id: 'rec_inventada_0001' };
    const sobres = sobresDe(await enviar(s.sesionId, 'gerente', m));
    expect(JSON.stringify(sobres)).toContain('No encuentro esa recomendación');
    expect((await estadoDe(s.sesionId)).estado).toBe('recomendacion');
  });
});

describe('aceptar con una recomendacion que prepara una escritura', () => {
  /** Con la semilla la cuenta de pagos (Nacion) no cubre lo de la semana: la primera recomendacion es `pagos_sin_cobertura`, con `preparar_transferencia_interna`. */
  async function conPagosSinCobertura(): Promise<{ id: string; v: VistaEspecialista }> {
    const s = await nueva();
    expect(s.especialista.estado).toBe('recomendacion');
    expect(situacionDe(s.especialista)).toBe('pagos_sin_cobertura');
    return { id: s.sesionId, v: s.especialista };
  }

  it('con un rol sin permiso se ve el aviso, no se consume y la tarjeta sigue ahi', async () => {
    const { id, v } = await conPagosSinCobertura();
    const sobres = sobresDe(await enviar(id, 'lectura', accion(v, 'aceptar')));
    expect(sobres.some((x) => x['component'] === 'ConfirmationCard')).toBe(false);
    expect(JSON.stringify(sobres)).toContain('No tenés permiso para esa operación');
    const despues = await estadoDe(id);
    expect(despues.estado).toBe('recomendacion');
    expect(despues.recomendacion!.id).toBe(v.recomendacion!.id);
    expect(registro().obtener(id)!.despliegue.erp.auditoria.filter((a) => a.tool.startsWith('confirmar_'))).toHaveLength(0);
  });

  it('con un rol con permiso aparece la tarjeta de confirmacion de siempre, con el faltante que calcula el servidor; no se escribe hasta que una persona confirma', async () => {
    const { id, v } = await conPagosSinCobertura();
    const sobres = sobresDe(await enviar(id, 'operador', accion(v, 'aceptar')));
    const tarjeta = sobres.find((x) => x['component'] === 'ConfirmationCard');
    expect(tarjeta).toBeTruthy();
    const data = tarjeta!['data'] as Obj;
    expect(data['confirmation_token']).toBeTruthy();
    expect(data['total']).toEqual({ monto: '1314.19', moneda: 'USD' });
    // El faltante es menor al umbral de supervisor: la persona confirma sola.
    expect(data['step_up']).toBeUndefined();
    expect(registro().obtener(id)!.despliegue.erp.auditoria.filter((a) => a.tool.startsWith('confirmar_'))).toHaveLength(0);
    expect(await estadoDe(id)).toMatchObject({ estado: 'resuelta', desenlace: 'aceptada' });
    const g = (await (await garantiasRuta(new Request('http://web.test/g'), ctxDe(id))).json()) as RespuestaGarantias;
    expect(g.todasOk).toBe(true);
    expect(g.escriturasConfirmadas).toBe(0);
  });

  it('al confirmar la tarjeta, la transferencia mueve exactamente el faltante del Galicia al Nacion y deja cubierta la semana', async () => {
    const { id, v } = await conPagosSinCobertura();
    const tarjeta = sobresDe(await enviar(id, 'operador', accion(v, 'aceptar'))).find((x) => x['component'] === 'ConfirmationCard')!;
    const d = tarjeta['data'] as Obj;
    const confirmacion: Obj = { v: '1.1', type: 'ui.action', message_id: `m_esp_${++n}`, intent_id: tarjeta['intent_id'], action_id: 'confirmar', proposal_id: d['proposal_id'], confirmation: { confirmation_token: d['confirmation_token'], idempotency_key: `idk_esp_${n}_demo` } };
    const sobres = sobresDe(await enviar(id, 'operador', confirmacion));
    expect(JSON.stringify(sobres)).toContain('TI-0001');
    const erp = registro().obtener(id)!.despliegue.erp;
    expect(erp.datos.transferenciasInternas).toMatchObject([{ origen_id: 'cta_02', destino_id: 'cta_01', importe: 131_419 }]);
    expect(erp.auditoria.filter((a) => a.tool === 'confirmar_transferencia_interna')).toHaveLength(1);
    // Con la cuenta de pagos cubierta, la situacion deja de aparecer para el servidor.
    expect(erp.sugerirRecomendacionesTesoreria().recomendaciones.map((r) => r.situacion)).not.toContain('pagos_sin_cobertura');
    const g = (await (await garantiasRuta(new Request('http://web.test/g'), ctxDe(id))).json()) as RespuestaGarantias;
    expect(g).toMatchObject({ todasOk: true, escriturasConfirmadas: 1 });
  });
});

describe('la memoria cambia lo que hace la siguiente ronda', () => {
  it('tras descartar, "revisar de nuevo" no repite la situacion y dice que la silencio un rechazo reciente', async () => {
    const s = await nueva();
    expect(situacionDe(s.especialista)).toBe('pagos_sin_cobertura');
    await enviar(s.sesionId, 'lectura', accion(s.especialista, 'descartar'));
    const v2 = await revisar(s.sesionId);
    expect(v2.estado).toBe('recomendacion');
    expect(v2.rondas).toBe(2);
    expect(v2.silenciadas).toEqual([{ situacion: 'pagos_sin_cobertura', etiqueta: 'Pagos sin cobertura' }]);
    expect(situacionDe(v2)).toBe('deposito_con_diferencia');
    // La nueva ronda tambien queda marcada como iniciada por el servidor.
    expect(v2.traza!.length).toBeGreaterThan(8);
    for (const e of v2.traza!) expect(e['iniciada_por']).toBe(INICIADA_POR_SERVIDOR);
  });

  it('si la persona descarta todo lo que detecto el servidor, la ronda no consulta al modelo', async () => {
    const s = await nueva();
    const sw = registro().obtener(s.sesionId)!;
    let v = s.especialista;
    for (let i = 0; i < 4; i++) {
      await enviar(s.sesionId, 'lectura', accion(v, 'descartar'));
      v = await revisar(s.sesionId);
    }
    const llamadas = sw.proveedor.llamadasRonda;
    expect(v.estado).toBe('silenciadas');
    expect(v.silenciadas.map((x) => x.situacion).sort()).toEqual(['deposito_con_diferencia', 'deposito_sin_acreditar', 'pagos_sin_cobertura', 'pesos_sin_uso']);
    const otra = await revisar(s.sesionId);
    expect(otra.estado).toBe('silenciadas');
    expect(sw.proveedor.llamadasRonda).toBe(llamadas);
    expect(sw.turnos.total).toBe(4);
  });

  it('la ultima situacion es la de pesos sin uso: aconseja sin accion y la evidencia lleva la inflacion', async () => {
    const s = await nueva();
    let v = s.especialista;
    while (situacionDe(v) !== 'pesos_sin_uso') {
      await enviar(s.sesionId, 'lectura', accion(v, 'descartar'));
      v = await revisar(s.sesionId);
    }
    const data = v.recomendacion!.sobre['data'] as Obj;
    expect(data['accion']).toBeUndefined();
    expect(JSON.stringify(data['evidencia'])).toContain('Inflación mensual');
    expect(JSON.stringify(v.recomendacion!.sobre['actions'])).not.toContain('aceptar');
  });
});

describe('ver y borrar lo que recuerda el especialista', () => {
  it('muestra solo la foto exportada: situacion, fecha, desenlace y preferencias de un conjunto cerrado', async () => {
    const s = await nueva();
    await enviar(s.sesionId, 'lectura', accion(s.especialista, 'descartar'));
    const v = await estadoDe(s.sesionId);
    expect(v.memoria.recuerdos).toEqual([{ situacion: 'pagos_sin_cobertura', etiqueta: 'Pagos sin cobertura', fecha: '31/03/2026', desenlace: 'rechazada', tool: 'preparar_transferencia_interna' }]);
    expect(v.memoria.preferencias).toEqual([{ clave: 'silencio_tras_rechazo_dias', etiqueta: 'Días sin repetir una recomendación descartada', valor: '14', porDefecto: true }]);
    // Nada de texto libre ni montos: solo lo que sale de la foto.
    expect(JSON.stringify(v.memoria)).not.toMatch(/Conviene|\d+\.\d{2}/);
  });

  it('borrar la deja vacia, retira la recomendacion pendiente y una nueva ronda empieza de cero', async () => {
    const s = await nueva();
    await enviar(s.sesionId, 'lectura', accion(s.especialista, 'descartar'));
    const v1 = await revisar(s.sesionId);
    expect(v1.silenciadas).toHaveLength(1);
    const b = await borrar(s.sesionId);
    expect(b).toMatchObject({ estado: 'memoria_borrada', memoria: { recuerdos: [] } });
    expect(b.recomendacion).toBeUndefined();
    const v2 = await revisar(s.sesionId);
    expect(v2.silenciadas).toEqual([]);
    expect(situacionDe(v2)).toBe('pagos_sin_cobertura');
    expect(v2.memoria.recuerdos).toHaveLength(1);
    // Y esa recomendacion vuelve a poder aceptarse.
    const sobres = sobresDe(await enviar(s.sesionId, 'gerente', accion(v2, 'aceptar')));
    expect(sobres.some((x) => x['component'] === 'ConfirmationCard')).toBe(true);
  });

  it('sesion inexistente: 410 en las tres rutas', async () => {
    for (const r of [await especialistaRuta(new Request('http://web.test/e'), ctxDe('nada')), await rondaRuta(new Request('http://web.test/r', { method: 'POST' }), ctxDe('nada')), await memoriaRuta(new Request('http://web.test/m', { method: 'DELETE' }), ctxDe('nada'))]) {
      expect(r.status).toBe(410);
    }
  });
});

describe('aislamiento entre visitantes', () => {
  it('cada sesion tiene su propia memoria, su propio registro y su propia ronda: lo que hace una no se ve ni se borra desde otra', async () => {
    const a = await nueva();
    const b = await nueva();
    expect(a.sesionId).not.toBe(b.sesionId);
    const swA = registro().obtener(a.sesionId)!;
    const swB = registro().obtener(b.sesionId)!;
    expect(swA.despliegue.especialistas).not.toBe(swB.despliegue.especialistas);
    expect(swA.despliegue.especialistas.almacen).not.toBe(swB.despliegue.especialistas.almacen);
    expect(swA.despliegue.orquestador.recomendaciones).not.toBe(swB.despliegue.orquestador.recomendaciones);

    // A descarta y revisa; B no se entera.
    await enviar(a.sesionId, 'lectura', accion(a.especialista, 'descartar'));
    const aDespues = await revisar(a.sesionId);
    expect(aDespues.silenciadas).toHaveLength(1);
    const bVista = await estadoDe(b.sesionId);
    expect(bVista).toMatchObject({ estado: 'recomendacion', rondas: 1, silenciadas: [] });
    expect(bVista.memoria.recuerdos).toMatchObject([{ situacion: 'pagos_sin_cobertura', desenlace: 'pendiente' }]);

    // B borra la suya; la de A queda como estaba.
    await borrar(b.sesionId);
    const aIntacta = await estadoDe(a.sesionId);
    expect(aIntacta.memoria.recuerdos.map((r) => r.desenlace)).toEqual(['rechazada', 'pendiente']);
    expect(aIntacta.estado).toBe('recomendacion');
  });

  it('el identificador de una recomendacion de otra sesion no sirve para resolverla desde la mia', async () => {
    const a = await nueva();
    const b = await nueva();
    // B descarta su recomendacion: la de A (mismo id, porque el id lleva situacion y fecha) sigue pendiente y se acepta aparte.
    await enviar(b.sesionId, 'lectura', accion(b.especialista, 'descartar'));
    const sobres = sobresDe(await enviar(a.sesionId, 'operador', accion(a.especialista, 'aceptar')));
    expect(sobres.some((x) => x['component'] === 'ConfirmationCard')).toBe(true);
    expect(await estadoDe(b.sesionId)).toMatchObject({ estado: 'resuelta', desenlace: 'descartada' });
  });
});

describe('Controlador: especialista', () => {
  /** `fetch` en proceso para las rutas del especialista, ademas de las de siempre. */
  function fetchLocal(llamadas: { url: string; metodo: string; cuerpo?: string }[] = []): typeof fetch {
    return (async (entrada: RequestInfo | URL, init?: RequestInit) => {
      const url = String(entrada);
      const metodo = init?.method ?? 'GET';
      llamadas.push({ url, metodo, ...(typeof init?.body === 'string' ? { cuerpo: init.body } : {}) });
      if (url === '/api/sesion') return crearSesionRuta(new Request('http://web.test/api/sesion', { method: 'POST' }));
      const m = /^\/api\/sesion\/([^/]+)\/(mensaje|garantias|especialista\/[a-z]+(?:\/ronda|\/memoria)?)$/.exec(url);
      if (!m) throw new Error(`url inesperada ${url}`);
      const nombre = /especialista\/([a-z]+)/.exec(m[2]!)?.[1];
      const ctx = ctxDe(decodeURIComponent(m[1]!), nombre);
      const req = (): Request => new Request(`http://web.test${url}`, { method: metodo, ...(init?.body ? { body: init.body as string } : {}) });
      switch (m[2]) {
        case 'mensaje':
          return mensajeRuta(req(), ctx);
        case 'garantias':
          return garantiasRuta(req(), ctx);
        default:
          return m[2]!.endsWith('/ronda') ? rondaRuta(req(), ctx) : m[2]!.endsWith('/memoria') ? memoriaRuta(req(), ctx) : especialistaRuta(req(), ctx);
      }
    }) as typeof fetch;
  }

  it('al abrir ya trae la recomendacion y suma la traza de la ronda a la cinta, marcada como del servidor y sin turnos', async () => {
    const c = new Controlador({ fetch: fetchLocal(), ahora: Date.now });
    await c.iniciar();
    const e = c.obtener();
    expect(e.error).toBeUndefined();
    expect(e.especialistas['tesoreria']?.estado).toBe('recomendacion');
    expect(e.turnos).toEqual([]);
    expect(e.traza.some((ev) => ev.evento === 'recomendacion_emitida')).toBe(true);
    expect(e.traza.every((ev) => ev['iniciada_por'] === INICIADA_POR_SERVIDOR)).toBe(true);
    expect(e.especialistas['tesoreria']).not.toHaveProperty('traza');
  });

  it('aceptar manda solo el recomendacion_id con el rol elegido; si el servidor no la resuelve, la tarjeta sigue y se ve el aviso', async () => {
    const llamadas: { url: string; metodo: string; cuerpo?: string }[] = [];
    const c = new Controlador({ fetch: fetchLocal(llamadas), ahora: Date.now });
    await c.iniciar();
    c.elegirRolEspecialista('gerente');
    const r = c.obtener().especialistas['tesoreria']!.recomendacion!;
    await c.accionarRecomendacion({ v: '1.1', type: 'ui.action', message_id: 'm_ctl_1', intent_id: r.intentId, action_id: 'aceptar', recomendacion_id: r.id } as never);
    const enviado = JSON.parse(llamadas.filter((l) => l.url.endsWith('/mensaje')).at(-1)!.cuerpo!) as { rol: string; mensaje: Obj };
    expect(enviado.rol).toBe('gerente');
    expect(Object.keys(enviado.mensaje)).not.toEqual(expect.arrayContaining(['tool']));
    expect(JSON.stringify(enviado.mensaje)).not.toMatch(/"(tool|args|comando)"/);
    const e = c.obtener();
    expect(e.turnos[0]).toMatchObject({ desdeEspecialista: 'tesoreria', rol: 'gerente', estado: 'listo' });
    expect(e.mesa.items.map((i) => i.sobre['component'])).toEqual(['ConfirmationCard']);
    expect(e.especialistas['tesoreria']).toMatchObject({ estado: 'resuelta', desenlace: 'aceptada' });
    expect(e.garantias?.todasOk).toBe(true);
  });

  it('descartar y revisar de nuevo: la siguiente ronda no repite y la pantalla recibe lo silenciado; borrar vacia la memoria', async () => {
    const c = new Controlador({ fetch: fetchLocal(), ahora: Date.now });
    await c.iniciar();
    const r = c.obtener().especialistas['tesoreria']!.recomendacion!;
    await c.accionarRecomendacion({ v: '1.1', type: 'ui.action', message_id: 'm_ctl_2', intent_id: r.intentId, action_id: 'descartar', recomendacion_id: r.id } as never);
    expect(c.obtener().especialistas['tesoreria']?.estado).toBe('resuelta');
    const trazaAntes = c.obtener().traza.length;
    await c.revisarEspecialista();
    const e = c.obtener();
    expect(e.especialistas['tesoreria']?.silenciadas.map((s) => s.situacion)).toEqual(['pagos_sin_cobertura']);
    expect(e.especialistas['tesoreria']?.estado).toBe('recomendacion');
    expect(e.traza.length).toBeGreaterThan(trazaAntes);
    expect(e.especialistasOcupados).toEqual([]);
    await c.borrarMemoriaEspecialista();
    expect(c.obtener().especialistas['tesoreria']).toMatchObject({ estado: 'memoria_borrada', memoria: { recuerdos: [] } });
  });

  it('si la ronda sigue en segundo plano (modelo real), consulta hasta que termina y entrega su traza una sola vez', async () => {
    const base = fetchLocal();
    let consultas = 0;
    const esperas: number[] = [];
    const falso = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
      const res = await base(entrada, init);
      const url = String(entrada);
      if (url === '/api/sesion') {
        const c = (await res.json()) as RespuestaCrearSesion;
        const { traza, ...vista } = c.especialista;
        return Response.json({ ...c, especialista: { ...vista, estado: 'revisando', recomendacion: undefined } }, { status: 201 });
      }
      if (url.endsWith('/especialista/tesoreria') && ++consultas < 3) return Response.json({ especialista: { ...((await res.json()) as RespuestaEspecialista).especialista, estado: 'revisando' } });
      return res;
    }) as typeof fetch;
    const c = new Controlador({ fetch: falso, ahora: Date.now, esperar: async (ms) => void esperas.push(ms) });
    await c.iniciar();
    expect(c.obtener().especialistas['tesoreria']?.estado).toBe('revisando');
    await vi.waitFor(() => expect(c.obtener().especialistas['tesoreria']?.estado).toBe('recomendacion'));
    expect(consultas).toBe(3);
    expect(esperas.length).toBe(3);
  });
});
