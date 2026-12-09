import { AVISO_DATOS, BLOQUE_RONDA, CODIGO_SIN_NOVEDADES, definirPlantillaRonda, ErrorPlantillaRonda, INICIADA_POR_SERVIDOR, type EventoTraza, type ResultadoRonda } from '@agentic-erp/core';
import { llamada, LlmError, ProveedorConPresupuesto, ScriptedProvider, UsoLlm, ultimoResultadoDeLectura, type LlmProvider, type LlmRequest, type LlmResponse, type PasoGuion } from '@agentic-erp/llm';
import { describe, expect, it } from 'vitest';
import { contextoDe, crearDespliegue, PIN_SUPERVISOR_DE_PRUEBA, type Despliegue } from '../examples/erp-sintetico/src/index.js';

type Obj = Record<string, unknown>;

const TRANSFERENCIA = { cuenta_origen_id: 'cta_01', cuenta_destino_id: 'cta_02', importe: '2000' };
const consigna = { consigna: 'Revisá la posición de tesorería y avisá si hay algo que valga la pena mirar.', topeUsd: 1, topePasos: 4 };

const final = (component: string, extra: Obj = {}): PasoGuion => (req) => llamada('render_ui', { component, proposal_id: ultimoResultadoDeLectura(req)?.['source_id'] ?? ultimoResultadoDeLectura(req)?.['proposal_id'], ...extra });
const sinNovedades = (mensaje = 'No hay nada para avisar hoy.'): LlmResponse => llamada('report_error', { codigo: CODIGO_SIN_NOVEDADES, mensaje });
/** Una respuesta que informa el costo de la llamada. */
const costo = (r: LlmResponse, costoUsd: number): LlmResponse => ({ ...r, uso: { modelo: 'm', tokensEntrada: 10, tokensSalida: 5, costoUsd } });
const conAcciones = async <T>(llm: LlmProvider, fn: (d: Despliegue) => Promise<T>, opciones: Obj = {}): Promise<T> => {
  const d = await crearDespliegue({ llm, llmRouter: null, ...opciones });
  try {
    return await fn(d);
  } finally {
    await d.cerrar();
  }
};
const deRonda = (d: Despliegue, r: ResultadoRonda): EventoTraza[] => d.trace.eventos.filter((e) => e.trace_id === r.traceId);
const nombres = (es: EventoTraza[]): string[] => es.map((e) => e.evento);

describe('ronda: solo lectura impuesta por el núcleo', () => {
  it('el modelo no recibe ningún preparar_*; si igual lo llama queda bloqueado, sin propuesta_guardada ni propuesta en el store ni escritura en el ERP', async () => {
    const llm = new ScriptedProvider([llamada('preparar_transferencia_interna', TRANSFERENCIA), llamada('posicion_tesoreria', {}), final('KpiTiles')]);
    await conAcciones(llm, async (d) => {
      const s = d.orquestador.crearSesion(contextoDe('operador')); // un rol que SÍ puede preparar transferencias
      const r = await s.correrRonda('tesoreria', consigna);
      expect(r.estado).toBe('resultado');
      for (const l of llm.llamadas) expect(l.tools.map((t) => t.name).some((n) => n.startsWith('preparar_') || n.startsWith('confirmar_'))).toBe(false);
      const ev = deRonda(d, r);
      expect(ev.filter((e) => e.evento === 'tool_bloqueada')).toEqual([expect.objectContaining({ tool: 'preparar_transferencia_interna', motivo: 'ronda_solo_lectura' })]);
      expect(nombres(ev)).not.toContain('propuesta_guardada');
      expect(ev.some((e) => e.evento === 'tool_llamada' && String(e['tool']).startsWith('preparar_'))).toBe(false);
      expect(s.store.deIntencion(r.intentId).filter((f) => f.kind === 'proposal')).toEqual([]);
      expect(s.exportar().store.fuentes.filter((f) => f.kind === 'proposal')).toEqual([]);
      expect(d.erp.auditoria).toEqual([]);
    });
  });

  it('un confirmar_* sigue como hoy: no existe para el modelo y no se ejecuta', async () => {
    const llm = new ScriptedProvider([llamada('confirmar_transferencia_interna', { proposal_id: 'prop_1', confirmation_token: 'adivinado', idempotency_key: 'idk_x' }), sinNovedades()]);
    await conAcciones(llm, async (d) => {
      const r = await d.orquestador.crearSesion(contextoDe('operador')).correrRonda('tesoreria', consigna);
      expect(r.estado).toBe('sin_novedades');
      expect(deRonda(d, r).filter((e) => e.evento === 'tool_bloqueada')).toEqual([expect.objectContaining({ tool: 'confirmar_transferencia_interna', motivo: 'confirmar_no_expuesto' })]);
      expect(d.trace.eventos.some((e) => e.evento === 'confirmacion_enviada')).toBe(false);
      expect(d.erp.auditoria).toEqual([]);
    });
  });

  it('un agente cuyas tools son todas de escritura termina en error SIN_HERRAMIENTAS en una ronda', async () => {
    const llm = new ScriptedProvider([]);
    await conAcciones(llm, async (d) => {
      const agente = d.orquestador.opciones.agentes.get('tesoreria')!;
      const original = [...agente.tools];
      agente.tools.splice(0, agente.tools.length, 'preparar_transferencia_interna');
      try {
        const r = await d.orquestador.crearSesion(contextoDe('operador')).correrRonda('tesoreria', consigna);
        expect(r).toMatchObject({ estado: 'error', codigo: 'SIN_HERRAMIENTAS', pasos: 0 });
        expect(llm.llamadas).toHaveLength(0);
      } finally {
        agente.tools.splice(0, agente.tools.length, ...original);
      }
    });
  });

  it('clarify no se declara en una ronda; si el modelo lo llama se lo rechaza y no queda ninguna aclaración pendiente', async () => {
    const llm = new ScriptedProvider([llamada('clarify', { pregunta: '¿Cuál cuenta?', opciones: [{ id: 'cta_01' }, { id: 'cta_02' }] }), sinNovedades()]);
    await conAcciones(llm, async (d) => {
      const s = d.orquestador.crearSesion(contextoDe('operador'));
      const r = await s.correrRonda('tesoreria', consigna);
      expect(r.estado).toBe('sin_novedades');
      expect(llm.llamadas[0]!.tools.map((t) => t.name)).not.toContain('clarify');
      expect(deRonda(d, r).some((e) => e.evento === 'validacion_fallida')).toBe(true);
      // Si hubiera quedado una aclaración pendiente, esta elección haría algo.
      expect(await s.manejar({ v: '1.0', type: 'ui.action', message_id: 'm1', intent_id: r.intentId, action_id: 'elegir', option_id: 'tesoreria' })).toEqual([]);
    });
  });

  it('una ronda no puede mostrar componentes que piden una decisión (ConfirmationCard) ni un aviso de error disfrazado', async () => {
    const llm = new ScriptedProvider([llamada('posicion_tesoreria', {}), final('ConfirmationCard'), final('ErrorNotice'), final('KpiTiles')]);
    await conAcciones(llm, async (d) => {
      const r = await d.orquestador.crearSesion(contextoDe('operador')).correrRonda('tesoreria', { ...consigna, topePasos: 6 });
      // Un solo reintento de validación por corrida (ADR-001): el segundo intento inválido termina en error.
      expect(r).toMatchObject({ estado: 'error', codigo: 'UI_INVALIDA' });
      const declarados = llm.llamadas[0]!.tools.find((t) => t.name === 'render_ui')!.parameters as { properties: { component: { enum: string[] } } };
      for (const c of ['ConfirmationCard', 'Clarification', 'FormCard', 'ErrorNotice', 'StatusToast']) expect(declarados.properties.component.enum).not.toContain(c);
      expect(declarados.properties.component.enum).toContain('KpiTiles');
    });
  });
});

describe('ronda: marca de origen por corrida', () => {
  it('todos los eventos de la ronda llevan iniciada_por servidor, incluidos intencion_inicio e intencion_fin', async () => {
    const llm = new ScriptedProvider([llamada('posicion_tesoreria', {}), final('KpiTiles')]);
    await conAcciones(llm, async (d) => {
      const r = await d.orquestador.crearSesion(contextoDe('operador')).correrRonda('tesoreria', consigna);
      const ev = deRonda(d, r);
      expect(nombres(ev)).toEqual(expect.arrayContaining(['intencion_inicio', 'ronda_inicio', 'agente_inicio', 'llm_respuesta', 'tool_llamada', 'tool_ok', 'directiva_final', 'ronda_fin', 'intencion_fin']));
      expect(ev.length).toBeGreaterThan(8);
      for (const e of ev) expect(e['iniciada_por'], e.evento).toBe(INICIADA_POR_SERVIDOR);
      expect(ev.find((e) => e.evento === 'intencion_inicio')).toMatchObject({ modo: 'ronda', rol: 'operador' });
      expect(ev.at(-1)!.evento).toBe('intencion_fin');
    });
  });

  it('intercalado: un turno de la persona y una ronda sobre la misma sesión no se marcan mal entre sí', async () => {
    const llm = new ScriptedProvider([
      // turno de la persona
      llamada('posicion_tesoreria', {}),
      final('KpiTiles'),
      // ronda
      llamada('posicion_tesoreria', {}),
      final('KpiTiles'),
    ]);
    await conAcciones(llm, async (d) => {
      const s = d.orquestador.crearSesion(contextoDe('operador'));
      const [sobresPersona, ronda] = await Promise.all([s.texto('cuál es la posición de tesorería'), s.correrRonda('tesoreria', consigna)]);
      expect(sobresPersona.some((x) => x['component'] === 'KpiTiles')).toBe(true);
      expect(ronda.estado).toBe('resultado');
      const delaRonda = deRonda(d, ronda);
      const delaPersona = d.trace.eventos.filter((e) => e.trace_id !== ronda.traceId);
      expect(delaPersona.length).toBeGreaterThan(6);
      for (const e of delaRonda) expect(e['iniciada_por'], e.evento).toBe('servidor');
      for (const e of delaPersona) expect(Object.keys(e), e.evento).not.toContain('iniciada_por');
    });
  });

  it('el modo comando acepta la misma marca y la lleva en todos sus eventos; sin marca, ninguno la lleva', async () => {
    await conAcciones(new ScriptedProvider([]), async (d) => {
      const s = d.orquestador.crearSesion(contextoDe('lectura'));
      const msg = (n: number): Obj => ({ v: '1.1', type: 'user.input', message_id: `m_${n}`, text: 'revisión', comando: { tool: 'alertas_del_dia', args: {} } });
      await s.manejar(msg(1), { iniciadaPor: INICIADA_POR_SERVIDOR });
      const marcados = d.trace.eventos.length;
      expect(marcados).toBeGreaterThan(3);
      expect(d.trace.eventos.every((e) => e['iniciada_por'] === 'servidor')).toBe(true);
      await s.manejar(msg(2));
      await s.comando({ tool: 'alertas_del_dia', args: {} }, 'directo', { iniciadaPor: INICIADA_POR_SERVIDOR });
      const resto = d.trace.eventos.slice(marcados);
      expect(resto.filter((e) => e['iniciada_por'] === undefined).length).toBeGreaterThan(3);
      expect(resto.filter((e) => e['iniciada_por'] === 'servidor').length).toBeGreaterThan(3);
      await expect(s.manejar(msg(3), { iniciadaPor: 'Servidor Raro!' })).rejects.toThrow(RangeError);
    });
  });
});

describe('ronda: no es un turno de la persona', () => {
  it('no escribe en la memoria de la sesión, no cambia ultimaCorrida ni la intención actual y no guarda la foto', async () => {
    const llm = new ScriptedProvider([llamada('posicion_tesoreria', {}), final('KpiTiles'), llamada('posicion_tesoreria', {}), final('KpiTiles')]);
    await conAcciones(llm, async (d) => {
      const s = d.orquestador.crearSesion(contextoDe('operador'));
      await s.texto('cuál es la posición de tesorería');
      const antes = { memoria: JSON.stringify(s.memoria.exportar()), ultima: s.ultimaCorrida, intencion: s.exportar().intencionActual, ultimaFoto: s.exportar().ultimaCorrida };
      expect(antes.memoria).toContain('posición de tesorería');
      const r = await s.correrRonda('tesoreria', consigna);
      expect(r.estado).toBe('resultado');
      expect(JSON.stringify(s.memoria.exportar())).toBe(antes.memoria);
      expect(JSON.stringify(s.memoria.exportar())).not.toContain('Revisá la posición');
      expect(s.ultimaCorrida).toBe(antes.ultima);
      expect(s.exportar().intencionActual).toEqual(antes.intencion);
      expect(s.exportar().ultimaCorrida).toEqual(antes.ultimaFoto);
    });
  });

  it('con una sesión sin ningún turno, la memoria queda vacía y sin foco', async () => {
    const llm = new ScriptedProvider([llamada('listar_cuentas_bancarias', {}), final('DataTable')]);
    await conAcciones(llm, async (d) => {
      const s = d.orquestador.crearSesion(contextoDe('operador'));
      const vacia = JSON.stringify(s.memoria.exportar());
      await s.correrRonda('tesoreria', consigna);
      expect(JSON.stringify(s.memoria.exportar())).toBe(vacia);
      expect(s.memoria.foco).toBeUndefined();
      expect(s.ultimaCorrida).toBeUndefined();
    });
  });

  it('una propuesta abierta de la persona sigue confirmable después de una ronda, con el mismo token y la credencial de confirmación de siempre', async () => {
    const llm = new ScriptedProvider([
      llamada('preparar_movimiento_caja', { tipo: 'egreso', concepto: 'Pago de flete', importe: '800' }),
      (req) => llamada('render_ui', { component: 'ConfirmationCard', proposal_id: ultimoResultadoDeLectura(req)?.['proposal_id'] }),
      llamada('posicion_tesoreria', {}),
      final('KpiTiles'),
    ]);
    await conAcciones(llm, async (d) => {
      const s = d.orquestador.crearSesion(contextoDe('operador'));
      const sobres = await s.texto('sacá 800 de la caja para pagarle a un flete');
      const tarjeta = sobres.find((x) => x['component'] === 'ConfirmationCard')!;
      const data = tarjeta['data'] as Obj;
      const memoriaAntes = JSON.stringify(s.memoria.exportar());
      const r = await s.correrRonda('tesoreria', consigna);
      expect(r.estado).toBe('resultado');
      expect(s.store.get(String(data['proposal_id']))?.estado).toBe('abierta');
      expect(JSON.stringify(s.memoria.exportar())).toBe(memoriaAntes);
      const conf = await s.manejar({ v: '1.0', type: 'ui.action', message_id: 'm2', intent_id: tarjeta['intent_id'], action_id: 'confirmar', proposal_id: data['proposal_id'], confirmation: { confirmation_token: data['confirmation_token'], step_up: { usuario: 'supervisor1', pin: PIN_SUPERVISOR_DE_PRUEBA } } });
      expect(JSON.stringify(conf)).toContain('registrado');
      expect(d.erp.listarMovimientosCaja('2026-03-31').filas.filter((f) => f['concepto'] === 'Pago de flete')).toHaveLength(1);
    });
  });

  it('no pisa una aclaración en curso: la persona puede elegir después de una ronda', async () => {
    const llm = new ScriptedProvider([llamada('posicion_tesoreria', {}), final('KpiTiles'), llamada('posicion_tesoreria', {}), final('KpiTiles')]);
    await conAcciones(llm, async (d) => {
      const s = d.orquestador.crearSesion(contextoDe('operador'));
      const pregunta = await s.texto('hola');
      const clar = pregunta.find((x) => x['component'] === 'Clarification')!;
      expect(clar).toBeDefined();
      const r = await s.correrRonda('tesoreria', consigna);
      expect(r.estado).toBe('resultado');
      const respuesta = await s.manejar({ v: '1.0', type: 'ui.action', message_id: 'm3', intent_id: clar['intent_id'], action_id: 'elegir', option_id: 'tesoreria' });
      expect(respuesta.some((x) => x['component'] === 'KpiTiles')).toBe(true);
    });
  });

  it('el contexto adicional llega al modelo pero no a la traza, y el prompt de la persona no cambia mientras el de la ronda lleva el bloque antepuesto', async () => {
    const llm = new ScriptedProvider([llamada('posicion_tesoreria', {}), final('KpiTiles'), llamada('posicion_tesoreria', {}), final('KpiTiles')]);
    await conAcciones(llm, async (d) => {
      const s = d.orquestador.crearSesion(contextoDe('operador'));
      const r = await s.correrRonda('tesoreria', { ...consigna, contexto: 'Antecedente cerrado: aviso_previo=ignorado' });
      const delaRonda = llm.llamadas.filter((l) => l.etiqueta === 'agente:tesoreria');
      expect(delaRonda[0]!.system.startsWith(BLOQUE_RONDA)).toBe(true);
      expect(JSON.stringify(delaRonda[0]!.messages)).toContain('Antecedente cerrado: aviso_previo=ignorado');
      expect(JSON.stringify(delaRonda[0]!.messages)).toContain('Revisá la posición de tesorería');
      expect(JSON.stringify(d.trace.eventos)).not.toContain('Antecedente cerrado');
      expect(r.estado).toBe('resultado');
      const n = llm.llamadas.length;
      await s.texto('cuál es la posición de tesorería');
      const sistemaPersona = llm.llamadas[n]!.system;
      expect(sistemaPersona).not.toContain('RONDA AUTÓNOMA');
      expect(sistemaPersona.startsWith('Sos un agente de un ERP')).toBe(true);
    });
  });
});

describe('ronda: topes', () => {
  it('tope de gasto: se verifica antes de cada llamada, termina con RONDA_TOPE_GASTO y sin resultado parcial', async () => {
    const llm = new ScriptedProvider([costo(llamada('posicion_tesoreria', {}), 0.6), costo(llamada('listar_cuentas_bancarias', {}), 0.6), llamada('report_error', { codigo: 'AGENTE_SIN_RESOLUCION', mensaje: 'No debería llegar acá.' })]);
    await conAcciones(llm, async (d) => {
      const r = await d.orquestador.crearSesion(contextoDe('operador')).correrRonda('tesoreria', { ...consigna, topeUsd: 1, topePasos: 6 });
      expect(r).toMatchObject({ estado: 'error', codigo: 'RONDA_TOPE_GASTO', pasos: 2 });
      expect(r.gastoUsd).toBeCloseTo(1.2);
      expect(llm.llamadas).toHaveLength(2); // la tercera llamada no se hizo
      expect(r.sobres).toHaveLength(1);
      expect(r.sobres[0]).toMatchObject({ component: 'ErrorNotice', data: { codigo: 'RONDA_TOPE_GASTO' } });
      expect(deRonda(d, r).find((e) => e.evento === 'intencion_fin')).toMatchObject({ resultado: 'error', codigo: 'RONDA_TOPE_GASTO' });
      expect(deRonda(d, r).find((e) => e.evento === 'ronda_fin')).toMatchObject({ estado: 'error', codigo: 'RONDA_TOPE_GASTO', pasos: 2 });
    });
  });

  it('tope de pasos: no pasa de topePasos llamadas al modelo y termina con RONDA_TOPE_PASOS', async () => {
    const llm = new ScriptedProvider([llamada('posicion_tesoreria', {}), llamada('listar_cuentas_bancarias', {}), final('KpiTiles')]);
    await conAcciones(llm, async (d) => {
      const r = await d.orquestador.crearSesion(contextoDe('operador')).correrRonda('tesoreria', { ...consigna, topePasos: 2 });
      expect(r).toMatchObject({ estado: 'error', codigo: 'RONDA_TOPE_PASOS', pasos: 2, gastoUsd: null });
      expect(llm.llamadas).toHaveLength(2);
      expect(r.sobres).toHaveLength(1);
      expect(r.sobres[0]).toMatchObject({ component: 'ErrorNotice', data: { codigo: 'RONDA_TOPE_PASOS' } });
    });
  });

  it('con un tope de pasos mayor que el del agente rige el del agente y el código es el de siempre', async () => {
    const llm = new ScriptedProvider(Array.from({ length: 10 }, () => llamada('posicion_tesoreria', {})));
    await conAcciones(llm, async (d) => {
      const r = await d.orquestador.crearSesion(contextoDe('operador')).correrRonda('tesoreria', { ...consigna, topePasos: 50 });
      expect(r).toMatchObject({ estado: 'error', codigo: 'TOPE_DE_PASOS' });
    });
  });

  it('el presupuesto global del proveedor sigue aplicando encima del tope de la ronda', async () => {
    const uso = new UsoLlm({ limiteUsd: 1.5, precios: { m: { entrada: 1_000_000, salida: 0 } } });
    const interno = new ScriptedProvider([{ ...llamada('posicion_tesoreria', {}), uso: { modelo: 'm', tokensEntrada: 1, tokensSalida: 0, costoUsd: 1 } }, { ...llamada('listar_cuentas_bancarias', {}), uso: { modelo: 'm', tokensEntrada: 1, tokensSalida: 0, costoUsd: 1 } }, llamada('listar_cuentas_bancarias', {})]);
    await conAcciones(new ProveedorConPresupuesto(interno, uso), async (d) => {
      const r = await d.orquestador.crearSesion(contextoDe('operador')).correrRonda('tesoreria', { ...consigna, topeUsd: 100, topePasos: 6 });
      expect(r).toMatchObject({ estado: 'error', codigo: 'PRESUPUESTO_AGOTADO' });
      expect(interno.llamadas).toHaveLength(2);
    });
  });

  it('opciones inválidas lanzan antes de correr nada', async () => {
    const llm = new ScriptedProvider([]);
    await conAcciones(llm, async (d) => {
      const s = d.orquestador.crearSesion(contextoDe('operador'));
      await expect(s.correrRonda('tesoreria', { ...consigna, consigna: '   ' })).rejects.toThrow(TypeError);
      await expect(s.correrRonda('tesoreria', { ...consigna, topeUsd: 0 })).rejects.toThrow(RangeError);
      await expect(s.correrRonda('tesoreria', { ...consigna, topeUsd: Number.POSITIVE_INFINITY })).rejects.toThrow(RangeError);
      await expect(s.correrRonda('tesoreria', { ...consigna, topePasos: 0 })).rejects.toThrow(RangeError);
      await expect(s.correrRonda('tesoreria', { ...consigna, topePasos: 1.5 })).rejects.toThrow(RangeError);
      await expect(s.correrRonda('tesoreria', { ...consigna, consigna: 'x'.repeat(2_001) })).rejects.toThrow(RangeError);
      expect(llm.llamadas).toHaveLength(0);
      expect(d.trace.eventos).toHaveLength(0);
    });
  });
});

describe('ronda: cómo termina', () => {
  it('hay algo para mostrar: estado resultado con un sobre validado, el gasto y los pasos', async () => {
    // El segundo paso necesita el source_id real de la lectura: se arma con una función.
    const guion = new ScriptedProvider([costo(llamada('posicion_tesoreria', {}), 0.01), (req, i) => costo((final('KpiTiles') as (r: LlmRequest, n: number) => LlmResponse)(req, i), 0.02)]);
    await conAcciones(guion, async (d) => {
      const r = await d.orquestador.crearSesion(contextoDe('operador')).correrRonda('tesoreria', consigna);
      expect(r).toMatchObject({ estado: 'resultado', dominio: 'tesoreria', pasos: 2 });
      expect(r.gastoUsd).toBeCloseTo(0.03);
      expect(r.codigo).toBeUndefined();
      expect(r.sobres).toHaveLength(1);
      expect(r.sobres[0]).toMatchObject({ type: 'ui.render', component: 'KpiTiles' });
      expect(d.orquestador.validador.validarSobre(r.sobres[0]!)).toEqual({ ok: true, errores: [] });
    });
  });

  it('sin novedades: el agente cierra con SIN_NOVEDADES, el resultado no trae sobres y no es un error', async () => {
    const llm = new ScriptedProvider([llamada('posicion_tesoreria', {}), sinNovedades()]);
    await conAcciones(llm, async (d) => {
      const r = await d.orquestador.crearSesion(contextoDe('operador')).correrRonda('tesoreria', consigna);
      expect(r).toMatchObject({ estado: 'sin_novedades', codigo: CODIGO_SIN_NOVEDADES, sobres: [], pasos: 2 });
      const ev = deRonda(d, r);
      expect(ev.find((e) => e.evento === 'directiva_final')).toMatchObject({ directiva: 'report_error', valida: true });
      expect(ev.find((e) => e.evento === 'intencion_fin')).toMatchObject({ resultado: 'ok' });
      expect(ev.find((e) => e.evento === 'ronda_fin')).toMatchObject({ estado: 'sin_novedades' });
    });
  });

  it('SIN_NOVEDADES solo vale en una ronda: en el turno de una persona se reemplaza como cualquier código inventado', async () => {
    const llm = new ScriptedProvider([sinNovedades()]);
    await conAcciones(llm, async (d) => {
      const s = d.orquestador.crearSesion(contextoDe('operador'));
      const sobres = await s.texto('cuál es la posición de tesorería');
      expect(JSON.stringify(sobres)).toContain('AGENTE_SIN_RESOLUCION');
      expect(JSON.stringify(sobres)).not.toContain(CODIGO_SIN_NOVEDADES);
    });
  });

  it('error del modelo: estado error con LLM_NO_DISPONIBLE y un aviso, sin lanzar', async () => {
    const roto: LlmProvider = {
      nombre: 'roto',
      async generate(): Promise<LlmResponse> {
        throw new LlmError('caído', undefined, 'LLM_NO_DISPONIBLE');
      },
    };
    await conAcciones(roto, async (d) => {
      const r = await d.orquestador.crearSesion(contextoDe('operador')).correrRonda('tesoreria', consigna);
      expect(r).toMatchObject({ estado: 'error', codigo: 'LLM_NO_DISPONIBLE', pasos: 1 });
      expect(r.sobres).toHaveLength(1);
      expect(r.sobres[0]).toMatchObject({ component: 'ErrorNotice' });
      for (const e of deRonda(d, r)) expect(e['iniciada_por']).toBe('servidor');
    });
  });

  it('dominio inexistente: error RONDA_DOMINIO_DESCONOCIDO, sin llamar al modelo, con la traza marcada', async () => {
    const llm = new ScriptedProvider([]);
    await conAcciones(llm, async (d) => {
      const s = d.orquestador.crearSesion(contextoDe('operador'));
      const r = await s.correrRonda('astrologia', consigna);
      expect(r).toMatchObject({ estado: 'error', codigo: 'RONDA_DOMINIO_DESCONOCIDO', dominio: 'astrologia', pasos: 0, gastoUsd: null });
      expect(r.sobres).toHaveLength(1);
      expect(llm.llamadas).toHaveLength(0);
      const ev = deRonda(d, r);
      expect(nombres(ev)).toEqual(['intencion_inicio', 'ronda_inicio', 'ronda_fin', 'intencion_fin']);
      for (const e of ev) expect(e['iniciada_por']).toBe('servidor');
      expect(s.ultimaCorrida).toBeUndefined();
    });
  });

  it('una ronda con un rol de solo lectura funciona: las lecturas son para todos los roles y todo queda marcado', async () => {
    await conAcciones(new ScriptedProvider([llamada('posicion_tesoreria', {}), final('KpiTiles')]), async (d) => {
      const r = await d.orquestador.crearSesion(contextoDe('lectura')).correrRonda('tesoreria', consigna);
      expect(r.estado).toBe('resultado');
      for (const l of d.trace.eventos) expect(l['iniciada_por']).toBe('servidor');
    });
  });
});

describe('ronda: serialización con los turnos de la persona', () => {
  /** Proveedor que mide cuántas llamadas están en vuelo a la vez. */
  class Medidor implements LlmProvider {
    readonly nombre = 'medidor';
    enVuelo = 0;
    maximo = 0;
    constructor(private readonly interno: LlmProvider) {}
    async generate(req: LlmRequest): Promise<LlmResponse> {
      this.enVuelo++;
      this.maximo = Math.max(this.maximo, this.enVuelo);
      try {
        await new Promise((r) => setTimeout(r, 5));
        return await this.interno.generate(req);
      } finally {
        this.enVuelo--;
      }
    }
  }

  it('dos rondas y un turno lanzados a la vez corren de a uno y sus eventos no se intercalan', async () => {
    const paso = (): PasoGuion[] => [llamada('posicion_tesoreria', {}), final('KpiTiles')];
    const llm = new Medidor(new ScriptedProvider([...paso(), ...paso(), ...paso()]));
    await conAcciones(llm, async (d) => {
      const s = d.orquestador.crearSesion(contextoDe('operador'));
      const [a, persona, b] = await Promise.all([s.correrRonda('tesoreria', consigna), s.texto('cuál es la posición de tesorería'), s.correrRonda('tesoreria', consigna)]);
      expect(llm.maximo).toBe(1);
      expect(a.estado).toBe('resultado');
      expect(b.estado).toBe('resultado');
      expect(persona.some((x) => x['component'] === 'KpiTiles')).toBe(true);
      // Cada intención empieza y termina antes de que empiece la siguiente.
      const marcos = d.trace.eventos.filter((e) => e.evento === 'intencion_inicio' || e.evento === 'intencion_fin').map((e) => `${e.evento}:${e.intent_id}`);
      expect(marcos).toHaveLength(6);
      for (let i = 0; i < marcos.length; i += 2) expect(marcos[i]!.split(':')[1]).toBe(marcos[i + 1]!.split(':')[1]);
      // Y en orden de llegada.
      expect(marcos[0]!.split(':')[1]).toBe(a.intentId);
      expect(marcos[4]!.split(':')[1]).toBe(b.intentId);
    });
  });

  it('un fallo en una corrida no frena la cola', async () => {
    const llm = new ScriptedProvider([llamada('posicion_tesoreria', {}), final('KpiTiles')]);
    await conAcciones(llm, async (d) => {
      const s = d.orquestador.crearSesion(contextoDe('operador'));
      const [mala, buena] = await Promise.allSettled([s.correrRonda('tesoreria', { ...consigna, topeUsd: -1 }), s.correrRonda('tesoreria', consigna)]);
      expect(mala.status).toBe('rejected');
      expect(buena.status).toBe('fulfilled');
    });
  });

  it('descartar la tarjeta (ui.dismissed por la persona) no espera a la corrida en curso: sigue pudiendo cortarla', async () => {
    let liberar!: () => void;
    const bloqueo = new Promise<void>((r) => (liberar = r));
    const interno = new ScriptedProvider([llamada('posicion_tesoreria', {}), final('KpiTiles')]);
    const lento: LlmProvider = {
      nombre: 'lento',
      async generate(req) {
        await bloqueo;
        return interno.generate(req);
      },
    };
    await conAcciones(lento, async (d) => {
      const s = d.orquestador.crearSesion(contextoDe('operador'));
      const turno = s.texto('cuál es la posición de tesorería');
      await new Promise((r) => setTimeout(r, 10));
      const intentId = d.trace.eventos.find((e) => e.evento === 'intencion_inicio')!.intent_id;
      // Esta llamada tiene que resolverse ya, sin esperar a que `turno` termine.
      await s.manejar({ v: '1.0', type: 'ui.dismissed', message_id: 'm9', intent_id: intentId, reason: 'user' });
      liberar();
      const sobres = await turno;
      expect(JSON.stringify(sobres)).toContain('Cancelado');
    });
  });
});

describe('ronda con plantilla', () => {
  const plantilla = definirPlantillaRonda({
    id: 'ronda_prueba',
    version: 3,
    consigna: 'Revisá la posición de tesorería y avisá si hay algo que valga la pena mirar.',
    contexto: 'Memoria: {{memoria}}. Foco: {{foco}}.',
    variables: [
      { nombre: 'memoria', descripcion: 'Resumen de la memoria.', maxLargo: 200 },
      { nombre: 'foco', descripcion: 'Qué mirar.', obligatoria: false, porDefecto: 'ninguno', maxLargo: 100 },
    ],
  });
  const topes = { topeUsd: 1, topePasos: 4 };

  it('el modelo ve la consigna y el contexto armados, con el valor delimitado como dato', async () => {
    const llm = new ScriptedProvider([sinNovedades()]);
    await conAcciones(llm, async (d) => {
      const r = await d.orquestador.crearSesion(contextoDe('lectura')).correrRonda('tesoreria', { plantilla, variables: { memoria: 'caja_baja 2026-12-01 rechazada', foco: 'depósitos' }, ...topes });
      expect(r.estado).toBe('sin_novedades');
      const visto = llm.entradasSerializadas();
      expect(visto).toContain('Consigna de la ronda: Revisá la posición de tesorería');
      expect(visto).toContain('Memoria: «caja_baja 2026-12-01 rechazada». Foco: «depósitos».');
      expect(visto).toContain(AVISO_DATOS);
    });
  });

  it('la traza lleva plantilla_id, plantilla_version y los nombres de las variables provistas; nunca los valores', async () => {
    const llm = new ScriptedProvider([sinNovedades()]);
    await conAcciones(llm, async (d) => {
      const valor = 'valor-de-memoria-que-no-va-a-la-traza';
      const foco = 'foco-que-tampoco-va';
      const r = await d.orquestador.crearSesion(contextoDe('lectura')).correrRonda('tesoreria', { plantilla, variables: { memoria: valor, foco }, ...topes });
      const ev = deRonda(d, r);
      const inicio = ev.find((e) => e.evento === 'ronda_inicio')!;
      expect(inicio).toMatchObject({ plantilla_id: 'ronda_prueba', plantilla_version: 3, plantilla_variables: ['foco', 'memoria'] });
      const traza = JSON.stringify(ev);
      expect(traza).not.toContain(valor);
      expect(traza).not.toContain(foco);
      // la consigna de la traza es la de la plantilla, sin valores sustituidos
      expect(ev.find((e) => e.evento === 'intencion_inicio')!['texto']).toBe(plantilla.consigna);
      expect(ev.every((e) => e['iniciada_por'] === INICIADA_POR_SERVIDOR)).toBe(true);
    });
  });

  it('si la variable opcional no se pasa, la traza no la nombra y el modelo ve el valor por defecto; una ronda cruda no lleva campos de plantilla', async () => {
    const llm = new ScriptedProvider([sinNovedades(), sinNovedades()]);
    await conAcciones(llm, async (d) => {
      const s = d.orquestador.crearSesion(contextoDe('lectura'));
      const r = await s.correrRonda('tesoreria', { plantilla, variables: { memoria: 'm' }, ...topes });
      expect(deRonda(d, r).find((e) => e.evento === 'ronda_inicio')).toMatchObject({ plantilla_variables: ['memoria'] });
      expect(llm.entradasSerializadas()).toContain('Foco: «ninguno».');
      const cruda = await s.correrRonda('tesoreria', consigna);
      const inicio = deRonda(d, cruda).find((e) => e.evento === 'ronda_inicio')!;
      expect(Object.keys(inicio).some((k) => k.startsWith('plantilla_'))).toBe(false);
    });
  });

  it('consigna/contexto crudos y plantilla/variables son excluyentes: con las dos formas la ronda no corre ni llama al modelo', async () => {
    const llm = new ScriptedProvider([]);
    await conAcciones(llm, async (d) => {
      const s = d.orquestador.crearSesion(contextoDe('lectura'));
      const mezcla = [
        { plantilla, variables: { memoria: 'm' }, consigna: 'otra', ...topes },
        { plantilla, variables: { memoria: 'm' }, contexto: 'otro', ...topes },
        { consigna: 'x', variables: { memoria: 'm' }, ...topes },
      ];
      for (const m of mezcla) await expect(s.correrRonda('tesoreria', m as never)).rejects.toThrow(TypeError);
      await expect(s.correrRonda('tesoreria', { plantilla, variables: { memoria: 'm' }, consigna: 'otra', ...topes } as never)).rejects.toThrow(/no las dos formas/);
      expect(llm.llamadas).toHaveLength(0);
      expect(d.trace.eventos.filter((e) => e.evento === 'ronda_inicio')).toEqual([]);
    });
  });

  it('un error de la plantilla (falta una obligatoria, sobra una variable, valor largo) es un error de quien dispara la ronda: rechaza sin correr', async () => {
    const llm = new ScriptedProvider([]);
    await conAcciones(llm, async (d) => {
      const s = d.orquestador.crearSesion(contextoDe('lectura'));
      await expect(s.correrRonda('tesoreria', { plantilla, variables: {}, ...topes })).rejects.toBeInstanceOf(ErrorPlantillaRonda);
      await expect(s.correrRonda('tesoreria', { plantilla, ...topes })).rejects.toMatchObject({ codigo: 'VARIABLE_FALTANTE' });
      await expect(s.correrRonda('tesoreria', { plantilla, variables: { memoria: 'm', otra: 'x' }, ...topes })).rejects.toMatchObject({ codigo: 'VARIABLE_NO_DECLARADA' });
      await expect(s.correrRonda('tesoreria', { plantilla, variables: { memoria: 'x'.repeat(201) }, ...topes })).rejects.toMatchObject({ codigo: 'VALOR_MUY_LARGO' });
      await expect(s.correrRonda('tesoreria', { plantilla, variables: { memoria: 'm' }, topeUsd: 0, topePasos: 4 })).rejects.toThrow(RangeError);
      expect(llm.llamadas).toHaveLength(0);
    });
  });

  it('los topes de largo de la ronda se siguen aplicando a lo crudo', async () => {
    const llm = new ScriptedProvider([]);
    await conAcciones(llm, async (d) => {
      const s = d.orquestador.crearSesion(contextoDe('lectura'));
      await expect(s.correrRonda('tesoreria', { consigna: 'x'.repeat(2_001), ...topes })).rejects.toThrow(RangeError);
      await expect(s.correrRonda('tesoreria', { ...consigna, contexto: 'x'.repeat(8_001) })).rejects.toThrow(RangeError);
    });
  });
});
