import type { MensajeCliente, SobreGenUi } from '@/lib/genui/validar';

/** Una accion del sobre, tal como la manda el servidor (id, label y kind son suyos). */
export type Accion = NonNullable<SobreGenUi['actions']>[number];

/** Emite un mensaje de la pantalla. Ya viene validado contra client-message.schema.json. */
export type Emitir = (mensaje: MensajeCliente) => Promise<void>;

/** Lo que reciben todos los componentes ademas de su `data`. */
export interface PropsBase<D> {
  data: D;
  acciones: Accion[];
  intentId: string;
  emitir: Emitir;
}

/**
 * Resultado que el padre le comunica a una ConfirmationCard cuando el servidor respondio a su confirmacion
 * (la pantalla lo deduce de los sobres que recibe: toast de aviso, dismiss de la tarjeta, etc.).
 */
export type ResultadoConfirmacion =
  | { tipo: 'rechazada'; mensaje: string }
  | { tipo: 'confirmada'; mensaje?: string }
  | { tipo: 'cancelada' };
