import { Trace, type EventoTraza } from '@agentic-erp/core';

export type SuscriptorTraza = (evento: EventoTraza) => void;

/**
 * Trace en memoria que avisa a un suscriptor cada evento DESPUES de que `registrar` lo redacto: lo que sale hacia
 * la superficie es exactamente lo que quedo en `eventos`, nunca el dato crudo.
 */
export class TrazaEnVivo extends Trace {
  private suscriptor: SuscriptorTraza | undefined;
  private quienInicia: string | undefined;

  /**
   * Marca con `iniciada_por` cada evento que se registre mientras corre `fn` (p. ej. 'servidor': una corrida que arranco el servidor
   * sin que nadie escriba). Los eventos de una corrida de la persona no llevan el campo. (`origen` ya lo usa el orquestador para el plan.)
   */
  async iniciadaPor<T>(quien: string, fn: () => Promise<T>): Promise<T> {
    this.quienInicia = quien;
    try {
      return await fn();
    } finally {
      this.quienInicia = undefined;
    }
  }

  /** Un solo suscriptor a la vez (un turno por sesion). Devuelve la funcion que lo retira. */
  suscribir(fn: SuscriptorTraza): () => void {
    this.suscriptor = fn;
    return () => {
      if (this.suscriptor === fn) this.suscriptor = undefined;
    };
  }

  override registrar(traceId: string, intentId: string, evento: string, datos: Record<string, unknown> = {}): void {
    super.registrar(traceId, intentId, evento, this.quienInicia ? { ...datos, iniciada_por: this.quienInicia } : datos);
    const e = this.eventos[this.eventos.length - 1];
    if (!e || !this.suscriptor) return;
    try {
      this.suscriptor(e);
    } catch {
      // Un suscriptor roto (cliente desconectado) no puede romper la corrida.
    }
  }
}
