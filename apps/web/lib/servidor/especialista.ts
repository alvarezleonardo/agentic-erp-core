import { INICIADA_POR_SERVIDOR, RegistroRecomendacionesMemoria, type EventoTraza, type RecomendacionRegistrada, type RegistroRecomendaciones, type ResultadoTransicion, type EstadoRecomendacion } from '@agentic-erp/core';
import { contextoDe, correrRondaEspecialista, ESPECIALISTAS, SILENCIO_POR_DEFECTO_DIAS } from '@ejemplo/erp-sintetico';
import { guionRonda } from './guionEspecialista';
import { errorJson } from './http';
import { fechaLegible } from './parte';
import type { SesionWeb } from './sesiones';
import type { EspecialistaListado, EstadoEspecialista, MemoriaVista, PreferenciaVista, RecuerdoVista, VistaEspecialista } from './tipos';

type Obj = Record<string, unknown>;

const esObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Tenant de todas las sesiones de la demo. La memoria y el registro viven dentro del despliegue de CADA sesion: no se comparten entre visitantes. */
export const TENANT_DEMO = contextoDe('lectura').tenant;

/** Nombre legible de cada codigo de situacion de las diez areas (y de los tipos de alerta que emite gestion). */
export const ETIQUETAS_SITUACION: Readonly<Record<string, string>> = {
  // Tesoreria
  deposito_con_diferencia: 'Depósito con diferencia',
  deposito_sin_acreditar: 'Depósito sin acreditar',
  pagos_sin_cobertura: 'Pagos sin cobertura',
  pesos_sin_uso: 'Pesos sin uso',
  // Caja
  arqueo_con_diferencia: 'Arqueo con diferencia',
  // Cobranzas
  cliente_excedido: 'Cliente excedido de su límite',
  deuda_muy_vencida: 'Deuda muy vencida',
  // Pagos
  factura_duplicada: 'Factura duplicada',
  pago_vencido: 'Pago vencido',
  // Facturacion
  factura_sin_cobro: 'Factura sin cobro',
  // Compras
  reposicion_sin_orden: 'Reposición sin orden de compra',
  orden_demorada: 'Orden de compra demorada',
  // Stock
  sin_existencia: 'Sin existencia',
  cobertura_baja: 'Cobertura baja',
  // Precios
  precio_bajo_costo: 'Precio bajo el costo',
  margen_bajo: 'Margen bajo',
  // Ventas
  caida_de_ventas: 'Caída de ventas',
  pico_de_ventas: 'Pico de ventas',
  // Gestion: tipos de alerta del dia
  facturas_vencidas: 'Facturas de proveedores vencidas',
  vencimiento_proximo: 'Vencimiento próximo',
  limite_excedido: 'Límite de crédito excedido',
  deuda_vieja: 'Deuda vieja de un cliente',
  stock_bajo_minimo: 'Stock bajo el mínimo',
};
const ETIQUETAS_PREFERENCIA: Readonly<Record<string, string>> = { silencio_tras_rechazo_dias: 'Días sin repetir una recomendación descartada' };

/** Etiqueta legible de un codigo de situacion; si no se conoce, el codigo con guiones bajos pasados a espacios y la primera letra en mayuscula. */
export function etiquetaDeSituacion(codigo: string): string {
  const propia = ETIQUETAS_SITUACION[codigo];
  if (propia) return propia;
  const legible = codigo.replaceAll('_', ' ').trim();
  return legible ? legible.charAt(0).toUpperCase() + legible.slice(1) : codigo;
}

/** Los especialistas del catalogo (nombre y titulo): lo unico que la web sabe de ellos. No hay una lista escrita a mano. */
export const listaDeEspecialistas = (): EspecialistaListado[] => ESPECIALISTAS.map((e) => ({ nombre: e.nombre, titulo: e.titulo }));

/** Si el nombre es el de un especialista del catalogo. */
export const esEspecialistaDelCatalogo = (nombre: string): boolean => ESPECIALISTAS.some((e) => e.nombre === nombre);

/**
 * Registro de recomendaciones de UNA sesion de demo: guarda las del nucleo (en memoria del proceso) en un registro aparte por especialista,
 * con una salida mas, `olvidar(especialista)`, que vacia solo el de ese especialista. Se usa al borrar su memoria: sin eso, una
 * recomendacion ya resuelta de hoy (su id lleva la fecha) no podria volver a emitirse. Las de los otros especialistas no se tocan.
 */
export class RegistroRecomendacionesDeLaDemo implements RegistroRecomendaciones {
  private readonly porEspecialista = new Map<string, RegistroRecomendacionesMemoria>();
  /** `(tenant, id)` -> especialista que la emitio, para encontrar el registro que la guarda. */
  private readonly dueno = new Map<string, string>();

  constructor(private readonly reloj: () => number) {}

  private clave = (tenant: string, id: string): string => `${tenant}\u0000${id}`;

  private registroDe(especialista: string): RegistroRecomendacionesMemoria {
    let r = this.porEspecialista.get(especialista);
    if (!r) {
      r = new RegistroRecomendacionesMemoria(this.reloj);
      this.porEspecialista.set(especialista, r);
    }
    return r;
  }

  async registrar(r: RecomendacionRegistrada): Promise<boolean> {
    const k = this.clave(r.tenant, r.id);
    const ok = await this.registroDe(r.especialista).registrar(r);
    if (ok) this.dueno.set(k, r.especialista);
    return ok;
  }

  obtener(tenant: string, id: string): Promise<RecomendacionRegistrada | undefined> {
    const d = this.dueno.get(this.clave(tenant, id));
    return d ? this.registroDe(d).obtener(tenant, id) : Promise.resolve(undefined);
  }

  async transicionar(tenant: string, id: string, desde: readonly EstadoRecomendacion[], hacia: EstadoRecomendacion): Promise<ResultadoTransicion> {
    const d = this.dueno.get(this.clave(tenant, id));
    return d ? this.registroDe(d).transicionar(tenant, id, desde, hacia) : { ok: false, motivo: 'desconocida' };
  }

  /** Olvida las recomendaciones de ESE especialista; las de los demas siguen. */
  olvidar(especialista: string): void {
    this.porEspecialista.delete(especialista);
    for (const [k, d] of this.dueno) if (d === especialista) this.dueno.delete(k);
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

/** Estado de UN especialista en UNA sesion: la sesion tiene uno por cada especialista del catalogo. */
export interface EstadoInternoEspecialista {
  rondas: number;
  revisando: boolean;
  ultima?: UltimaRonda;
  /** Traza de una ronda que corrio en segundo plano y todavia no se le entrego a la pantalla (se entrega una sola vez). */
  trazaSinEntregar?: EventoTraza[];
  /** La ronda pedida que todavia no termino (en cola o corriendo): un pedido nuevo del mismo especialista espera a esa en vez de sumar otra. */
  enCola?: Promise<VistaEspecialista>;
}

export const ESTADO_INICIAL_ESPECIALISTA = (): EstadoInternoEspecialista => ({ rondas: 0, revisando: false });

/** El estado de ese especialista en la sesion; lo crea la primera vez. El nombre ya tiene que estar validado contra el catalogo. */
export function estadoDe(sw: SesionWeb, nombre: string): EstadoInternoEspecialista {
  let e = sw.especialistas.get(nombre);
  if (!e) {
    e = ESTADO_INICIAL_ESPECIALISTA();
    sw.especialistas.set(nombre, e);
  }
  return e;
}

/** La foto exportada de la memoria, lista para mostrar: solo identificadores, fechas y valores de un conjunto cerrado. */
async function memoriaVista(sw: SesionWeb, nombre: string): Promise<MemoriaVista> {
  const foto = (await sw.despliegue.especialistas.cargar(TENANT_DEMO, nombre)).exportar(sw.reloj().toISOString());
  const recuerdos: RecuerdoVista[] = foto.recomendaciones.map((r) => ({ situacion: r.situacion, etiqueta: etiquetaDeSituacion(r.situacion), fecha: fechaLegible(r.fecha), desenlace: r.desenlace, ...(r.tool ? { tool: r.tool } : {}) }));
  const guardadas = foto.preferencias;
  const preferencias: PreferenciaVista[] = Object.entries(guardadas).map(([clave, valor]) => ({ clave, etiqueta: ETIQUETAS_PREFERENCIA[clave] ?? clave, valor, porDefecto: false }));
  if (!('silencio_tras_rechazo_dias' in guardadas)) preferencias.push({ clave: 'silencio_tras_rechazo_dias', etiqueta: ETIQUETAS_PREFERENCIA['silencio_tras_rechazo_dias']!, valor: String(SILENCIO_POR_DEFECTO_DIAS), porDefecto: true });
  return { recuerdos, preferencias };
}

const PRIORIDADES = ['alta', 'media', 'baja'] as const;

/** El estado del especialista tal como lo ve la pantalla: la ultima ronda, cruzada con lo que paso despues con su recomendacion. */
export async function vistaEspecialista(sw: SesionWeb, nombre: string): Promise<VistaEspecialista> {
  const e = estadoDe(sw, nombre);
  const u = e.ultima;
  const titulo = ESPECIALISTAS.find((x) => x.nombre === nombre)?.titulo ?? nombre;
  const base = { nombre, titulo, rondas: e.rondas, modelo: sw.proveedor.esReal ? ('real' as const) : ('guionado' as const), memoria: await memoriaVista(sw, nombre) };
  const sinRonda = { silenciadas: [], silencioDias: SILENCIO_POR_DEFECTO_DIAS };
  if (e.revisando) return { ...base, estado: 'revisando', ...sinRonda };
  if (!u) return { ...base, estado: 'sin_revisar', ...sinRonda };
  const silenciadas = u.silenciadas.map((situacion) => ({ situacion, etiqueta: etiquetaDeSituacion(situacion) }));
  const comun = { ...base, silenciadas, silencioDias: u.silencioDias };
  if (u.estado !== 'recomendacion' || !u.sobre || !u.recomendacionId || !u.intentId) return { ...comun, estado: u.estado, ...(u.mensaje ? { mensaje: u.mensaje } : {}) };
  const reg = await sw.despliegue.orquestador.recomendaciones.obtener(TENANT_DEMO, u.recomendacionId);
  if (reg && (reg.estado === 'pendiente' || reg.estado === 'en_curso')) {
    const datos = esObj(u.sobre['data']) ? u.sobre['data'] : undefined;
    const prioridad = PRIORIDADES.find((p) => p === datos?.['prioridad']);
    return { ...comun, estado: 'recomendacion', ...(prioridad ? { prioridad } : {}), recomendacion: { sobre: u.sobre, intentId: u.intentId, id: u.recomendacionId } };
  }
  return { ...comun, estado: 'resuelta', desenlace: reg?.estado === 'aceptada' ? 'aceptada' : 'descartada' };
}

/**
 * Corre la ronda de un especialista del catalogo como una corrida iniciada por el servidor (ADR-005): rol de solo lectura, topes de gasto y de
 * pasos, memoria de la sesion. No cuenta como mensaje de la persona. En la demo el modelo es el guion de `guionRonda`; con el modelo
 * real habilitado (solo en local) corre ese. Sus eventos de traza llevan `iniciada_por: 'servidor'` (la marca la pone el nucleo).
 * Quien llama la corre dentro de `sw.ejecutar` (una por vez en la sesion). Devuelve la vista; nunca lanza (si la ronda falla, el estado es `error`).
 */
export async function correrRondaDeLaSesion(sw: SesionWeb, nombre: string): Promise<VistaEspecialista> {
  const eventos: EventoTraza[] = [];
  const retirar = sw.traza.suscribir((ev) => eventos.push(ev));
  const e = estadoDe(sw, nombre);
  e.revisando = true;
  try {
    // La ronda se corre por nombre con `correrRondaEspecialista`: la web no duplica la logica de deteccion, memoria ni topes.
    const r = await sw.proveedor.enRonda(sw.proveedor.esReal ? undefined : guionRonda(nombre), () => correrRondaEspecialista(nombre, sw.despliegue, { tenant: TENANT_DEMO }));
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
  return { ...(await vistaEspecialista(sw, nombre)), traza: eventos.filter((ev) => ev['iniciada_por'] === INICIADA_POR_SERVIDOR) };
}

/**
 * Pide una ronda: se encola en la sesion (los pedidos van de a uno, nunca dos rondas a la vez: el proveedor guionado tiene un unico guion
 * activo) y, mientras espera su turno, el especialista figura como `revisando`. Si ese mismo especialista ya tiene una ronda pedida sin
 * terminar, devuelve esa en vez de sumar otra.
 */
export function pedirRonda(sw: SesionWeb, nombre: string): Promise<VistaEspecialista> {
  const e = estadoDe(sw, nombre);
  if (e.enCola) return e.enCola;
  e.revisando = true;
  const p = sw.ejecutar(() => correrRondaDeLaSesion(sw, nombre)).finally(() => {
    e.enCola = undefined;
  });
  e.enCola = p;
  return p;
}

/**
 * Lanza la ronda sin esperarla (modelo real: puede tardar segundos y no tiene que demorar la primera pantalla). La pantalla ve `revisando`
 * y consulta `GET /especialista/[nombre]` hasta que termine; la traza de la ronda se le entrega en esa primera consulta.
 */
export function lanzarRondaEnSegundoPlano(sw: SesionWeb, nombre: string): void {
  void pedirRonda(sw, nombre)
    .then((v) => {
      estadoDe(sw, nombre).trazaSinEntregar = v.traza ?? [];
    })
    .catch(() => undefined);
}

/** La vista actual para `GET`: si una ronda en segundo plano termino, trae su traza una sola vez. */
export async function consultarEspecialista(sw: SesionWeb, nombre: string): Promise<VistaEspecialista> {
  const v = await vistaEspecialista(sw, nombre);
  const e = estadoDe(sw, nombre);
  if (v.estado !== 'revisando' && e.trazaSinEntregar) {
    v.traza = e.trazaSinEntregar;
    e.trazaSinEntregar = undefined;
  }
  return v;
}

/**
 * Borra todo lo que recuerda ESE especialista (la persona puede verlo y borrarlo: ADR-005, decision 6) y sus recomendaciones pendientes.
 * La memoria y las recomendaciones de los otros especialistas no se tocan.
 */
export async function borrarMemoriaDelEspecialista(sw: SesionWeb, nombre: string): Promise<VistaEspecialista> {
  await sw.despliegue.especialistas.almacen.borrar(TENANT_DEMO, nombre);
  sw.registroRecomendaciones?.olvidar(nombre);
  estadoDe(sw, nombre).ultima = { estado: 'memoria_borrada', silenciadas: [], silencioDias: SILENCIO_POR_DEFECTO_DIAS };
  return vistaEspecialista(sw, nombre);
}

/** 404 de las rutas por nombre: el especialista no esta en el catalogo. No repite lo que mando quien llama; lista los que existen. */
export const especialistaDesconocido = (): Response => errorJson(404, 'ESPECIALISTA_DESCONOCIDO', `No existe ese especialista. Los del catálogo: ${ESPECIALISTAS.map((e) => e.nombre).join(', ')}.`);
