import { MemorySaver, isInterrupted } from '@langchain/langgraph';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Command } from '@langchain/langgraph';
import { crearGrafo, reanudar, type NodoGrafo } from '../src/grafo.js';
import { CREDENCIAL_SUPERVISOR, PEDIDO_EJEMPLO, armarEscenario, type Escenario } from '../src/escenario.js';

type Obj = Record<string, unknown>;

const config = { configurable: { thread_id: 'caja-1' } };
const textoDe = (sobres: Obj[]): string => JSON.stringify(sobres);
const tokenDe = (e: Escenario): string => String((e.tarjetas[0]!['data'] as Obj)['confirmation_token']);

/** Serializa todo lo que el checkpointer guardó (bytes incluidos) para buscar secretos en el texto. */
function todoLoGuardado(saver: MemorySaver): string {
  const aTexto = (_k: string, v: unknown): unknown => (v instanceof Uint8Array ? new TextDecoder().decode(v) : v);
  return JSON.stringify({ storage: saver.storage, writes: saver.writes }, aTexto);
}

async function historial(e: Escenario): Promise<string> {
  const fotos: unknown[] = [];
  for await (const s of e.grafo.getStateHistory(config)) fotos.push(s);
  return JSON.stringify([await e.grafo.getState(config), fotos]);
}

let escenario: Escenario;
let fetchEspia: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  // Sin variables de tracing y con `fetch` que falla si alguien lo llama: el ejemplo no sale a la red.
  for (const v of ['LANGSMITH_TRACING', 'LANGSMITH_TRACING_V2', 'LANGCHAIN_TRACING', 'LANGCHAIN_TRACING_V2', 'LANGSMITH_API_KEY', 'LANGCHAIN_API_KEY']) vi.stubEnv(v, undefined);
  fetchEspia = vi.fn(() => Promise.reject(new Error('el ejemplo no debe usar la red')));
  vi.stubGlobal('fetch', fetchEspia);
  escenario = await armarEscenario();
});

afterEach(async () => {
  await escenario.cerrar();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** Arranca el grafo hasta la pausa y devuelve lo que el interrupt le entrega al llamador. */
async function iniciar(e: Escenario): Promise<Obj> {
  const r = await e.grafo.invoke({ pedido: PEDIDO_EJEMPLO, proposal_id: null, titulo: null, total: null, step_up: null, respuesta: null, desenlace: null }, config);
  if (!isInterrupted(r)) throw new Error('el grafo debía pausarse');
  expect(r.__interrupt__).toHaveLength(1);
  return r.__interrupt__[0]!.value as Obj;
}

describe('grafo de LangGraph con la confirmación del Confirmador', () => {
  it('camino feliz: pausa, confirma el supervisor por la sesión, reanuda y el ERP queda escrito con el monto del servidor', async () => {
    const e = escenario;
    const inicio = e.despliegue.erp.datos.movimientos.length;
    const pausa = await iniciar(e);
    expect(pausa).toMatchObject({ tipo: 'confirmacion_pendiente', titulo: expect.any(String), total: { monto: '85.00', moneda: 'USD' }, step_up: 'supervisor' });
    expect(e.despliegue.erp.datos.movimientos.length).toBe(inicio);

    const tarjeta = e.tarjetas[0]!;
    const proposalId = String((tarjeta['data'] as Obj)['proposal_id']);
    expect(pausa['proposal_id']).toBe(proposalId);

    const sobres = await e.confirmar(tarjeta);
    expect(sobres.find((s) => s['component'] === 'StatusToast')).toBeDefined();
    expect(e.movimientos('Limpieza')).toBe(1);

    const r = await e.grafo.invoke(reanudar({ desenlace: 'confirmada', proposal_id: proposalId }), config);
    expect(isInterrupted(r)).toBe(false);
    expect(r.desenlace).toBe('confirmada');
    expect(e.despliegue.erp.datos.movimientos.length).toBe(inicio + 1);
    const mov = e.despliegue.erp.datos.movimientos.at(-1)!;
    expect(mov).toMatchObject({ concepto: 'Limpieza', tipo: 'egreso', importe: 8_500 });
    expect(r.total).toEqual({ monto: '85.00', moneda: 'USD' });
  });

  it('el checkpoint, el interrupt y el valor de resume no contienen el token ni la credencial', async () => {
    const e = escenario;
    const pausa = await iniciar(e);
    const token = tokenDe(e);
    const tarjeta = e.tarjetas[0]!;
    const proposalId = String((tarjeta['data'] as Obj)['proposal_id']);
    // El token sí está donde tiene que estar: en el sobre que se le dio a la pantalla.
    expect(token.length).toBeGreaterThan(16);
    expect(JSON.stringify(tarjeta)).toContain(token);

    await e.confirmar(tarjeta);
    const resume = { desenlace: 'confirmada' as const, proposal_id: proposalId };
    const r = await e.grafo.invoke(reanudar(resume), config);
    expect(r.desenlace).toBe('confirmada');

    const saver = e.grafo.checkpointer as MemorySaver;
    const guardado = todoLoGuardado(saver);
    const vistos = [guardado, await historial(e), JSON.stringify(pausa), JSON.stringify(resume), JSON.stringify(r)];
    // Que el volcado no esté vacío: si no, "no aparece" no probaría nada.
    expect(guardado).toContain(proposalId);
    expect(guardado).toContain('Limpieza');
    for (const texto of vistos) {
      expect(texto).not.toContain(token);
      // La credencial se busca como valor JSON (entre comillas): los ids aleatorios podrían contener esos dígitos.
      expect(texto).not.toContain(JSON.stringify(CREDENCIAL_SUPERVISOR));
      expect(texto).not.toContain('confirmation_token');
    }
  });

  it('con una credencial incorrecta la sesión avisa, la propuesta sigue abierta y el grafo sigue pausado; con la correcta funciona', async () => {
    const e = escenario;
    await iniciar(e);
    const tarjeta = e.tarjetas[0]!;
    const proposalId = String((tarjeta['data'] as Obj)['proposal_id']);

    const malo = await e.confirmar(tarjeta, { credencial: '0000', claveIdempotencia: 'lg_idk_0002' });
    const aviso = malo.find((s) => s['component'] === 'StatusToast');
    expect((aviso?.['data'] as Obj | undefined)?.['nivel']).toBe('aviso');
    expect(textoDe(malo)).not.toContain('0000');
    expect(e.movimientos('Limpieza')).toBe(0);
    expect(e.sesion.store.get(proposalId)?.estado).toBe('abierta');

    // El grafo no se tocó: sigue en la pausa.
    const estado = await e.grafo.getState(config);
    expect(estado.next).toEqual(['esperar_persona']);

    const bueno = await e.confirmar(tarjeta, { claveIdempotencia: 'lg_idk_0003' });
    expect(bueno.find((s) => s['component'] === 'StatusToast')).toBeDefined();
    expect(e.movimientos('Limpieza')).toBe(1);
    const r = await e.grafo.invoke(reanudar({ desenlace: 'confirmada', proposal_id: proposalId }), config);
    expect(r.desenlace).toBe('confirmada');
  });

  it('cancelación: desenlace cancelada y nada escrito en el ERP', async () => {
    const e = escenario;
    const inicio = e.despliegue.erp.datos.movimientos.length;
    await iniciar(e);
    const tarjeta = e.tarjetas[0]!;
    const proposalId = String((tarjeta['data'] as Obj)['proposal_id']);
    await e.cancelar(tarjeta);
    const r = await e.grafo.invoke(reanudar({ desenlace: 'cancelada', proposal_id: proposalId }), config);
    expect(r.desenlace).toBe('cancelada');
    expect(e.despliegue.erp.datos.movimientos.length).toBe(inicio);
  });

  it('si la pantalla dice "confirmada" pero la sesión no confirmó nada, el cierre queda inconsistente', async () => {
    const e = escenario;
    await iniciar(e);
    const proposalId = String((e.tarjetas[0]!['data'] as Obj)['proposal_id']);
    const r = await e.grafo.invoke(reanudar({ desenlace: 'confirmada', proposal_id: proposalId }), config);
    expect(r.desenlace).toBe('inconsistente');
    expect(e.movimientos('Limpieza')).toBe(0);
  });

  it('doble toque: la segunda confirmación con la misma clave es idempotente y no duplica el movimiento', async () => {
    const e = escenario;
    await iniciar(e);
    const tarjeta = e.tarjetas[0]!;
    const proposalId = String((tarjeta['data'] as Obj)['proposal_id']);
    await e.confirmar(tarjeta);
    await e.confirmar(tarjeta);
    expect(e.movimientos('Limpieza')).toBe(1);
    const r = await e.grafo.invoke(reanudar({ desenlace: 'confirmada', proposal_id: proposalId }), config);
    expect(r.desenlace).toBe('confirmada');
    expect(e.movimientos('Limpieza')).toBe(1);
  });

  it('preparar se ejecuta una sola vez aunque el grafo se pause y se reanude', async () => {
    const e = escenario;
    await iniciar(e);
    expect(e.llamadasAPreparar()).toBe(1);
    // Releer el estado pausado no ejecuta nada.
    await e.grafo.getState(config);
    expect(e.llamadasAPreparar()).toBe(1);
    const tarjeta = e.tarjetas[0]!;
    await e.confirmar(tarjeta);
    await e.grafo.invoke(reanudar({ desenlace: 'confirmada', proposal_id: String((tarjeta['data'] as Obj)['proposal_id']) }), config);
    expect(e.llamadasAPreparar()).toBe(1);
    expect(e.tarjetas).toHaveLength(1);
  });

  it('un valor de resume con la forma equivocada se rechaza y no cierra el grafo', async () => {
    const e = escenario;
    await iniciar(e);
    await expect(e.grafo.invoke(new Command<unknown, Record<string, unknown>, NodoGrafo>({ resume: { desenlace: 'aprobada' } }), config)).rejects.toThrow();
    expect((await e.grafo.getState(config)).next).toEqual(['esperar_persona']);
  });

  it('no usa la red: sin variables de tracing, `fetch` nunca se llama', async () => {
    const e = escenario;
    await iniciar(e);
    const tarjeta = e.tarjetas[0]!;
    await e.confirmar(tarjeta);
    await e.grafo.invoke(reanudar({ desenlace: 'confirmada', proposal_id: String((tarjeta['data'] as Obj)['proposal_id']) }), config);
    expect(fetchEspia).not.toHaveBeenCalled();
    // Un grafo aparte, con su propio checkpointer, tampoco.
    const otro = crearGrafo({ sesion: e.sesion, alMostrar: () => undefined, checkpointer: new MemorySaver() });
    expect(otro).toBeDefined();
    expect(fetchEspia).not.toHaveBeenCalled();
  });
});
