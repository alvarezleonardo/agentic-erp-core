import type { MensajeCliente } from '@/generado/tipos';
import { COMPONENTES_SOPORTADOS, validarMensajeCliente } from './validar';

/** Version del protocolo de cliente con la que habla esta pantalla (1.1: motivo en step_up y modo directo). */
const V = '1.1' as const;

function aleatorio(bytes: number): string {
  const b = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

export const nuevoMessageId = (): string => `m_${aleatorio(8)}`;

/** Clave de idempotencia de una confirmacion: se genera UNA vez por propuesta y se reutiliza en los reintentos. */
export const nuevaClaveIdempotencia = (): string => `idk_${aleatorio(16)}`;

export interface Confirmacion {
  confirmation_token: string;
  idempotency_key: string;
  step_up?: { usuario?: string; pin?: string; motivo?: string };
}

export function mensajeAccion(p: { intentId: string; accionId: string; proposalId?: string; recomendacionId?: string; optionId?: string; confirmation?: Confirmacion }): MensajeCliente {
  return {
    v: V,
    type: 'ui.action',
    message_id: nuevoMessageId(),
    intent_id: p.intentId,
    action_id: p.accionId,
    ...(p.proposalId ? { proposal_id: p.proposalId } : {}),
    ...(p.recomendacionId ? { recomendacion_id: p.recomendacionId } : {}),
    ...(p.optionId ? { option_id: p.optionId } : {}),
    ...(p.confirmation ? { confirmation: p.confirmation } : {}),
  } as MensajeCliente;
}

export function mensajeDescartado(intentId: string, reason: 'user' | 'timeout' | 'superseded' = 'user'): MensajeCliente {
  return { v: V, type: 'ui.dismissed', message_id: nuevoMessageId(), intent_id: intentId, reason } as MensajeCliente;
}

/** Lo que declara la pantalla al conectarse: los componentes y versiones que sabe dibujar. */
export function mensajeHello(): MensajeCliente {
  return { v: V, type: 'client.hello', message_id: nuevoMessageId(), supported_components: COMPONENTES_SOPORTADOS } as MensajeCliente;
}

/**
 * Respuesta de un FormCard. El contrato no tiene un mensaje propio para formularios (`ui.action` no lleva valores):
 * la respuesta viaja como un `user.input` con la descripcion legible y los valores en `context`.
 */
export function mensajeFormulario(p: { intentId: string; resumen: string; valores: Record<string, string | number | boolean | null> }): MensajeCliente {
  return {
    v: V,
    type: 'user.input',
    message_id: nuevoMessageId(),
    text: p.resumen.slice(0, 2000) || 'Completé el formulario.',
    context: { respuesta_formulario: { intent_id: p.intentId, valores: p.valores } },
  } as MensajeCliente;
}

/** Valida contra client-message.schema.json antes de que el mensaje salga de la pantalla. */
export function validarSalida(m: MensajeCliente): void {
  const r = validarMensajeCliente(m);
  if (!r.ok) throw new ErrorDeContrato('La pantalla armo un mensaje que no cumple el contrato.', r.errores);
}

export class ErrorDeContrato extends Error {
  constructor(
    mensaje: string,
    readonly detalle: string[],
  ) {
    super(mensaje);
    this.name = 'ErrorDeContrato';
  }
}
