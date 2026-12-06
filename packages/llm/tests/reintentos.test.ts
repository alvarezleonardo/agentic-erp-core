import { describe, expect, it } from 'vitest';
import {
  LlmError,
  OpenAiCompatibleProvider,
  ProveedorConPresupuesto,
  ProveedorConReintentos,
  ScriptedProvider,
  UsoLlm,
  calcularEsperaMs,
  llamada,
  type InfoReintento,
  type LlmProvider,
  type LlmRequest,
  type LlmResponse,
} from '../src/index.js';

const req = (extra: Partial<LlmRequest> = {}): LlmRequest => ({ system: 'sys', messages: [{ role: 'user', text: 'hola' }], tools: [], toolMode: 'any', etiqueta: 'prueba', ...extra });
const ok: LlmResponse = { toolCalls: [], text: 'listo' };
const pasajero = (): LlmError => new LlmError('cayó', undefined, 'LLM_NO_DISPONIBLE', { reintentable: true });

/** Proveedor que falla con los errores dados y después responde ok. */
function conFallas(errores: Error[]): LlmProvider & { llamadas: number } {
  const p = {
    nombre: 'falso',
    llamadas: 0,
    async generate(): Promise<LlmResponse> {
      const e = errores[p.llamadas++];
      if (e) throw e;
      return ok;
    },
  };
  return p;
}

describe('ProveedorConReintentos', () => {
  it('reintenta lo reintentable con backoff exponencial y avisa en cada reintento', async () => {
    const interno = conFallas([pasajero(), pasajero()]);
    const esperas: number[] = [];
    const avisos: InfoReintento[] = [];
    const p = new ProveedorConReintentos(interno, { jitter: false, esperar: async (ms) => void esperas.push(ms), alReintentar: (i) => avisos.push(i) });
    await expect(p.generate(req({ etiqueta: 'router' }))).resolves.toEqual(ok);
    expect(interno.llamadas).toBe(3);
    expect(esperas).toEqual([500, 1000]);
    expect(avisos.map((a) => [a.intento, a.esperaMs, a.etiqueta])).toEqual([[1, 500, 'router'], [2, 1000, 'router']]);
    expect(avisos[0]?.error).toBeInstanceOf(LlmError);
  });

  it('el jitter es determinista con `azar` y queda entre la mitad y el total', async () => {
    expect(calcularEsperaMs(1, { intervaloInicialMs: 500, factor: 2, intervaloMaximoMs: 8000, jitter: true }, () => 0)).toBe(250);
    expect(calcularEsperaMs(1, { intervaloInicialMs: 500, factor: 2, intervaloMaximoMs: 8000, jitter: true }, () => 0.5)).toBe(375);
    const esperas: number[] = [];
    const p = new ProveedorConReintentos(conFallas([pasajero(), pasajero()]), { azar: () => 0, esperar: async (ms) => void esperas.push(ms) });
    await p.generate(req());
    expect(esperas).toEqual([250, 500]);
  });

  it('respeta el tope del intervalo', () => {
    const pol = { intervaloInicialMs: 500, factor: 2, intervaloMaximoMs: 1500, jitter: false };
    expect([1, 2, 3, 4].map((n) => calcularEsperaMs(n, pol))).toEqual([500, 1000, 1500, 1500]);
  });

  it('al agotar maxIntentos relanza el último error', async () => {
    const ultimo = new LlmError('último', undefined, 'LLM_NO_DISPONIBLE', { reintentable: true, status: 503 });
    const interno = conFallas([pasajero(), pasajero(), ultimo, pasajero()]);
    const p = new ProveedorConReintentos(interno, { esperar: async () => {} });
    await expect(p.generate(req())).rejects.toBe(ultimo);
    expect(interno.llamadas).toBe(3);
    const uno = conFallas([pasajero(), pasajero()]);
    await expect(new ProveedorConReintentos(uno, { maxIntentos: 1, esperar: async () => {} }).generate(req())).rejects.toBeInstanceOf(LlmError);
    expect(uno.llamadas).toBe(1);
  });

  it('no reintenta lo que no es reintentable ni los errores ajenos a LlmError', async () => {
    const noReintentable = new LlmError('400', undefined, 'LLM_NO_DISPONIBLE', { status: 400 });
    const a = conFallas([noReintentable]);
    await expect(new ProveedorConReintentos(a, { esperar: async () => {} }).generate(req())).rejects.toBe(noReintentable);
    expect(a.llamadas).toBe(1);
    const otro = new TypeError('bug');
    const b = conFallas([otro]);
    await expect(new ProveedorConReintentos(b, { esperar: async () => {} }).generate(req())).rejects.toBe(otro);
    expect(b.llamadas).toBe(1);
  });

  it('PRESUPUESTO_AGOTADO y LLM_CANCELADO no son reintentables ni forzándolo', async () => {
    expect(new LlmError('x', undefined, 'PRESUPUESTO_AGOTADO', { reintentable: true }).reintentable).toBe(false);
    expect(new LlmError('x', undefined, 'LLM_CANCELADO', { reintentable: true }).reintentable).toBe(false);
    const sinTope = new UsoLlm({ limiteUsd: 1, precios: {} });
    sinTope.registrar('m', 1_000_000, 1_000_000);
    const interno = conFallas([]);
    const p = new ProveedorConReintentos(new ProveedorConPresupuesto(interno, sinTope), { esperar: async () => {} });
    await expect(p.generate(req())).rejects.toMatchObject({ codigo: 'PRESUPUESTO_AGOTADO' });
    expect(interno.llamadas).toBe(0);
  });

  it('con la señal ya abortada no reintenta, y si se aborta durante la espera tampoco vuelve a llamar', async () => {
    const control = new AbortController();
    control.abort();
    const a = conFallas([pasajero(), pasajero()]);
    await expect(new ProveedorConReintentos(a, { esperar: async () => {} }).generate(req({ senal: control.signal }))).rejects.toBeInstanceOf(LlmError);
    expect(a.llamadas).toBe(1);

    const durante = new AbortController();
    const b = conFallas([pasajero(), pasajero()]);
    const p = new ProveedorConReintentos(b, { esperar: async () => durante.abort() });
    await expect(p.generate(req({ senal: durante.signal }))).rejects.toBeInstanceOf(LlmError);
    expect(b.llamadas).toBe(1);
  });

  it('compuesto bajo el presupuesto: se verifica y se registra una sola vez por llamada lógica', async () => {
    const uso = new UsoLlm({ limiteUsd: 10, precios: { m: { entrada: 1, salida: 1 } } });
    let verificaciones = 0;
    const verificar = uso.verificar.bind(uso);
    uso.verificar = () => {
      verificaciones++;
      verificar();
    };
    let n = 0;
    const interno: LlmProvider = {
      nombre: 'i',
      async generate() {
        if (n++ < 2) throw pasajero();
        return { toolCalls: [], uso: { modelo: 'm', tokensEntrada: 1_000_000, tokensSalida: 0, costoUsd: 1 } };
      },
    };
    const p = new ProveedorConPresupuesto(new ProveedorConReintentos(interno, { esperar: async () => {} }), uso);
    await p.generate(req());
    expect(n).toBe(3);
    expect(verificaciones).toBe(1);
    expect(uso.estado().total_usd).toBe(1);
    expect(p.nombre).toBe('i+reintentos+presupuesto');
  });
});

describe('ScriptedProvider y la señal de aborto', () => {
  it('ignora la señal y no la deja en el registro de peticiones', async () => {
    const p = new ScriptedProvider([llamada('a', {}), (r) => llamada('b', { tieneSenal: 'senal' in r })]);
    const control = new AbortController();
    await p.generate(req({ senal: control.signal }));
    const r2 = await p.generate(req({ senal: control.signal }));
    expect(r2.toolCalls[0]?.args).toEqual({ tieneSenal: false });
    expect(p.llamadas.every((l) => !('senal' in l))).toBe(true);
    expect(p.entradasSerializadas()).not.toContain('senal');
  });
});

describe('OpenAiCompatibleProvider: clasificación de fallas', () => {
  const cuerpoOk = { choices: [{ message: { content: 'hola' } }] };
  const respuesta = (cuerpo: unknown, status = 200): Response => new Response(typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo), { status });
  const con = (f: (url: string, init: RequestInit) => Promise<Response>, extra = {}): OpenAiCompatibleProvider =>
    new OpenAiCompatibleProvider({ baseUrl: 'https://llm.invalid', apiKey: 'k', modelo: 'm', fetchImpl: f as unknown as typeof fetch, ...extra });

  it.each([
    [408, true],
    [429, true],
    [500, true],
    [503, true],
    [400, false],
    [401, false],
    [403, false],
    [404, false],
    [409, false],
  ])('status %i: reintentable=%s', async (status, reintentable) => {
    const e = await con(async () => respuesta({ error: 'x' }, status)).generate(req()).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(LlmError);
    expect(e).toMatchObject({ codigo: 'LLM_NO_DISPONIBLE', status, reintentable });
  });

  it('error de red y timeout propio son reintentables', async () => {
    const red = await con(async () => { throw new Error('ECONNRESET'); }).generate(req()).catch((x: unknown) => x);
    expect(red).toMatchObject({ codigo: 'LLM_NO_DISPONIBLE', reintentable: true });
    const colgado = con((_u, init) => new Promise<Response>((_res, rej) => init.signal?.addEventListener('abort', () => rej(init.signal?.reason))), { timeoutMs: 5 });
    await expect(colgado.generate(req())).rejects.toMatchObject({ codigo: 'LLM_NO_DISPONIBLE', reintentable: true });
  });

  it('cuerpo ok ilegible: reintentable; JSON válido sin mensaje: no reintentable', async () => {
    const ilegible = await con(async () => respuesta('{"choices": [')).generate(req()).catch((x: unknown) => x);
    expect(ilegible).toMatchObject({ codigo: 'LLM_NO_DISPONIBLE', reintentable: true });
    const vacio = await con(async () => respuesta({ choices: [] })).generate(req()).catch((x: unknown) => x);
    expect(vacio).toMatchObject({ codigo: 'LLM_NO_DISPONIBLE', reintentable: false });
  });

  it('una señal abortada por la persona es LLM_CANCELADO, no reintentable, y llega al fetch combinada con el timeout', async () => {
    const control = new AbortController();
    let senalDelFetch: AbortSignal | undefined;
    const p = con((_u, init) => {
      senalDelFetch = init.signal as AbortSignal;
      return new Promise<Response>((_res, rej) => init.signal?.addEventListener('abort', () => rej(init.signal?.reason)));
    });
    const pendiente = p.generate(req({ senal: control.signal })).catch((x: unknown) => x);
    control.abort();
    const e = await pendiente;
    expect(e).toMatchObject({ codigo: 'LLM_CANCELADO', reintentable: false });
    expect(senalDelFetch).not.toBe(control.signal);
    expect(senalDelFetch?.aborted).toBe(true);
  });

  it('con reintentos por encima, un 503 pasajero se recupera y un 401 sale sin reintentar', async () => {
    let n = 0;
    const p = new ProveedorConReintentos(con(async () => (n++ === 0 ? respuesta({}, 503) : respuesta(cuerpoOk))), { esperar: async () => {} });
    expect((await p.generate(req())).text).toBe('hola');
    expect(n).toBe(2);
    n = 0;
    const q = new ProveedorConReintentos(con(async () => (n++, respuesta({}, 401))), { esperar: async () => {} });
    await expect(q.generate(req())).rejects.toMatchObject({ status: 401 });
    expect(n).toBe(1);
  });
});
