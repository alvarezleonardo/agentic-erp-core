import { LlmError, ScriptedProvider, llamada, type LlmResponse } from '@agentic-erp/llm';
import type { Obj } from '@agentic-erp/mcp-contract';
import { describe, expect, it, vi } from 'vitest';
import { ExportadorOtlp, Herramientas, Orquestador, RegistroAgentes, Router, Trace, exportarOtlp, trazaAOtlp, type EventoTraza, type OpcionesOrquestador } from '../src/index.js';
import { AHORA, CTX, ClienteFalso, agenteDePrueba } from './fakes.js';

/** Reloj que avanza `paso` ms en cada lectura: las duraciones salen deterministas. */
const relojPaso = (paso = 5) => {
  let t = 0;
  return () => (t += paso);
};
const relojFecha = () => {
  let t = AHORA.getTime();
  return () => new Date((t += 1));
};
const uso = (entrada: number, salida: number, costo: number) => ({ modelo: 'modelo-x', tokensEntrada: entrada, tokensSalida: salida, costoUsd: costo });
const conUso = (r: LlmResponse, u = uso(100, 20, 0.001)): LlmResponse => ({ ...r, uso: u });
const fuenteDe = (req: Parameters<Extract<Parameters<ScriptedProvider['agregar']>[0], (...a: never[]) => unknown>>[0]) => {
  const ultimo = [...req.messages].reverse().find((m) => m.role === 'tool');
  return ultimo?.role === 'tool' ? (ultimo.results[0]?.result as Obj) : {};
};
const render = (req: Parameters<Extract<Parameters<ScriptedProvider['agregar']>[0], (...a: never[]) => unknown>>[0]): LlmResponse => {
  const r = fuenteDe(req);
  return conUso(llamada('render_ui', { component: 'DataTable', proposal_id: r['proposal_id'] ?? r['source_id'] }), uso(50, 10, 0.0005));
};

const renderTarjeta = (req: Parameters<Extract<Parameters<ScriptedProvider['agregar']>[0], (...a: never[]) => unknown>>[0]): LlmResponse =>
  conUso(llamada('render_ui', { component: 'ConfirmationCard', proposal_id: fuenteDe(req)['proposal_id'], data: { total: { monto: '1.00', moneda: 'USD' } } }), uso(50, 10, 0.0005));

async function armar(guion: ConstructorParameters<typeof ScriptedProvider>[0], o: Partial<OpcionesOrquestador> = {}, trace = new Trace({ reloj: relojFecha() })) {
  const cliente = new ClienteFalso();
  const herramientas = await Herramientas.desde(cliente, { capacidades: [] });
  const llm = new ScriptedProvider(guion);
  const orq = new Orquestador({
    router: new Router({ dominios: [{ nombre: 'cosas', descripcion: 'Cosas' }, { nombre: 'otras', descripcion: 'Otras' }], reglas: [{ dominio: 'cosas', patron: /\bcosas\b/ }] }),
    agentes: new RegistroAgentes([agenteDePrueba(), agenteDePrueba({ nombre: 'otras', dominio: 'otras' })]),
    llm,
    herramientas,
    trace,
    reloj: () => AHORA,
    ahoraMs: relojPaso(),
    ...o,
  });
  return { orq, trace, cliente, llm };
}
const evento = (trace: Trace, nombre: string): EventoTraza => trace.eventos.find((e) => e.evento === nombre) as EventoTraza;

describe('trazas medibles', () => {
  it('con un reloj inyectado las duraciones y el uso del modelo son deterministas', async () => {
    const { orq, trace } = await armar([conUso(llamada('leer_tabla', {})), render]);
    await orq.crearSesion(CTX).texto('mostrame las cosas');
    expect(evento(trace, 'router')).toMatchObject({ duracion_ms: 5, origen: 'reglas' });
    expect(trace.eventos.filter((e) => e.evento === 'llm_respuesta').map((e) => e['duracion_ms'])).toEqual([5, 5]);
    expect(evento(trace, 'llm_respuesta')).toMatchObject({ modelo: 'modelo-x', entrada_tok: 100, salida_tok: 20, costo_usd: 0.001 });
    expect(evento(trace, 'tool_ok')).toMatchObject({ tool: 'leer_tabla', duracion_ms: 5 });
    // dos corridas con el mismo guion dan exactamente los mismos números
    const b = await armar([conUso(llamada('leer_tabla', {})), render]);
    await b.orq.crearSesion(CTX).texto('mostrame las cosas');
    const nums = (t: Trace) => t.eventos.map((e) => [e.evento, e['duracion_ms'], e['entrada_tok']]);
    expect(nums(b.trace)).toEqual(nums(trace));
  });

  it('un token de confirmación sigue redactándose y los campos de uso no', () => {
    const t = new Trace();
    t.registrar('tr', 'int', 'llm_respuesta', { entrada_tok: 12, salida_tok: 3, costo_usd: 0.5, modelo: 'm', confirmation_token: 'cft_secreto_0123456789', tokens_entrada: 9 });
    const e = t.eventos[0] as EventoTraza;
    expect(e).toMatchObject({ entrada_tok: 12, salida_tok: 3, costo_usd: 0.5, modelo: 'm', confirmation_token: '[redactado]', tokens_entrada: '[redactado]' });
    expect(t.serializado()).not.toContain('cft_secreto');
  });

  it('sin uso del proveedor no hay campos de uso y el costo del cierre es null', async () => {
    const { orq, trace } = await armar([llamada('leer_tabla', {}), (req) => llamada('render_ui', { component: 'DataTable', proposal_id: fuenteDe(req)['source_id'] })]);
    await orq.crearSesion(CTX).texto('mostrame las cosas');
    expect(evento(trace, 'llm_respuesta')).not.toHaveProperty('modelo');
    expect(evento(trace, 'intencion_fin')).toMatchObject({ resultado: 'ok', llamadas_modelo: 2, entrada_tok: 0, salida_tok: 0, costo_usd: null, tools: 1 });
  });

  it('llm_error lleva duración y código', async () => {
    const { orq, trace } = await armar([() => { throw new LlmError('caído', undefined, 'LLM_NO_DISPONIBLE'); }]);
    await orq.crearSesion(CTX).texto('mostrame las cosas');
    expect(evento(trace, 'llm_error')).toMatchObject({ duracion_ms: 5, codigo: 'LLM_NO_DISPONIBLE' });
    expect(evento(trace, 'intencion_fin')).toMatchObject({ resultado: 'error', codigo: 'LLM_NO_DISPONIBLE', llamadas_modelo: 1 });
  });

  it('el router con modelo suma su uso al evento y a los totales', async () => {
    const llmRouter = new ScriptedProvider([conUso(llamada('plan_intent', { dominios: ['cosas'] }), uso(30, 5, 0.0002))]);
    const router = new Router({ dominios: [{ nombre: 'cosas', descripcion: 'Cosas' }], reglas: [], llm: llmRouter });
    const { orq, trace } = await armar([conUso(llamada('leer_tabla', {}), uso(10, 1, 0.1)), render], { router });
    await orq.crearSesion(CTX).texto('algo raro');
    expect(evento(trace, 'router')).toMatchObject({ origen: 'llm', modelo: 'modelo-x', entrada_tok: 30, salida_tok: 5, costo_usd: 0.0002, duracion_ms: 5 });
    const fin = evento(trace, 'intencion_fin');
    expect(fin).toMatchObject({ llamadas_modelo: 3, entrada_tok: 90, salida_tok: 16, resultado: 'ok' });
    expect(fin['costo_usd']).toBeCloseTo(0.1007);
  });

  it('confirmación: duración de la llamada al servidor en aplicada, rechazada de origen servidor y sin respuesta', async () => {
    const { orq, trace, cliente } = await armar([]);
    const s = orq.crearSesion(CTX);
    const prep = async () => {
      const [tarjeta] = await s.comando({ tool: 'preparar_cosa', args: {} }, 'directo');
      const d = (tarjeta as Obj)['data'] as Obj;
      return { tarjeta: tarjeta as Obj, accion: { v: '1.0', type: 'ui.action', message_id: 'm', intent_id: (tarjeta as Obj)['intent_id'], action_id: 'confirmar', proposal_id: d['proposal_id'], confirmation: { confirmation_token: d['confirmation_token'], idempotency_key: 'idk_12345678' } } };
    };
    cliente.alConfirmar = () => ({ ok: false, datos: { codigo: 'PROPUESTA_EXPIRADA', mensaje: 'Venció.' } });
    await s.manejar((await prep()).accion);
    expect(evento(trace, 'confirmacion_rechazada')).toMatchObject({ origen: 'servidor', duracion_ms: 5 });
    cliente.alConfirmar = () => ({ ok: true, datos: { estado: 'confirmado', idempotente: false, mensaje: 'Listo' } });
    await s.manejar((await prep()).accion);
    expect(evento(trace, 'confirmacion_aplicada')).toMatchObject({ duracion_ms: 5, idempotente: false });
    const original = cliente.llamar.bind(cliente);
    cliente.llamar = async (n, a, c) => {
      if (n === 'confirmar_cosa') throw new Error('red caída');
      return original(n, a, c);
    };
    await s.manejar((await prep()).accion);
    expect(evento(trace, 'confirmacion_sin_respuesta')).toMatchObject({ duracion_ms: 5 });
  });
});

describe('intencion_fin', () => {
  it('modo directo: ok y error, una sola vez cada uno', async () => {
    const { orq, trace } = await armar([]);
    const s = orq.crearSesion(CTX);
    await s.comando({ tool: 'leer_tabla', args: {} }, 'directo');
    await s.comando({ tool: 'confirmar_cosa', args: {} }, 'directo');
    const fines = trace.eventos.filter((e) => e.evento === 'intencion_fin');
    expect(fines).toHaveLength(2);
    expect(fines[0]).toMatchObject({ resultado: 'ok', tools: 1, llamadas_modelo: 0, costo_usd: null });
    expect(fines[1]).toMatchObject({ resultado: 'error', codigo: 'COMANDO_NO_PERMITIDO', tools: 0 });
    expect(evento(trace, 'tool_ok')).toHaveProperty('duracion_ms');
  });

  it('un error de tool terminado en report_error lleva el código', async () => {
    const { orq, trace } = await armar([llamada('leer_error', {}), llamada('report_error', { codigo: 'NO_ENCONTRADO', mensaje: 'No hay nada.' })]);
    await orq.crearSesion(CTX).texto('mostrame las cosas');
    expect(evento(trace, 'tool_error')).toHaveProperty('duracion_ms');
    expect(trace.eventos.filter((e) => e.evento === 'intencion_fin')).toEqual([expect.objectContaining({ resultado: 'error', codigo: 'NO_ENCONTRADO', tools: 1 })]);
  });

  it('cancelada por la persona', async () => {
    const cabina: { s?: ReturnType<Orquestador['crearSesion']> } = {};
    const { orq, trace } = await armar([
      () => {
        const intentId = String(evento(trace, 'intencion_inicio').intent_id);
        void cabina.s?.manejar({ v: '1.0', type: 'ui.dismissed', message_id: 'm9', intent_id: intentId, reason: 'user' });
        return llamada('leer_tabla', {});
      },
    ]);
    cabina.s = orq.crearSesion(CTX);
    await cabina.s.texto('mostrame las cosas');
    const fines = trace.eventos.filter((e) => e.evento === 'intencion_fin');
    expect(fines).toHaveLength(1);
    expect(fines[0]).toMatchObject({ resultado: 'cancelada' });
  });

  it('aclaración: cierra con aclaracion y la reanudación cierra su propio tramo, sin duplicar', async () => {
    const { orq, trace } = await armar([conUso(llamada('leer_tabla', {})), render], { router: new Router({ dominios: [{ nombre: 'cosas', descripcion: 'Cosas' }, { nombre: 'otras', descripcion: 'Otras' }], reglas: [] }) });
    const s = orq.crearSesion(CTX);
    const sobres = await s.texto('no se que quiero');
    const clar = sobres.find((x) => x['component'] === 'Clarification') as Obj;
    expect(trace.eventos.filter((e) => e.evento === 'intencion_fin')).toEqual([expect.objectContaining({ resultado: 'aclaracion' })]);
    await s.manejar({ v: '1.0', type: 'ui.action', message_id: 'm2', intent_id: clar['intent_id'], action_id: 'elegir', option_id: 'cosas' });
    const fines = trace.eventos.filter((e) => e.evento === 'intencion_fin');
    expect(fines.map((f) => f['resultado'])).toEqual(['aclaracion', 'ok']);
    expect(fines[1]).toMatchObject({ llamadas_modelo: 2, entrada_tok: 150, tools: 1 });
  });
});

describe('Trace.alRegistrar', () => {
  it('recibe el evento ya redactado y una excepción del suscriptor no rompe registrar', () => {
    const vistos: EventoTraza[] = [];
    const t = new Trace({
      alRegistrar: (e) => {
        vistos.push(e);
        throw new Error('suscriptor roto');
      },
    });
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => t.registrar('tr', 'int', 'x', { confirmation_token: 'secreto', n: 1 })).not.toThrow();
    error.mockRestore();
    expect(vistos).toHaveLength(1);
    expect(vistos[0]).toMatchObject({ confirmation_token: '[redactado]', n: 1 });
    expect(t.eventos).toHaveLength(1);
  });
});

/** Traza armada a mano, con instantes y duraciones conocidos. */
const T0 = Date.parse('2026-03-31T12:00:10.000Z');
const iso = (ms: number): string => new Date(T0 + ms).toISOString();
const ev = (ms: number, evento: string, datos: Obj = {}, traceId = 'tr_1', intentId = 'int_1'): EventoTraza => ({ ts: iso(ms), trace_id: traceId, intent_id: intentId, evento, ...datos });
const TRAZA: EventoTraza[] = [
  ev(0, 'intencion_inicio', { texto: 'cobrale a Juan Pérez 5000', rol: 'cajero' }),
  ev(10, 'router', { plan: ['cobranzas'], origen: 'reglas', duracion_ms: 1 }),
  ev(20, 'agente_inicio', { agente: 'cobranzas', tools: 3 }),
  ev(120, 'llm_respuesta', { agente: 'cobranzas', paso: 1, llamadas: ['preparar_cobranza'], texto: false, duracion_ms: 100, modelo: 'modelo-x', entrada_tok: 200, salida_tok: 30, costo_usd: 0.002 }),
  ev(121, 'tool_llamada', { agente: 'cobranzas', tool: 'preparar_cobranza', args: { cliente: 'Juan Pérez', importe: '5000' } }),
  ev(122, 'tool_reintento', { agente: 'cobranzas', tool: 'preparar_cobranza', intentos: 2 }),
  ev(170, 'propuesta_guardada', { agente: 'cobranzas', tool: 'preparar_cobranza', proposal_id: 'prop_0001', duracion_ms: 49 }),
  ev(180, 'tool_error', { agente: 'cobranzas', tool: 'leer_saldo', resultado: { codigo: 'NO_ENCONTRADO', mensaje: 'Saldo secreto de Juan' }, duracion_ms: 4 }),
  ev(300, 'llm_respuesta', { agente: 'cobranzas', paso: 2, llamadas: ['render_ui'], texto: false, duracion_ms: 120, modelo: 'modelo-x', entrada_tok: 300, salida_tok: 10, costo_usd: 0.003 }),
  ev(301, 'directiva_final', { agente: 'cobranzas', directiva: 'render_ui', componente: 'ConfirmationCard', fuente: 'prop_0001', valida: true }),
  ev(310, 'intencion_fin', { resultado: 'ok', duracion_ms: 310, llamadas_modelo: 2, entrada_tok: 500, salida_tok: 40, costo_usd: 0.005, tools: 2 }),
  ev(900, 'confirmacion_enviada', { proposal_id: 'prop_0001', tool: 'confirmar_cobranza', step_up: 'supervisor', con_autorizacion: true, motivo: 'motivo reservado del supervisor' }),
  ev(960, 'confirmacion_aplicada', { proposal_id: 'prop_0001', tool: 'confirmar_cobranza', idempotente: false, duracion_ms: 60 }),
];
const spansDe = (c: ReturnType<typeof trazaAOtlp>) => c.resourceSpans[0]!.scopeSpans[0]!.spans;
const attr = (s: { attributes: { key: string; value: Record<string, unknown> }[] }, k: string) => s.attributes.find((a) => a.key === k)?.value;

describe('trazaAOtlp', () => {
  const cuerpo = trazaAOtlp(TRAZA, { servicio: 'mi-servicio' });
  const spans = spansDe(cuerpo);
  const por = (nombre: string) => spans.filter((s) => s.name === nombre);

  it('estructura OTLP/JSON: recurso, alcance, ids en hex y tiempos como string', () => {
    expect(cuerpo.resourceSpans[0]!.resource.attributes).toEqual([{ key: 'service.name', value: { stringValue: 'mi-servicio' } }]);
    for (const s of spans) {
      expect(s.traceId).toMatch(/^[0-9a-f]{32}$/);
      expect(s.spanId).toMatch(/^[0-9a-f]{16}$/);
      expect(typeof s.startTimeUnixNano).toBe('string');
      expect(BigInt(s.endTimeUnixNano)).toBeGreaterThanOrEqual(BigInt(s.startTimeUnixNano));
    }
    expect(new Set(spans.map((s) => s.spanId)).size).toBe(spans.length);
    expect(new Set(spans.filter((s) => s.name !== 'execute_tool confirmar_cobranza').map((s) => s.traceId)).size).toBe(1);
  });

  it('un span raíz por intención y los hijos cuelgan de él; la confirmación posterior queda sin padre', () => {
    const [raiz] = por('intencion');
    expect(raiz?.parentSpanId).toBeUndefined();
    expect(spans.filter((s) => s.name !== 'intencion' && s.parentSpanId === raiz?.spanId).map((s) => s.name).sort()).toEqual(['chat modelo-x', 'chat modelo-x', 'execute_tool leer_saldo', 'execute_tool preparar_cobranza', 'router']);
    expect(por('execute_tool confirmar_cobranza')[0]?.parentSpanId).toBeUndefined();
  });

  it('el inicio de cada hijo es el cierre menos duracion_ms, y la raíz abarca la intención', () => {
    const llm = por('chat modelo-x')[0]!;
    expect(BigInt(llm.endTimeUnixNano) - BigInt(llm.startTimeUnixNano)).toBe(100n * 1_000_000n);
    expect(llm.endTimeUnixNano).toBe((BigInt(T0 + 120) * 1_000_000n).toString());
    const raiz = por('intencion')[0]!;
    expect(raiz.startTimeUnixNano).toBe((BigInt(T0) * 1_000_000n).toString());
    expect(raiz.endTimeUnixNano).toBe((BigInt(T0 + 310) * 1_000_000n).toString());
  });

  it('atributos de GenAI y propios', () => {
    const llm = por('chat modelo-x')[0]!;
    expect(attr(llm, 'gen_ai.operation.name')).toEqual({ stringValue: 'chat' });
    expect(attr(llm, 'gen_ai.request.model')).toEqual({ stringValue: 'modelo-x' });
    expect(attr(llm, 'gen_ai.usage.input_tokens')).toEqual({ intValue: '200' });
    expect(attr(llm, 'gen_ai.usage.output_tokens')).toEqual({ intValue: '30' });
    expect(llm.kind).toBe(3);
    const tool = por('execute_tool preparar_cobranza')[0]!;
    expect(attr(tool, 'gen_ai.tool.name')).toEqual({ stringValue: 'preparar_cobranza' });
    expect(attr(tool, 'agentic_erp.proposal_id')).toEqual({ stringValue: 'prop_0001' });
    expect(attr(tool, 'agentic_erp.intentos')).toEqual({ intValue: '2' });
    const falla = por('execute_tool leer_saldo')[0]!;
    expect(falla.status).toEqual({ code: 2 });
    expect(attr(falla, 'error.type')).toEqual({ stringValue: 'NO_ENCONTRADO' });
    const raiz = por('intencion')[0]!;
    expect(attr(raiz, 'agentic_erp.componente_final')).toEqual({ stringValue: 'ConfirmationCard' });
    expect(attr(raiz, 'agentic_erp.costo_usd')).toEqual({ doubleValue: 0.005 });
    const conf = por('execute_tool confirmar_cobranza')[0]!;
    expect(attr(conf, 'agentic_erp.step_up_exigido')).toEqual({ boolValue: true });
    expect(attr(conf, 'agentic_erp.idempotente')).toEqual({ boolValue: false });
  });

  it('es determinista: reexportar da los mismos ids', () => {
    expect(JSON.stringify(trazaAOtlp(TRAZA, { servicio: 'mi-servicio' }))).toBe(JSON.stringify(cuerpo));
  });

  it('no sale ningún argumento, texto de la persona, motivo ni valor de resultado', () => {
    const json = JSON.stringify(cuerpo);
    for (const s of ['Juan', 'Pérez', '5000', 'cobrale', 'motivo reservado', 'Saldo secreto', 'cajero', 'args']) expect(json).not.toContain(s);
  });

  it('incluirTexto suma solo el texto de la intención al span raíz', () => {
    const json = JSON.stringify(trazaAOtlp(TRAZA, { incluirTexto: true }));
    expect(json).toContain('cobrale a Juan Pérez 5000');
    const raiz = spansDe(trazaAOtlp(TRAZA, { incluirTexto: true })).find((s) => s.name === 'intencion')!;
    expect(attr(raiz, 'agentic_erp.texto')).toEqual({ stringValue: 'cobrale a Juan Pérez 5000' });
    expect(json).not.toContain('motivo reservado');
    expect(json).not.toContain('Saldo secreto');
  });

  it('una intención en error marca el estado de la raíz', () => {
    const c = trazaAOtlp([ev(0, 'intencion_inicio', { texto: 'x' }), ev(50, 'intencion_fin', { resultado: 'error', codigo: 'TOPE_DE_PASOS', duracion_ms: 50, llamadas_modelo: 0, tools: 0, entrada_tok: 0, salida_tok: 0, costo_usd: null })]);
    const raiz = spansDe(c)[0]!;
    expect(raiz.status).toEqual({ code: 2 });
    expect(attr(raiz, 'error.type')).toEqual({ stringValue: 'TOPE_DE_PASOS' });
    expect(raiz.attributes.some((a) => a.key === 'agentic_erp.costo_usd')).toBe(false);
  });
});

describe('exportarOtlp', () => {
  it('hace POST JSON al endpoint con las cabeceras y devuelve ok y status', async () => {
    const f = vi.fn(async () => new Response('{}', { status: 200 }));
    const r = await exportarOtlp(TRAZA, { url: 'http://colector:4318/v1/traces', headers: { authorization: 'Bearer abc' }, fetch: f as unknown as typeof fetch });
    expect(r).toEqual({ ok: true, status: 200 });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://colector:4318/v1/traces');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({ 'content-type': 'application/json', authorization: 'Bearer abc' });
    expect(JSON.parse(String(init.body))).toHaveProperty('resourceSpans');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('un estado de error no lanza', async () => {
    const f = (async () => new Response('no', { status: 503 })) as unknown as typeof fetch;
    expect(await exportarOtlp(TRAZA, { url: 'http://x', fetch: f })).toEqual({ ok: false, status: 503 });
  });

  it('una excepción de red no lanza y deja el motivo', async () => {
    const f = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    const r = await exportarOtlp(TRAZA, { url: 'http://x', fetch: f });
    expect(r.ok).toBe(false);
    expect(r.motivo).toContain('fetch failed');
  });

  it('sin spans no hace ninguna petición', async () => {
    const f = vi.fn();
    expect(await exportarOtlp([ev(0, 'agente_inicio')], { url: 'http://x', fetch: f as unknown as typeof fetch })).toMatchObject({ ok: true, motivo: 'sin_spans' });
    expect(f).not.toHaveBeenCalled();
  });
});

describe('ExportadorOtlp', () => {
  const cuerpos = (f: ReturnType<typeof vi.fn>) => f.mock.calls.map((c) => JSON.parse(String((c[1] as RequestInit).body)) as ReturnType<typeof trazaAOtlp>);

  it('de punta a punta: exporta la intención al cerrar y la confirmación como traza corta', async () => {
    const f = vi.fn(async () => new Response('{}', { status: 200 }));
    const exportador = new ExportadorOtlp({ url: 'http://x/v1/traces', fetch: f as unknown as typeof fetch });
    const { orq } = await armar([conUso(llamada('preparar_cosa', {})), renderTarjeta], {}, new Trace({ reloj: relojFecha(), alRegistrar: exportador.alRegistrar }));
    const s = orq.crearSesion(CTX);
    const sobres = await s.texto('mostrame las cosas');
    await exportador.vaciar();
    expect(f).toHaveBeenCalledTimes(1);
    const [primero] = cuerpos(f);
    const nombres = spansDe(primero!).map((x) => x.name);
    expect(nombres).toEqual(expect.arrayContaining(['intencion', 'router', 'chat modelo-x', 'execute_tool preparar_cosa']));
    const raiz = spansDe(primero!).find((x) => x.name === 'intencion')!;
    expect(spansDe(primero!).filter((x) => x.name !== 'intencion').every((x) => x.parentSpanId === raiz.spanId)).toBe(true);

    const tarjeta = sobres.find((x) => x['component'] === 'ConfirmationCard') as Obj;
    const d = tarjeta['data'] as Obj;
    await s.manejar({ v: '1.0', type: 'ui.action', message_id: 'm', intent_id: tarjeta['intent_id'], action_id: 'confirmar', proposal_id: d['proposal_id'], confirmation: { confirmation_token: d['confirmation_token'], idempotency_key: 'idk_12345678' } });
    await exportador.vaciar();
    expect(f).toHaveBeenCalledTimes(2);
    const conf = spansDe(cuerpos(f)[1]!);
    expect(conf.map((x) => x.name)).toEqual(['execute_tool confirmar_cosa']);
    expect(conf[0]!.traceId).toBe(raiz.traceId);
    expect(new Set([...spansDe(primero!), ...conf].map((x) => x.spanId)).size).toBe(spansDe(primero!).length + 1);
    expect(JSON.stringify(cuerpos(f))).not.toContain(String(d['confirmation_token']));
  });

  it('un fallo del colector no rompe el flujo y se informa por alResultado', async () => {
    const resultados: unknown[] = [];
    const exportador = new ExportadorOtlp({ url: 'http://x', fetch: (async () => { throw new Error('sin red'); }) as unknown as typeof fetch, alResultado: (r) => resultados.push(r) });
    const { orq } = await armar([llamada('leer_tabla', {}), render], {}, new Trace({ alRegistrar: exportador.alRegistrar }));
    await expect(orq.crearSesion(CTX).texto('mostrame las cosas')).resolves.toBeDefined();
    await exportador.vaciar();
    expect(resultados).toEqual([expect.objectContaining({ ok: false })]);
  });

  it('descarta una traza que nunca cierra al pasar el tope de eventos', async () => {
    const f = vi.fn(async () => new Response('{}', { status: 200 }));
    const exportador = new ExportadorOtlp({ url: 'http://x', fetch: f as unknown as typeof fetch, maxEventosPorTraza: 3 });
    for (let i = 0; i < 10; i++) exportador.alRegistrar(ev(i, 'agente_inicio', {}, 'tr_zombi'));
    exportador.alRegistrar(ev(20, 'intencion_fin', { resultado: 'ok', duracion_ms: 20 }, 'tr_zombi'));
    await exportador.vaciar();
    const spans = f.mock.calls.length ? spansDe(cuerpos(f)[0]!) : [];
    expect(spans.length).toBeLessThanOrEqual(1);
  });
});
