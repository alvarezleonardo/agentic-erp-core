import { DEFINICIONES, type IndicadorId, ErrorFuente } from './tipos.js';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIA_MS = 86_400_000;

/** Fecha AAAA-MM-DD real (no 2026-02-31), desde 1990 y no más allá de mañana respecto de `ahora`. */
export function fechaValida(f: unknown, ahora: Date): f is string {
  if (typeof f !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(f)) return false;
  const t = Date.parse(`${f}T00:00:00.000Z`);
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== f) return false;
  return t >= Date.UTC(1990, 0, 1) && t <= ahora.getTime() + DIA_MS;
}

/** Valida un número como porcentaje del indicador y lo devuelve como string decimal. Lanza `ErrorFuente` si no sirve. */
export function porcentajeValido(valor: unknown, indicador: IndicadorId): string {
  const def = DEFINICIONES[indicador];
  const n = typeof valor === 'string' && /^-?\d+(\.\d+)?$/.test(valor) ? Number(valor) : valor;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < def.min || n > def.max) throw new ErrorFuente('invalida', 'La fuente devolvió un valor fuera de lo esperado.');
  return String(Math.round(n * 1000) / 1000);
}

/** Período de un dato mensual: del primer día del mes de `fecha` hasta `fecha`, con una etiqueta armada acá. */
export function periodoDe(fecha: string): { desde: string; hasta: string; etiqueta: string } {
  const anio = fecha.slice(0, 4);
  const mes = Number(fecha.slice(5, 7));
  return { desde: `${fecha.slice(0, 7)}-01`, hasta: fecha, etiqueta: `${MESES[mes - 1] ?? ''} de ${anio}` };
}
