import { LlmError, ScriptedProvider, llamada, type LlmProvider, type LlmRequest, type LlmResponse } from '@agentic-erp/llm';
import type { ContextoSesion, Obj, ResultadoTool, ToolClient, ToolMcp } from '@agentic-erp/mcp-contract';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgentRunner, Compositor, ContractValidator, Herramientas, ProposalStore } from '../src/index.js';
import { AHORA, CTX, agenteDePrueba, nuevaIntencion, nuevoTrace } from './fakes.js';

const esquema = (props: Obj = {}): Obj => ({ type: 'object', properties: { contexto: { type: 'object' }, ...props }, required: ['contexto'] });
const TOOLS: ToolMcp[] = [
  { nombre: 'leer_algo', descripcion: 'Lee.', esquema: esquema() },
  { nombre: 'preparar_con_clave', descripcion: 'Prepara con idempotencia.', esquema: esquema({ idempotency_key: { type: 'string' }, id_intencion: { type: 'string' } }) },
  { nombre: 'preparar_sin_clave', descripcion: 'Prepara sin idempotencia.', esquema: esquema() },
  { nombre: 'confirmar_algo', descripcion: 'Confirma.', esquema: esquema({ proposal_id: {}, confirmation_token: {}, idempotency_key: {}, autorizacion: {} }) },
];
const REF = { intentId: 'int_1', callId: 'call_1' };
const CONFIRMACION = { proposal_id: 'p', confirmation_token: 't', idempotency_key: 'k' };

/** Cliente que lanza las primeras `fallas` veces por tool (o se cuelga) y después responde ok. */
class ClienteInestable implements ToolClient {
  readonly llamadas: { nombre: string; args: Obj }[] = [];
  fallas = new Map<string, number>();
  colgar = false;
  /** Cuántas de las primeras llamadas se cuelgan (después responde). */
  colgarPrimeras = 0;
  respuesta: ResultadoTool = { ok: true, datos: { listo: true } };
  async listarTools(): Promise<ToolMcp[]> {
    return TOOLS;
  }
  llamar(nombre: string, args: Obj, _c: ContextoSesion | undefined): Promise<ResultadoTool> {
    this.llamadas.push({ nombre, args: structuredClone(args) });
    if (this.colgar || this.llamadas.length <= this.colgarPrimeras) return new Promise(() => {});
    const restantes = this.fallas.get(nombre) ?? 0;
    if (restantes > 0) {
      this.fallas.set(nombre, restantes - 1);
      return Promise.reject(new Error('ECONNRESET'));
    }
    return Promise.resolve(this.respuesta);
  }
  async cerrar(): Promise<void> {}
}

async function armar(cliente: ClienteInestable, opciones: Parameters<typeof Herramientas.desde>[1] = {}) {
  const esperas: number[] = [];
  const h = await Herramientas.desde(cliente, { verificar: false, timeoutToolMs: 0, esperar: async (ms) => void esperas.push(ms), azar: () => 0.5, ...opciones });
  return { h, esperas };
}

afterEach(() => vi.useRealTimers());

describe('reintento de lecturas', () => {
  it('reintenta una excepción del transporte, espera con backoff y devuelve el resultado con la cantidad de intentos', async () => {
    const c = new ClienteInestable();
    c.fallas.set('leer_algo', 1);
    const { h, esperas } = await armar(c);
    const r = await h.invocar('leer_algo', {}, CTX, REF);
    expect(r.resultado).toEqual({ ok: true, datos: { listo: true } });
    expect(r.intentos).toBe(2);
    expect(r.excepcion).toBeUndefined();
    expect(c.llamadas).toHaveLength(2);
    expect(esperas).toEqual([375]); // 500 ms con jitter 0.5
  });

  it('al agotar los intentos devuelve TOOL_NO_DISPONIBLE con la excepción y el total de intentos', async () => {
    const c = new ClienteInestable();
    c.fallas.set('leer_algo', 5);
    const { h } = await armar(c, { intentosLectura: 3 });
    const r = await h.invocar('leer_algo', {}, CTX, REF);
    expect(r.resultado).toMatchObject({ ok: false, datos: { codigo: 'TOOL_NO_DISPONIBLE' } });
    expect(r.excepcion).toBe('ECONNRESET');
    expect(r.intentos).toBe(3);
    expect(c.llamadas).toHaveLength(3);
  });

  it('un resultado de error del servidor (ok:false) no es una excepción: no se reintenta', async () => {
    const c = new ClienteInestable();
    c.respuesta = { ok: false, datos: { codigo: 'NO_ENCONTRADO', mensaje: 'nada' } };
    const { h, esperas } = await armar(c);
    const r = await h.invocar('leer_algo', {}, CTX, REF);
    expect(r.intentos).toBe(1);
    expect(c.llamadas).toHaveLength(1);
    expect(esperas).toEqual([]);
  });
});

describe('reintento de preparar_*', () => {
  it('con idempotency_key en el esquema se reintenta con EXACTAMENTE la misma clave e id_intencion', async () => {
    const c = new ClienteInestable();
    c.fallas.set('preparar_con_clave', 1);
    const { h } = await armar(c);
    const r = await h.invocar('preparar_con_clave', {}, CTX, REF);
    expect(r.intentos).toBe(2);
    expect(c.llamadas).toHaveLength(2);
    const [a, b] = c.llamadas.map((l) => l.args);
    expect(a?.['idempotency_key']).toMatch(/^idk_/);
    expect(a?.['id_intencion']).toMatch(/^int_/);
    expect(b).toEqual(a);
  });

  it('sin idempotency_key declarada no se reintenta', async () => {
    const c = new ClienteInestable();
    c.fallas.set('preparar_sin_clave', 1);
    const { h, esperas } = await armar(c);
    const r = await h.invocar('preparar_sin_clave', {}, CTX, REF);
    expect(r.resultado).toMatchObject({ ok: false, datos: { codigo: 'TOOL_NO_DISPONIBLE' } });
    expect(r.intentos).toBe(1);
    expect(c.llamadas).toHaveLength(1);
    expect(esperas).toEqual([]);
  });
});

describe('confirmar_*', () => {
  it('nunca se reintenta solo: la excepción sale y se llama una sola vez', async () => {
    const c = new ClienteInestable();
    c.fallas.set('confirmar_algo', 1);
    const { h, esperas } = await armar(c);
    await expect(h.confirmar('confirmar_algo', CONFIRMACION, CTX)).rejects.toThrow('ECONNRESET');
    expect(c.llamadas).toHaveLength(1);
    expect(esperas).toEqual([]);
  });
});

describe('timeout por llamada', () => {
  it('invocar: al vencer se trata como excepción del transporte (TOOL_NO_DISPONIBLE) y dice que fue por tiempo', async () => {
    vi.useFakeTimers();
    const c = new ClienteInestable();
    c.colgar = true;
    const { h } = await armar(c, { timeoutToolMs: 1000, intentosLectura: 1 });
    const p = h.invocar('leer_algo', {}, CTX, REF);
    await vi.advanceTimersByTimeAsync(1000);
    const r = await p;
    expect(r.resultado).toMatchObject({ ok: false, datos: { codigo: 'TOOL_NO_DISPONIBLE' } });
    expect(r.excepcion).toMatch(/Tiempo agotado \(1000 ms\) llamando a leer_algo/);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('invocar: un vencimiento también se reintenta en una lectura', async () => {
    vi.useFakeTimers();
    const c = new ClienteInestable();
    c.colgarPrimeras = 1;
    const { h } = await armar(c, { timeoutToolMs: 1000 });
    const p = h.invocar('leer_algo', {}, CTX, REF);
    await vi.advanceTimersByTimeAsync(1000); // el primer intento vence, el segundo responde
    const r = await p;
    expect(r.intentos).toBe(2);
    expect(r.resultado.ok).toBe(true);
  });

  it('confirmar: al vencer lanza (el Confirmador lo traduce a CONFIRMACION_SIN_RESPUESTA) y no reintenta', async () => {
    vi.useFakeTimers();
    const c = new ClienteInestable();
    c.colgar = true;
    const { h } = await armar(c, { timeoutToolMs: 500 });
    const p = h.confirmar('confirmar_algo', CONFIRMACION, CTX).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(500);
    expect(await p).toMatchObject({ name: 'TiempoAgotadoTool', message: expect.stringContaining('Tiempo agotado') });
    expect(c.llamadas).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('limpia el timer cuando la llamada responde a tiempo, y 0 o Infinity lo desactivan', async () => {
    vi.useFakeTimers();
    const c = new ClienteInestable();
    const { h } = await armar(c, { timeoutToolMs: 1000 });
    await h.invocar('leer_algo', {}, CTX, REF);
    expect(vi.getTimerCount()).toBe(0);
    for (const ms of [0, Infinity]) {
      const { h: sinTope } = await armar(c, { timeoutToolMs: ms });
      await sinTope.invocar('leer_algo', {}, CTX, REF);
      expect(vi.getTimerCount()).toBe(0);
    }
  });
});

describe('AgentRunner: traza de reintentos y aborto', () => {
  const montar = async (llm: LlmProvider, cliente: ClienteInestable) => {
    const { h } = await armar(cliente);
    const trace = nuevoTrace();
    const store = new ProposalStore(() => AHORA.getTime());
    const compositor = new Compositor('ses', new ContractValidator(), store, () => AHORA);
    const runner = new AgentRunner({ llm, herramientas: h, trace });
    const intencion = nuevaIntencion();
    const agente = agenteDePrueba({ tools: ['leer_algo'] });
    return { trace, intencion, correr: () => runner.ejecutar(agente, intencion, CTX, store, compositor, 'hacé algo') };
  };

  it('deja tool_reintento en la traza cuando hubo más de un intento', async () => {
    const c = new ClienteInestable();
    c.fallas.set('leer_algo', 1);
    const llm = new ScriptedProvider([llamada('leer_algo', {}), llamada('report_error', { codigo: 'AGENTE_SIN_RESOLUCION', mensaje: 'x' })]);
    const { trace, correr } = await montar(llm, c);
    await correr();
    expect(trace.eventos.find((e) => e.evento === 'tool_reintento')).toMatchObject({ tool: 'leer_algo', intentos: 2 });
  });

  it('pasa la señal de la intención al proveedor y una señal abortada corta la llamada (sin llm_error)', async () => {
    const control = new AbortController();
    let recibida: AbortSignal | undefined;
    const llm: LlmProvider = {
      nombre: 'que-respeta-la-senal',
      generate(req: LlmRequest): Promise<LlmResponse> {
        recibida = req.senal;
        return new Promise((_res, rej) => req.senal?.addEventListener('abort', () => rej(new LlmError('cancelada', undefined, 'LLM_CANCELADO'))));
      },
    };
    const { trace, intencion, correr } = await montar(llm, new ClienteInestable());
    intencion.senal = control.signal;
    const pendiente = correr();
    control.abort();
    const s = await pendiente;
    expect(recibida).toBe(control.signal);
    expect(s).toMatchObject({ cancelado: true, esError: false });
    expect(trace.eventos.some((e) => e.evento === 'llm_error')).toBe(false);
  });

  it('un proveedor que lanza al abortarse no se informa como LLM_NO_DISPONIBLE', async () => {
    const control = new AbortController();
    control.abort();
    const llm = new ScriptedProvider([]);
    const { intencion, correr } = await montar(llm, new ClienteInestable());
    intencion.senal = control.signal;
    expect(await correr()).toMatchObject({ cancelado: true });
    expect(llm.llamadas).toHaveLength(0);
  });
});
