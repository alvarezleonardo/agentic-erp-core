import { llamada, ScriptedProvider, ultimoResultadoDeLectura, type PasoGuion } from '@agentic-erp/llm';
import { fileURLToPath } from 'node:url';
import { crearDespliegue, contextoDe } from './index.js';

type Obj = Record<string, unknown>;

export type CasoIdempotencia = 'doble_clic' | 'respuesta_perdida' | 'concurrente';

export interface ResultadoConfirmacionVisto {
  /** Nivel del aviso que ve la persona (`exito`, `aviso`, `error`). */
  nivel: string;
  mensaje: string;
  /** Qué decidió el Confirmador según su traza: `aplicada`, `idempotente`, `sin_respuesta` o `rechazada`. */
  evento: string;
  /** Solo en `aplicada`: si el servidor del ERP contestó repitiendo lo que ya había hecho, sin repetir el efecto. */
  servidorRepitio?: boolean;
}

export interface SalidaIdempotencia {
  caso: CasoIdempotencia;
  /** Qué vio la persona en cada confirmación, en el orden en que se enviaron. */
  resultados: ResultadoConfirmacionVisto[];
  /** Veces que se llamó de verdad a `confirmar_movimiento_caja` en el servidor del ERP (contadas en el límite cliente-servidor). */
  llamadasAlServidor: number;
  /** Movimientos de caja nuevos, contados del estado real del ERP sintético (no de un contador del script). */
  movimientosNuevos: number;
}

const FRASE = 'registrá un egreso de caja de 30 por limpieza';

/**
 * Prepara una propuesta de egreso de caja (el modelo guionado propone; el monto lo calcula el servidor) y devuelve lo necesario para
 * confirmarla. La pantalla manda solo el token de la propuesta: la clave de idempotencia la deriva el Confirmador del tenant, el
 * usuario y el `proposal_id`. Los importes bajos no piden credencial de supervisor, que acá no es el tema.
 */
async function prepararPropuesta() {
  const final: PasoGuion = (req) => {
    const r = ultimoResultadoDeLectura(req);
    return llamada('render_ui', { component: 'ConfirmationCard', proposal_id: r?.['proposal_id'] });
  };
  const llm = new ScriptedProvider([llamada('preparar_movimiento_caja', { tipo: 'egreso', concepto: 'Limpieza', importe: '30' }), final]);
  const d = await crearDespliegue({ llm });
  const sesion = d.orquestador.crearSesion(contextoDe('operador'));
  const inicio = d.erp.datos.movimientos.length;
  const sobres = await sesion.texto(FRASE);
  const tarjeta = sobres.find((s) => s['component'] === 'ConfirmationCard');
  if (!tarjeta) throw new Error('No se devolvió una ConfirmationCard');
  const data = tarjeta['data'] as Obj;
  let n = 0;
  /** Un toque en «Confirmar»: cada envío es un mensaje distinto de la pantalla con el mismo token. */
  const tocarConfirmar = (): Promise<Obj[]> =>
    sesion.manejar({
      v: '1.1',
      type: 'ui.action',
      message_id: `idem_m${++n}`,
      intent_id: tarjeta['intent_id'],
      action_id: 'confirmar',
      proposal_id: data['proposal_id'],
      confirmation: { confirmation_token: data['confirmation_token'] },
    }) as Promise<Obj[]>;
  return { d, tocarConfirmar, movimientosNuevos: () => d.erp.datos.movimientos.length - inicio };
}

/**
 * Cuenta las llamadas reales a `confirmar_*` y, si se pide, hace que la respuesta de la primera se pierda: el servidor ya aplicó el
 * cambio y la excepción simula el corte de red antes de que la respuesta llegue al Confirmador.
 */
function vigilarServidor(d: Awaited<ReturnType<typeof prepararPropuesta>>['d'], perderPrimeraRespuesta: boolean): () => number {
  const original = d.herramientas.confirmar.bind(d.herramientas);
  let llamadas = 0;
  d.herramientas.confirmar = async (...args: Parameters<typeof original>) => {
    llamadas += 1;
    const r = await original(...args);
    if (perderPrimeraRespuesta && llamadas === 1) throw new Error('conexión cortada antes de recibir la respuesta');
    return r;
  };
  return () => llamadas;
}

/** Lo que decidió el Confirmador en cada confirmación, en orden, leído de su traza (sin el evento `confirmacion_enviada`). */
function decisionesDelConfirmador(eventos: readonly object[]): Obj[] {
  return (eventos as Obj[]).filter((e) => String(e['evento']).startsWith('confirmacion_') && e['evento'] !== 'confirmacion_enviada');
}

function resumir(sobres: Obj[], decision: Obj | undefined): ResultadoConfirmacionVisto {
  const toast = sobres.find((s) => s['component'] === 'StatusToast');
  const data = (toast?.['data'] ?? {}) as Obj;
  const evento = String(decision?.['evento'] ?? 'sin_evento').replace('confirmacion_', '');
  return { nivel: String(data['nivel']), mensaje: String(data['mensaje']), evento, ...(evento === 'aplicada' ? { servidorRepitio: decision?.['idempotente'] === true } : {}) };
}

export async function correrCaso(caso: CasoIdempotencia): Promise<SalidaIdempotencia> {
  const p = await prepararPropuesta();
  try {
    const llamadas = vigilarServidor(p.d, caso === 'respuesta_perdida');
    // Doble clic y respuesta perdida: dos confirmaciones una tras otra. Concurrente: las dos en el mismo instante.
    const respuestas = caso === 'concurrente' ? await Promise.all([p.tocarConfirmar(), p.tocarConfirmar()]) : [await p.tocarConfirmar(), await p.tocarConfirmar()];
    const decisiones = decisionesDelConfirmador(p.d.trace.eventos);
    const resultados = respuestas.map((r, i) => resumir(r, decisiones[i]));
    return { caso, resultados, llamadasAlServidor: llamadas(), movimientosNuevos: p.movimientosNuevos() };
  } finally {
    await p.d.cerrar();
  }
}

export const TITULOS: Record<CasoIdempotencia, string> = {
  doble_clic: 'Doble clic: la misma confirmación enviada dos veces seguidas',
  respuesta_perdida: 'Respuesta perdida: el servidor aplica, la respuesta no llega y la persona vuelve a confirmar',
  concurrente: 'Dos confirmaciones concurrentes de la misma propuesta (Promise.all)',
};

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  for (const caso of ['doble_clic', 'respuesta_perdida', 'concurrente'] as const) {
    const s = await correrCaso(caso);
    console.log(`# ${TITULOS[caso]}`);
    s.resultados.forEach((r, i) => console.log(`  confirmación ${i + 1}: ${JSON.stringify(r)}`));
    console.log(`  confirmaciones enviadas=${s.resultados.length}, llamadas a confirmar_* en el servidor=${s.llamadasAlServidor}, movimientos de caja nuevos en el ERP=${s.movimientosNuevos}`);
    console.log('');
  }
}
