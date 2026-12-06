import type { Sesion, Sobre } from '@agentic-erp/core';
import { Command, END, MemorySaver, START, StateGraph, StateSchema, interrupt, type BaseCheckpointSaver } from '@langchain/langgraph';
import * as z from 'zod';

type Obj = Record<string, unknown>;

/** Lo que se pide proponer: argumentos de `preparar_movimiento_caja`. Nada secreto. */
const Pedido = z.object({ tipo: z.enum(['ingreso', 'egreso']), concepto: z.string(), importe: z.string() });
export type PedidoMovimiento = z.infer<typeof Pedido>;

/** Total de la propuesta, tal como lo calculó el servidor del ERP. */
const Total = z.object({ monto: z.string(), moneda: z.string() });

/**
 * Lo que la pantalla le devuelve al grafo para reanudarlo. Es SOLO un aviso de desenlace: la confirmación (token,
 * clave de idempotencia, credencial del supervisor) ya viajó de la pantalla a la sesión por `sesion.manejar`.
 * El valor de `resume` y el estado se guardan en el checkpointer; si llevaran un secreto, quedaría persistido ahí.
 */
export const Reanudacion = z.object({ desenlace: z.enum(['confirmada', 'cancelada']), proposal_id: z.string() });
export type ValorReanudacion = z.infer<typeof Reanudacion>;

/** Estado del grafo: todo lo que contiene lo persiste el checkpointer, así que no hay token ni credencial. */
const Estado = new StateSchema({
  pedido: Pedido,
  proposal_id: z.string().nullable(),
  titulo: z.string().nullable(),
  total: Total.nullable(),
  step_up: z.string().nullable(),
  respuesta: Reanudacion.nullable(),
  desenlace: z.enum(['confirmada', 'cancelada', 'inconsistente']).nullable(),
});

export interface OpcionesGrafo {
  /** Sesión del orquestador: de ahí sale la propuesta y es la que confirma. */
  sesion: Sesion;
  /**
   * Entrega a la superficie el sobre completo de la `ConfirmationCard` (en `data` trae el token de confirmación).
   * Va por fuera del estado del grafo a propósito: el estado se persiste y el token no debe llegar ahí.
   */
  alMostrar: (sobre: Sobre) => void;
  /** Checkpointer del grafo. Por defecto `MemorySaver` (solo para pruebas; en producción, uno persistente). */
  checkpointer?: BaseCheckpointSaver;
}

const esObjeto = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Grafo de tres nodos: preparar -> esperar_persona -> cerrar. El grafo es el "agente"; la escritura en el ERP
 * la sigue autorizando el Confirmador de la sesión, no el grafo.
 */
export function crearGrafo(o: OpcionesGrafo) {
  return new StateGraph(Estado)
    .addNode('preparar', async (estado) => {
      // Se ejecuta una sola vez: el interrupt está en otro nodo, porque al reanudar LangGraph repite el nodo que se pausó.
      const sobres = await o.sesion.comando({ tool: 'preparar_movimiento_caja', args: { ...estado.pedido } }, `[langgraph] ${estado.pedido.tipo} ${estado.pedido.concepto}`);
      const tarjeta = sobres.find((s) => s['component'] === 'ConfirmationCard');
      const data = tarjeta?.['data'];
      if (!tarjeta || !esObjeto(data)) throw new Error(`La sesión no devolvió una ConfirmationCard: ${JSON.stringify(sobres.map((s) => s['component']))}`);
      o.alMostrar(tarjeta);
      // Al estado va solo lo no secreto. El monto es el del servidor.
      return {
        proposal_id: String(data['proposal_id']),
        titulo: String(data['titulo']),
        total: Total.parse(data['total']),
        step_up: typeof data['step_up'] === 'string' ? data['step_up'] : 'none',
      };
    })
    .addNode('esperar_persona', (estado) => {
      const respuesta = interrupt(
        { tipo: 'confirmacion_pendiente', proposal_id: estado.proposal_id, titulo: estado.titulo, total: estado.total, step_up: estado.step_up },
        { responseSchema: Reanudacion },
      );
      return { respuesta };
    })
    .addNode('cerrar', (estado) => {
      const dicho = estado.respuesta;
      // La pantalla avisa; la sesión es la que sabe. Si no coinciden, no se da por buena la reanudación.
      const real = o.sesion.memoria.desenlaces.find((d) => d.proposalId === estado.proposal_id)?.desenlace;
      const coincide = dicho !== null && dicho.proposal_id === estado.proposal_id && real === dicho.desenlace;
      return { desenlace: coincide ? dicho.desenlace : ('inconsistente' as const) };
    })
    .addEdge(START, 'preparar')
    .addEdge('preparar', 'esperar_persona')
    .addEdge('esperar_persona', 'cerrar')
    .addEdge('cerrar', END)
    .compile({ checkpointer: o.checkpointer ?? new MemorySaver() });
}

/** Valor para `graph.invoke` al reanudar: un desenlace sin secretos. */
export const reanudar = (v: ValorReanudacion): Command<ValorReanudacion, Record<string, unknown>, NodoGrafo> => new Command({ resume: v });

/** Nombres de los nodos del grafo (los pide el tipo de `Command` para poder pasarlo a `invoke`). */
export type NodoGrafo = typeof START | 'preparar' | 'esperar_persona' | 'cerrar';
