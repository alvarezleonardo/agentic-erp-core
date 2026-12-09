import { DEFINICIONES, URL_BASE_BCRA, ErrorFuente, type FuenteIndicador, type IndicadorId, type LecturaIndicador } from './tipos.js';
import { fechaValida, porcentajeValido } from './validar.js';

/** Lo mínimo que se usa de `fetch`. Se inyecta para probar sin red. */
export type FetchLike = (url: string, init: { signal: AbortSignal; headers: Record<string, string>; redirect: 'error' }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

export interface OpcionesFuenteBcra {
  fetch?: FetchLike;
  /** Tiempo máximo de la consulta en ms (por defecto 5000). */
  timeoutMs?: number;
  /** Reloj inyectable. */
  ahora?: () => Date;
}

const MAX_BYTES = 256 * 1024;
const VENTANA_DIAS = 150;

/**
 * Consulta la API de Estadísticas Monetarias v4.0 del Banco Central, sin clave:
 * `GET {base}/{id}?desde=AAAA-MM-DD&hasta=AAAA-MM-DD` responde
 * `{ status, metadata, results: [{ idVariable, detalle: [{ fecha, valor }] }] }`.
 * Valida la respuesta de forma estricta y se queda solo con la fecha y el valor del dato más reciente: todo lo demás,
 * incluido cualquier texto, se descarta.
 */
export class FuenteBcra implements FuenteIndicador {
  readonly tipo = 'en_vivo' as const;
  private readonly fetchFn: FetchLike;
  private readonly timeoutMs: number;
  private readonly ahora: () => Date;

  constructor(opciones: OpcionesFuenteBcra = {}) {
    this.fetchFn = opciones.fetch ?? ((url, init) => fetch(url, init));
    this.timeoutMs = opciones.timeoutMs ?? 5000;
    this.ahora = opciones.ahora ?? (() => new Date());
  }

  async consultar(indicador: IndicadorId): Promise<LecturaIndicador> {
    const def = DEFINICIONES[indicador];
    const ahora = this.ahora();
    const hasta = ahora.toISOString().slice(0, 10);
    const desde = new Date(ahora.getTime() - VENTANA_DIAS * 86_400_000).toISOString().slice(0, 10);
    const url = `${URL_BASE_BCRA}/${def.serie_id}`;

    const control = new AbortController();
    let temporizador: ReturnType<typeof setTimeout> | undefined;
    const vencido = new Promise<never>((_, rechazar) => {
      temporizador = setTimeout(() => {
        control.abort();
        rechazar(new ErrorFuente('timeout', 'La fuente no contestó a tiempo.'));
      }, this.timeoutMs);
    });
    let cuerpo: string;
    try {
      const respuesta = await Promise.race([this.fetchFn(`${url}?desde=${desde}&hasta=${hasta}`, { signal: control.signal, headers: { accept: 'application/json' }, redirect: 'error' }), vencido]);
      if (!respuesta.ok) throw new ErrorFuente('http', `La fuente respondió con un error HTTP (${Number.isInteger(respuesta.status) ? respuesta.status : 'desconocido'}).`);
      cuerpo = await Promise.race([respuesta.text(), vencido]);
    } catch (e) {
      if (e instanceof ErrorFuente) throw e;
      throw new ErrorFuente('red', 'No se pudo conectar con la fuente.');
    } finally {
      clearTimeout(temporizador);
      vencido.catch(() => undefined);
    }
    if (cuerpo.length > MAX_BYTES) throw new ErrorFuente('invalida', 'La respuesta de la fuente es demasiado grande.');

    let json: unknown;
    try {
      json = JSON.parse(cuerpo);
    } catch {
      throw new ErrorFuente('invalida', 'La respuesta de la fuente no es JSON.');
    }
    const { fecha, valor } = extraer(json, indicador, ahora);
    return { indicador, serie_id: def.serie_id, valor, fecha, obtenido_en: ahora.toISOString(), url };
  }
}

const esObjeto = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const invalida = (): never => {
  throw new ErrorFuente('invalida', 'La respuesta de la fuente no tiene la forma esperada.');
};

/** Validación estricta: toda la estructura tiene que cumplir, y se toma el dato de fecha más reciente (sin suponer el orden). */
function extraer(json: unknown, indicador: IndicadorId, ahora: Date): { fecha: string; valor: string } {
  if (!esObjeto(json) || json['status'] !== 200 || !Array.isArray(json['results']) || json['results'].length !== 1) return invalida();
  const r = json['results'][0] as unknown;
  if (!esObjeto(r) || r['idVariable'] !== DEFINICIONES[indicador].serie_id || !Array.isArray(r['detalle']) || r['detalle'].length === 0 || r['detalle'].length > 1000) return invalida();
  let mejor: { fecha: string; valor: string } | undefined;
  for (const d of r['detalle'] as unknown[]) {
    if (!esObjeto(d) || !fechaValida(d['fecha'], ahora) || typeof d['valor'] !== 'number') return invalida();
    const valor = porcentajeValido(d['valor'], indicador);
    if (!mejor || d['fecha'] > mejor.fecha) mejor = { fecha: d['fecha'], valor };
  }
  return mejor ?? invalida();
}
