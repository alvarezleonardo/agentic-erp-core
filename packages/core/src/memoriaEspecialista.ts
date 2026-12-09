import { esIdentificador } from './memoria.js';
import { clonar } from './util.js';

export const VERSION_MEMORIA_ESPECIALISTA = 1;

/** Tope de recomendaciones que la memoria recuerda: al pasarlo se olvida la más vieja. */
export const MAX_RECOMENDACIONES_RECORDADAS = 50;
/** Cuántas de las más recientes entran al `texto()` que ve el agente. */
export const MAX_RECOMENDACIONES_EN_TEXTO = 10;

/** Qué pasó con una recomendación. `pendiente` es el estado al emitirla; ninguno de los otros implica que se ejecutó algo. */
export type DesenlaceRecomendacion = 'pendiente' | 'aceptada' | 'rechazada' | 'ignorada' | 'vencida';

const DESENLACES: ReadonlySet<string> = new Set<DesenlaceRecomendacion>(['pendiente', 'aceptada', 'rechazada', 'ignorada', 'vencida']);

/** Una recomendación ya emitida. `situacion` es un código (por ejemplo `caja_baja`), nunca texto; no hay `source_id` ni montos. */
export interface RecomendacionEmitida {
  id: string;
  situacion: string;
  /** Tool que sugería la recomendación, si sugería alguna. */
  tool?: string;
  /** AAAA-MM-DD. */
  fecha: string;
  desenlace: DesenlaceRecomendacion;
}

/**
 * Conjunto cerrado de preferencias que declara quien construye la memoria: clave -> valores permitidos. Una clave o un valor
 * fuera del conjunto se rechaza, y las claves y los valores del conjunto tienen que ser identificadores.
 */
export type PreferenciasPermitidas = Readonly<Record<string, readonly string[]>>;

/** Foto JSON de una `MemoriaEspecialista`. Identidad, versión y fecha de guardado; ningún texto libre. */
export interface EstadoMemoriaEspecialista {
  version: typeof VERSION_MEMORIA_ESPECIALISTA;
  tenant: string;
  especialista: string;
  /** ISO. Para que el adaptador decida qué limpiar. */
  guardadoEn: string;
  recomendaciones: RecomendacionEmitida[];
  preferencias: Record<string, string>;
}

const DIA_MS = 86_400_000;

/** Parsea una fecha AAAA-MM-DD estricta (calendario real) a ms UTC; NaN si no lo es. */
function fechaAMs(f: unknown): number {
  if (typeof f !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(f)) return NaN;
  const ms = Date.parse(`${f}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().startsWith(f) ? ms : NaN;
}

const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function leerRecomendacion(r: unknown): RecomendacionEmitida | undefined {
  if (!esObjeto(r)) return undefined;
  if (!esIdentificador(r['id']) || !esIdentificador(r['situacion']) || !Number.isFinite(fechaAMs(r['fecha']))) return undefined;
  if (typeof r['desenlace'] !== 'string' || !DESENLACES.has(r['desenlace'])) return undefined;
  if (r['tool'] !== undefined && !esIdentificador(r['tool'])) return undefined;
  return { id: r['id'], situacion: r['situacion'], ...(r['tool'] !== undefined ? { tool: r['tool'] } : {}), fecha: r['fecha'] as string, desenlace: r['desenlace'] as DesenlaceRecomendacion };
}

/**
 * Valida la forma de una foto que viene de afuera (un archivo, una base). Lanza si la forma o la versión no son las
 * esperadas; dentro de una foto bien formada descarta, sin avisar, cada recomendación o preferencia que no cumpla la forma
 * cerrada (así una foto manipulada no puede meter texto al prompt). No conoce el conjunto de preferencias permitidas:
 * eso lo aplica `MemoriaEspecialista.restaurar`.
 */
export function validarEstadoEspecialista(crudo: unknown): EstadoMemoriaEspecialista {
  if (!esObjeto(crudo)) throw new Error('La foto de la memoria del especialista no es un objeto');
  if (crudo['version'] !== VERSION_MEMORIA_ESPECIALISTA) throw new Error(`Versión de la memoria del especialista no soportada: ${String(crudo['version'])}`);
  const { tenant, especialista, guardadoEn, recomendaciones, preferencias } = crudo;
  if (!esIdentificador(tenant) || !esIdentificador(especialista)) throw new Error('La foto de la memoria del especialista no trae tenant y especialista válidos');
  if (typeof guardadoEn !== 'string' || !Number.isFinite(Date.parse(guardadoEn))) throw new Error('La foto de la memoria del especialista no trae una fecha de guardado válida');
  if (!Array.isArray(recomendaciones) || !esObjeto(preferencias)) throw new Error('La foto de la memoria del especialista no tiene la forma esperada');
  const vistos = new Set<string>();
  const recs: RecomendacionEmitida[] = [];
  for (const r of recomendaciones) {
    const ok = leerRecomendacion(r);
    if (ok && !vistos.has(ok.id)) {
      vistos.add(ok.id);
      recs.push(ok);
    }
  }
  const prefs: Record<string, string> = {};
  for (const [k, v] of Object.entries(preferencias)) if (esIdentificador(k) && esIdentificador(v)) prefs[k] = v;
  return { version: VERSION_MEMORIA_ESPECIALISTA, tenant, especialista, guardadoEn, recomendaciones: recs.slice(-MAX_RECOMENDACIONES_RECORDADAS), preferencias: prefs };
}

/**
 * Memoria persistente de un especialista, por `(tenant, especialista)`: las últimas recomendaciones que emitió con su
 * desenlace y unas pocas preferencias de un conjunto cerrado (ADR-005). Todo valor es un identificador sin espacios ni
 * signos: nada de texto libre, montos, motivos, usuarios ni tokens, y no guarda `source_id`. No cambia ningún modelo: lo
 * que cambia entre días son reglas explícitas sobre estos datos (`rechazadaReciente`) y el resumen de `texto()`.
 * La persona puede verla (`exportar`) y borrarla (`borrar`).
 */
export class MemoriaEspecialista {
  readonly recomendaciones: RecomendacionEmitida[] = [];
  readonly preferencias = new Map<string, string>();
  private readonly permitidas: ReadonlyMap<string, ReadonlySet<string>>;

  constructor(
    readonly tenant: string,
    readonly especialista: string,
    permitidas: PreferenciasPermitidas = {},
  ) {
    if (!esIdentificador(tenant) || !esIdentificador(especialista)) throw new Error('tenant y especialista de la memoria tienen que ser identificadores sin espacios ni signos');
    const mapa = new Map<string, ReadonlySet<string>>();
    for (const [clave, valores] of Object.entries(permitidas)) {
      if (!esIdentificador(clave) || !Array.isArray(valores) || !valores.every(esIdentificador)) throw new Error(`Preferencia permitida inválida: "${clave}" (claves y valores tienen que ser identificadores)`);
      mapa.set(clave, new Set(valores));
    }
    this.permitidas = mapa;
  }

  /**
   * Registra una recomendación recién emitida. Devuelve false, sin registrar, si tiene una forma inválida o si ya hay una
   * con ese id (el desenlace se cambia con `anotarDesenlace`, no re-registrando). Pasado el tope se olvida la más vieja.
   */
  registrar(r: RecomendacionEmitida): boolean {
    const ok = leerRecomendacion(r);
    if (!ok || this.recomendaciones.some((x) => x.id === ok.id)) return false;
    this.recomendaciones.push(ok);
    if (this.recomendaciones.length > MAX_RECOMENDACIONES_RECORDADAS) this.recomendaciones.shift();
    return true;
  }

  /** Anota qué pasó con una recomendación ya registrada, sin duplicarla. Devuelve false si el id no está (por ejemplo porque salió de la ventana) o el desenlace es inválido. */
  anotarDesenlace(id: string, desenlace: DesenlaceRecomendacion): boolean {
    if (!DESENLACES.has(desenlace)) return false;
    const r = this.recomendaciones.find((x) => x.id === id);
    if (!r) return false;
    r.desenlace = desenlace;
    return true;
  }

  /** Fija una preferencia. Devuelve false, sin cambiar nada, si la clave o el valor no están en el conjunto permitido. */
  fijarPreferencia(clave: string, valor: string): boolean {
    if (!this.permitidas.get(clave)?.has(valor)) return false;
    this.preferencias.set(clave, valor);
    return true;
  }

  quitarPreferencia(clave: string): void {
    this.preferencias.delete(clave);
  }

  /**
   * Regla: ¿esta situación fue rechazada hace menos de `dias` días? `hoy` (AAAA-MM-DD) llega por parámetro: no se usa el
   * reloj. Una recomendación con fecha posterior a `hoy` (reloj corrido) cuenta como reciente, que es el lado prudente.
   */
  rechazadaReciente(situacion: string, hoy: string, dias: number): boolean {
    const hoyMs = fechaAMs(hoy);
    if (!Number.isFinite(hoyMs)) throw new Error(`Fecha de hoy inválida: "${hoy}" (se espera AAAA-MM-DD)`);
    return this.recomendaciones.some((r) => r.situacion === situacion && r.desenlace === 'rechazada' && (hoyMs - fechaAMs(r.fecha)) / DIA_MS < dias);
  }

  /** Borra todo lo recordado (el conjunto de preferencias permitidas queda). */
  borrar(): void {
    this.recomendaciones.length = 0;
    this.preferencias.clear();
  }

  /** Resumen para el contexto del agente. Todo lo que contiene pasó por la forma cerrada: no puede traer texto libre. */
  texto(): string {
    const recientes = this.recomendaciones.slice(-MAX_RECOMENDACIONES_EN_TEXTO);
    const recs = recientes.length ? `Recomendaciones previas: ${recientes.map((r) => `${r.situacion}${r.tool ? ` ${r.tool}` : ''} ${r.fecha} ${r.desenlace}`).join('; ')}.` : 'Sin recomendaciones previas.';
    const prefs = this.preferencias.size ? ` Preferencias: ${[...this.preferencias].map(([k, v]) => `${k}=${v}`).join('; ')}.` : '';
    return recs + prefs;
  }

  /** Foto JSON versionada. `guardadoEn` es ISO; por defecto, el momento de la llamada. */
  exportar(guardadoEn: string = new Date().toISOString()): EstadoMemoriaEspecialista {
    return clonar({ version: VERSION_MEMORIA_ESPECIALISTA, tenant: this.tenant, especialista: this.especialista, guardadoEn, recomendaciones: this.recomendaciones, preferencias: Object.fromEntries(this.preferencias) });
  }

  /**
   * Reconstruye una memoria desde una foto, con el conjunto de preferencias que declara quien la construye. Lanza si la
   * forma o la versión no son las esperadas; descarta lo que no cumpla la forma cerrada y las preferencias que el conjunto
   * no permite. Acepta `unknown` porque la foto viene de afuera.
   */
  static restaurar(estado: unknown, permitidas: PreferenciasPermitidas = {}): MemoriaEspecialista {
    const e = validarEstadoEspecialista(estado);
    const m = new MemoriaEspecialista(e.tenant, e.especialista, permitidas);
    for (const r of e.recomendaciones) m.registrar(r);
    for (const [k, v] of Object.entries(e.preferencias)) m.fijarPreferencia(k, v);
    return m;
  }
}
