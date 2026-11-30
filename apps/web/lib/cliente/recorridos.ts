import type { Recorrido } from '@/lib/servidor/catalogo';
import type { EventoTraza } from '@agentic-erp/core';
import type { EstadoMesa } from './mesa';

export interface ContextoRecorrido {
  /** Cuantas frases mando la persona desde que arranco el recorrido. */
  frasesEnviadas: number;
  mesa: EstadoMesa;
  /** Eventos de traza llegados DESDE que arranco el recorrido. */
  trazaDesdeInicio: readonly EventoTraza[];
}

const tarjeta = (m: EstadoMesa) => m.items.find((i) => i.sobre['component'] === 'ConfirmationCard');
const hubo = (t: readonly EventoTraza[], evento: string): boolean => t.some((e) => e.evento === evento);

/**
 * Que pasos de un recorrido ya se cumplieron, mirando lo que realmente paso (mesa y traza), no un contador de clics.
 * El orden es el de `recorrido.pasos`.
 */
export function pasosCumplidos(r: Recorrido, c: ContextoRecorrido): boolean[] {
  const frase = c.frasesEnviadas > 0;
  const t = tarjeta(c.mesa);
  const confirmada = t?.resultado?.tipo === 'confirmada';
  switch (r.id) {
    case 'egreso-con-supervisor':
      return [frase, t !== undefined, confirmada];
    case 'credencial-incorrecta':
      return [frase, hubo(c.trazaDesdeInicio, 'confirmacion_rechazada'), confirmada];
    case 'reintento-idempotente':
      return [frase, confirmada, hubo(c.trazaDesdeInicio, 'confirmacion_idempotente')];
    case 'kpis-del-dia':
      return [c.mesa.items.some((i) => i.sobre['component'] === 'KpiTiles')];
    default:
      return r.pasos.map(() => false);
  }
}

/** Indice del primer paso pendiente (o `pasos.length` si ya esta todo hecho). */
export const pasoActual = (cumplidos: readonly boolean[]): number => {
  const i = cumplidos.findIndex((x) => !x);
  return i === -1 ? cumplidos.length : i;
};
