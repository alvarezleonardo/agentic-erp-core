import { type Sesion, type Sobre } from '@agentic-erp/core';
import { PIN_SUPERVISOR_DE_PRUEBA, contextoDe, crearDespliegue, type Despliegue } from '@agentic-erp/example-erp-sintetico';
import { ScriptedProvider } from '@agentic-erp/llm';
import { crearGrafo, type PedidoMovimiento } from './grafo.js';

type Obj = Record<string, unknown>;

/** Credencial de prueba del supervisor del ERP sintético (la misma que usa la demo del ejemplo principal). */
export const CREDENCIAL_SUPERVISOR = PIN_SUPERVISOR_DE_PRUEBA;

/** Egreso de caja de ejemplo: con el umbral del escenario, exige la confirmación de un supervisor. */
export const PEDIDO_EJEMPLO: PedidoMovimiento = { tipo: 'egreso', concepto: 'Limpieza', importe: '85' };

export interface Escenario {
  despliegue: Despliegue;
  sesion: Sesion;
  /** Tarjetas que el grafo le entregó a la "pantalla" (con el token adentro, por fuera del estado del grafo). */
  tarjetas: Sobre[];
  grafo: ReturnType<typeof crearGrafo>;
  /** Cuántas veces se pidió una propuesta a la sesión (el nodo `preparar`). */
  llamadasAPreparar(): number;
  /** Movimientos del ERP con ese concepto. */
  movimientos(concepto: string): number;
  /** La "pantalla" confirma directo contra la sesión; esto es lo único que ve el token y la credencial. */
  confirmar(tarjeta: Sobre, opciones?: { credencial?: string; claveIdempotencia?: string }): Promise<Sobre[]>;
  cancelar(tarjeta: Sobre): Promise<Sobre[]>;
  cerrar(): Promise<void>;
}

/**
 * ERP sintético en memoria + sesión del orquestador + grafo de LangGraph. Sin modelo (el grafo no lo necesita: la propuesta
 * sale del modo directo de la sesión) y sin red ni claves.
 */
export async function armarEscenario(): Promise<Escenario> {
  // Política del ejemplo: los egresos desde 50.00 piden un supervisor (en el ERP sintético el umbral por defecto es 500.00).
  const despliegue = await crearDespliegue({ llm: new ScriptedProvider([]), erp: { umbralesCaja: { supervisor: 5_000 } } });
  const sesion = despliegue.orquestador.crearSesion(contextoDe('operador'));
  const tarjetas: Sobre[] = [];
  let preparaciones = 0;
  const comandoOriginal = sesion.comando.bind(sesion);
  sesion.comando = (cmd, descripcion) => {
    if (cmd.tool === 'preparar_movimiento_caja') preparaciones++;
    return comandoOriginal(cmd, descripcion);
  };
  const grafo = crearGrafo({ sesion, alMostrar: (s) => tarjetas.push(s) });
  let mensajes = 0;
  const idDe = (t: Sobre): { intent: unknown; propuesta: unknown; token: unknown } => {
    const data = t['data'] as Obj;
    return { intent: t['intent_id'], propuesta: data['proposal_id'], token: data['confirmation_token'] };
  };
  return {
    despliegue,
    sesion,
    tarjetas,
    grafo,
    llamadasAPreparar: () => preparaciones,
    movimientos: (concepto) => despliegue.erp.datos.movimientos.filter((m) => m.concepto === concepto).length,
    confirmar: (tarjeta, o = {}) => {
      const { intent, propuesta, token } = idDe(tarjeta);
      return sesion.manejar({
        v: '1.1',
        type: 'ui.action',
        message_id: `lg_m${++mensajes}`,
        intent_id: intent,
        action_id: 'confirmar',
        proposal_id: propuesta,
        confirmation: { confirmation_token: token, idempotency_key: o.claveIdempotencia ?? 'lg_idk_0001', step_up: { usuario: 'supervisor1', pin: o.credencial ?? CREDENCIAL_SUPERVISOR } },
      });
    },
    cancelar: (tarjeta) => sesion.manejar({ v: '1.1', type: 'ui.action', message_id: `lg_m${++mensajes}`, intent_id: idDe(tarjeta).intent, action_id: 'cancelar' }),
    cerrar: () => despliegue.cerrar(),
  };
}
