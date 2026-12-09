import { INICIADA_POR_SERVIDOR, RegistroRecomendacionesMemoria, type EventoTraza, type RecomendacionRegistrada, type RegistroRecomendaciones, type ResultadoTransicion, type EstadoRecomendacion } from '@agentic-erp/core';
import { contextoDe, correrRondaTesoreria, ESPECIALISTA_TESORERIA, SILENCIO_POR_DEFECTO_DIAS } from '@ejemplo/erp-sintetico';
import { guionRondaTesoreria } from './guionEspecialista';
import { fechaLegible } from './parte';
import type { SesionWeb } from './sesiones';
import type { EstadoEspecialista, MemoriaVista, PreferenciaVista, RecuerdoVista, VistaEspecialista } from './tipos';

type Obj = Record<string, unknown>;

const esObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Tenant de todas las sesiones de la demo. La memoria y el registro viven dentro del despliegue de CADA sesion: no se comparten entre visitantes. */
export const TENANT_DEMO = contextoDe('lectura').tenant;

const ETIQUETAS_SITUACION: Readonly<Record<string, string>> = {
  deposito_con_diferencia: 'Depósito con diferencia',
  deposito_sin_acreditar: 'Depósito sin acreditar',
  pagos_sin_cobertura: 'Pagos sin cobertura',
  pesos_sin_uso: 'Pesos sin uso',
};
const ETIQUETAS_PREFERENCIA: Readonly<Record<string, string>> = { silencio_tras_rechazo_dias: 'Días sin repetir una recomendación descartada' };

export const etiquetaDeSituacion = (codigo: string): string => ETIQUETAS_SITUACION[codigo] ?? codigo;

/**
 * Registro de recomendaciones de UNA sesion de demo: el del nucleo (en memoria del proceso) con una salida mas, `olvidar`, que lo
 * vacia. Se usa al borrar la memoria del especialista: sin eso, una recomendacion ya resuelta de hoy (su id lleva la fecha) no podria volver a emitirse.
 */
export class RegistroRecomendacionesDeLaDemo implements RegistroRecomendaciones {
  private interno: RegistroRecomendacionesMemoria;

  constructor(private readonly reloj: () => number) {
    this.interno = new RegistroRecomendacionesMemoria(reloj);
  }

  registrar(r: RecomendacionRegistrada): Promise<boolean> {
    return this.interno.registrar(r);
  }

  obtener(tenant: string, id: string): Promise<RecomendacionRegistrada | undefined> {
    return this.interno.obtener(tenant, id);
  }

  transicionar(tenant: string, id: string, desde: readonly EstadoRecomendacion[], hacia: EstadoRecomendacion): Promise<ResultadoTransicion> {
    return this.interno.transicionar(tenant, id, desde, hacia);
  }

  olvidar(): void {
    this.interno = new RegistroRecomendacionesMemoria(this.reloj);
  }
}

/** Lo que la sesion recuerda de la ultima ronda (el sobre y los codigos; la memoria del especialista vive en su servicio). */
export interface UltimaRonda {
  estado: EstadoEspecialista;
  sobre?: Obj;
  recomendacionId?: string;
  intentId?: string;
  silenciadas: string[];
  silencioDias: number;
  mensaje?: string;
}

export interface EstadoInternoEspecialista {
  rondas: number;
  revisando: boolean;
  ultima?: UltimaRonda;
  /** Traza de una ronda que corrio en segundo plano y todavia no se le entrego a la pantalla (se entrega una sola vez). */
  trazaSinEntregar?: EventoTraza[];
}

export const ESTADO_INICIAL_ESPECIALISTA = (): EstadoInternoEspecialista => ({ rondas: 0, revisando: false });

/** La foto exportada de la memoria, lista para mostrar: solo identificadores, fechas y valores de un conjunto cerrado. */
async function memoriaVista(sw: SesionWeb): Promise<MemoriaVista> {
  const foto = (await sw.despliegue.especialistas.cargar(TENANT_DEMO, ESPECIALISTA_TESORERIA)).exportar(sw.reloj().toISOString());
  const recuerdos: RecuerdoVista[] = foto.recomendaciones.map((r) => ({ situacion: r.situacion, etiqueta: etiquetaDeSituacion(r.situacion), fecha: fechaLegible(r.fecha), desenlace: r.desenlace, ...(r.tool ? { tool: r.tool } : {}) }));
  const guardadas = foto.preferencias;
  const preferencias: PreferenciaVista[] = Object.entries(guardadas).map(([clave, valor]) => ({ clave, etiqueta: ETIQUETAS_PREFERENCIA[clave] ?? clave, valor, porDefecto: false }));
  if (!('silencio_tras_rechazo_dias' in guardadas)) preferencias.push({ clave: 'silencio_tras_rechazo_dias', etiqueta: ETIQUETAS_PREFERENCIA['silencio_tras_rechazo_dias']!, valor: String(SILENCIO_POR_DEFECTO_DIAS), porDefecto: true });
  return { recuerdos, preferencias };
}

/** El estado del especialista tal como lo ve la pantalla: la ultima ronda, cruzada con lo que paso despues con su recomendacion. */
export async function vistaEspecialista(sw: SesionWeb): Promise<VistaEspecialista> {
  const e = sw.especialista;
  const u = e.ultima;
  const base = { rondas: e.rondas, modelo: sw.proveedor.esReal ? ('real' as const) : ('guionado' as const), memoria: await memoriaVista(sw) };
  if (e.revisando || !u) return { ...base, estado: 'revisando', silenciadas: [], silencioDias: SILENCIO_POR_DEFECTO_DIAS };
  const silenciadas = u.silenciadas.map((situacion) => ({ situacion, etiqueta: etiquetaDeSituacion(situacion) }));
  const comun = { ...base, silenciadas, silencioDias: u.silencioDias };
  if (u.estado !== 'recomendacion' || !u.sobre || !u.recomendacionId || !u.intentId) return { ...comun, estado: u.estado, ...(u.mensaje ? { mensaje: u.mensaje } : {}) };
  const reg = await sw.despliegue.orquestador.recomendaciones.obtener(TENANT_DEMO, u.recomendacionId);
  if (reg && (reg.estado === 'pendiente' || reg.estado === 'en_curso')) return { ...comun, estado: 'recomendacion', recomendacion: { sobre: u.sobre, intentId: u.intentId, id: u.recomendacionId } };
  return { ...comun, estado: 'resuelta', desenlace: reg?.estado === 'aceptada' ? 'aceptada' : 'descartada' };
}

/**
 * Corre la ronda del especialista de tesoreria como una corrida iniciada por el servidor (ADR-005): rol de solo lectura, topes de gasto y de
 * pasos, memoria de la sesion. No cuenta como mensaje de la persona. En la demo el modelo es el guion de `guionRondaTesoreria`; con el modelo
 * real habilitado (solo en local) corre ese. Sus eventos de traza llevan `iniciada_por: 'servidor'` (la marca la pone el nucleo).
 * Devuelve la vista; nunca lanza (si la ronda falla, el estado es `error`).
 */
export async function correrRondaDeLaSesion(sw: SesionWeb): Promise<VistaEspecialista> {
  const eventos: EventoTraza[] = [];
  const retirar = sw.traza.suscribir((ev) => eventos.push(ev));
  const e = sw.especialista;
  e.revisando = true;
  try {
    const r = await sw.proveedor.enRonda(sw.proveedor.esReal ? undefined : guionRondaTesoreria(), () => correrRondaTesoreria(sw.despliegue, { tenant: TENANT_DEMO }));
    e.rondas++;
    const base = { silenciadas: r.silenciadas, silencioDias: r.silencioDias };
    const sobre = r.ronda?.sobres[0];
    const data = sobre && esObj(sobre['data']) ? sobre['data'] : undefined;
    if (r.estado === 'resultado' && sobre?.['component'] === 'Recommendation' && typeof data?.['recomendacion_id'] === 'string') {
      e.ultima = { ...base, estado: 'recomendacion', sobre, recomendacionId: data['recomendacion_id'], intentId: String(sobre['intent_id']) };
    } else if (r.estado === 'resultado' || r.estado === 'error') {
      e.ultima = { ...base, estado: 'error', mensaje: 'El especialista no pudo completar la revisión. No se hizo ningún cambio.' };
    } else {
      e.ultima = { ...base, estado: r.estado };
    }
  } catch (err) {
    console.error('[web] fallo la ronda del especialista:', err instanceof Error ? err.message : 'error desconocido');
    e.rondas++;
    e.ultima = { estado: 'error', silenciadas: [], silencioDias: SILENCIO_POR_DEFECTO_DIAS, mensaje: 'El especialista no pudo completar la revisión. No se hizo ningún cambio.' };
  } finally {
    e.revisando = false;
    retirar();
  }
  for (const ev of eventos) sw.trazaEmitida += `${JSON.stringify(ev)}\n`;
  return { ...(await vistaEspecialista(sw)), traza: eventos.filter((ev) => ev['iniciada_por'] === INICIADA_POR_SERVIDOR) };
}

/**
 * Lanza la ronda sin esperarla (modelo real: puede tardar segundos y no tiene que demorar la primera pantalla). La pantalla ve `revisando`
 * y consulta `GET /especialista` hasta que termine; la traza de la ronda se le entrega en esa primera consulta.
 */
export function lanzarRondaEnSegundoPlano(sw: SesionWeb): void {
  sw.especialista.revisando = true;
  void sw
    .ejecutar(async () => {
      const v = await correrRondaDeLaSesion(sw);
      sw.especialista.trazaSinEntregar = v.traza ?? [];
    })
    .catch(() => undefined);
}

/** La vista actual para `GET`: si una ronda en segundo plano termino, trae su traza una sola vez. */
export async function consultarEspecialista(sw: SesionWeb): Promise<VistaEspecialista> {
  const v = await vistaEspecialista(sw);
  const e = sw.especialista;
  if (v.estado !== 'revisando' && e.trazaSinEntregar) {
    v.traza = e.trazaSinEntregar;
    e.trazaSinEntregar = undefined;
  }
  return v;
}

/** Borra todo lo que recuerda el especialista (la persona puede verlo y borrarlo: ADR-005, decision 6) y sus recomendaciones pendientes. */
export async function borrarMemoriaDelEspecialista(sw: SesionWeb): Promise<VistaEspecialista> {
  await sw.despliegue.especialistas.almacen.borrar(TENANT_DEMO, ESPECIALISTA_TESORERIA);
  sw.registroRecomendaciones?.olvidar();
  sw.especialista.ultima = { estado: 'memoria_borrada', silenciadas: [], silencioDias: SILENCIO_POR_DEFECTO_DIAS };
  return vistaEspecialista(sw);
}
