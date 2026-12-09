import { Trace, type EventoTraza } from '@agentic-erp/core';

export type SuscriptorTraza = (evento: EventoTraza) => void;

/**
 * Trace en memoria que avisa a un suscriptor cada evento DESPUES de que `registrar` lo redacto: lo que sale hacia
 * la superficie es exactamente lo que quedo en `eventos`, nunca el dato crudo. La marca de origen (`iniciada_por`) ya no
 * es de esta clase: la pone el nucleo en cada corrida.
 */
export class TrazaEnVivo extends Trace {
  private suscriptor: SuscriptorTraza | undefined;

  /** Un solo suscriptor a la vez (un turno por sesion). Devuelve la funcion que lo retira. */
  suscribir(fn: SuscriptorTraza): () => void {
    this.suscriptor = fn;
    return () => {
      if (this.suscriptor === fn) this.suscriptor = undefined;
    };
  }

  override registrar(traceId: string, intentId: string, evento: string, datos: Record<string, unknown> = {}): void {
    super.registrar(traceId, intentId, evento, datos);
    const e = this.eventos[this.eventos.length - 1];
    if (!e || !this.suscriptor) return;
    try {
      this.suscriptor(e);
    } catch {
      // Un suscriptor roto (cliente desconectado) no puede romper la corrida.
    }
  }
}
