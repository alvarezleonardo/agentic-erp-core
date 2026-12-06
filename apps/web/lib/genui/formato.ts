/**
 * Formato de numeros, dinero y fechas para la interfaz.
 *
 * Todo opera sobre el string que manda el servidor: nunca pasa por `Number` ni por coma flotante, asi que un monto
 * de 30 digitos sale igual que entro. Formato: miles con punto, decimales con coma (`USD 12.450,75`); fechas DD/MM/YYYY.
 */

const RE_DECIMAL = /^(-?)(\d+)(?:\.(\d+))?$/;
const RE_FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;
const RE_VALOR_CON_MONEDA = /^(-?\d+(?:\.\d+)?) ([A-Z]{3})$/;
const ZONA = 'America/Argentina/Buenos_Aires';

const agruparMiles = (entero: string): string => entero.replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/** Un numero decimal en forma de string, p. ej. `-12450.7` -> `-12.450,7`. Lo que no es decimal vuelve tal cual. */
export function formatearDecimal(valor: string | number): string {
  const s = String(valor);
  const m = RE_DECIMAL.exec(s);
  if (!m) return s;
  const [, signo, entero, decimales] = m as unknown as [string, string, string, string | undefined];
  return `${signo}${agruparMiles(entero)}${decimales === undefined ? '' : `,${decimales}`}`;
}

export interface Dinero {
  monto: string;
  moneda: string;
}

export const esDinero = (v: unknown): v is Dinero =>
  typeof v === 'object' && v !== null && typeof (v as Dinero).monto === 'string' && typeof (v as Dinero).moneda === 'string';

/** `{monto:'12450.75', moneda:'USD'}` -> `USD 12.450,75`; un negativo lleva el signo adelante: `-USD 1.234,50`. */
export function formatearDinero(d: Dinero): string {
  const f = formatearDecimal(d.monto);
  return f.startsWith('-') ? `-${d.moneda} ${f.slice(1)}` : `${d.moneda} ${f}`;
}

export const formatearPorcentaje = (valor: string | number): string => `${formatearDecimal(valor)}%`;

export const formatearMinutos = (valor: string | number): string => `${formatearDecimal(valor)} min`;

const esCero = (valor: string): boolean => /^-?0+(\.0+)?$/.test(valor);

/** Variacion con signo explicito: `+3,2%`, `-1,9%`, `0,0%`. */
export function formatearVariacion(valor: string): string {
  const f = formatearPorcentaje(valor);
  return esCero(valor) || f.startsWith('-') ? f : `+${f}`;
}

/** `2026-03-31` -> `31/03/2026`. Si no tiene esa forma vuelve tal cual. */
export function formatearFecha(valor: string): string {
  const m = RE_FECHA.exec(valor);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : valor;
}

const partesBA = (ms: number): Record<string, string> => {
  const fmt = new Intl.DateTimeFormat('es-AR', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return Object.fromEntries(fmt.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
};

/** Instante ISO -> `DD/MM/YYYY HH:mm` en hora de Buenos Aires (igual en servidor y en navegador). */
export function formatearFechaHora(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  const p = partesBA(ms);
  return `${p['day']}/${p['month']}/${p['year']} ${p['hour']}:${p['minute']}`;
}

/** Solo la hora `HH:mm` en Buenos Aires. */
export function formatearHora(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  const p = partesBA(ms);
  return `${p['hour']}:${p['minute']}`;
}

/** Milisegundos -> `m:ss` (`598000` -> `9:58`). */
export function formatearCuentaRegresiva(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * Texto libre que escribio el servidor (campos de una ficha, resumen de una propuesta): si es un importe
 * (`89.00 USD`) o una fecha (`2026-03-31`) se muestra con el formato de la interfaz; cualquier otra cosa, tal cual.
 */
export function formatearTextoDelServidor(texto: string): string {
  const m = RE_VALOR_CON_MONEDA.exec(texto);
  if (m) return formatearDinero({ monto: m[1] as string, moneda: m[2] as string });
  return formatearFecha(texto);
}
