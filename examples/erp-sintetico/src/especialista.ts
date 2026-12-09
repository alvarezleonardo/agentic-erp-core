import { AlmacenEspecialistasMemoria, MemoriaEspecialista, type AlmacenEspecialistas, type EventoRecomendacion, type ResultadoRonda } from '@agentic-erp/core';
import { esObjeto, type ContextoSesion } from '@agentic-erp/mcp-contract';
import { diasEntre } from './fechas.js';
import type { Despliegue } from './despliegue.js';

/** Nombre con el que este especialista figura en su memoria y en las recomendaciones que emite. */
export const ESPECIALISTA_TESORERIA = 'tesoreria';
export const TOOL_RECOMENDACIONES_TESORERIA = 'sugerir_recomendaciones_tesoreria';

/**
 * Conjunto cerrado de preferencias de la memoria del especialista (ADR-005, decisión 6): cuánto tiempo no se vuelve a recomendar una
 * situación que la persona rechazó. Las claves y los valores son identificadores; cualquier otra cosa se rechaza al fijarla o al cargar la foto.
 */
export const PREFERENCIAS_ESPECIALISTA = { silencio_tras_rechazo_dias: ['7', '14', '30'] } as const;
export const SILENCIO_POR_DEFECTO_DIAS = 14;
/** Una recomendación pendiente que lleva más de estos días sin que nadie la toque se anota como vencida (el registro del orquestador la olvida al día). */
export const DIAS_HASTA_VENCIDA = 2;

export const CONSIGNA_RONDA_TESORERIA =
  'Revisá las situaciones de tesorería que detectó el servidor y recomendá la más importante de las permitidas con una Recommendation. Si ninguna merece avisar, terminá con SIN_NOVEDADES.';

/**
 * Mantiene la memoria de los especialistas del despliegue: se entera de lo que pasa con cada recomendación por el gancho `alRecomendacion` del
 * núcleo (emitida, aceptada, descartada) y la guarda en el `AlmacenEspecialistas`. El núcleo no conoce el almacén: esta clase es la que lo une.
 * Las escrituras de una misma memoria van en cola, de a una, para que dos eventos seguidos no se pisen.
 */
export class ServicioEspecialistas {
  private readonly colas = new Map<string, Promise<unknown>>();

  constructor(readonly almacen: AlmacenEspecialistas = new AlmacenEspecialistasMemoria()) {}

  private enCola<T>(clave: string, fn: () => Promise<T>): Promise<T> {
    const corrida = (this.colas.get(clave) ?? Promise.resolve()).then(fn);
    this.colas.set(
      clave,
      corrida.then(
        () => undefined,
        () => undefined,
      ),
    );
    return corrida;
  }

  /** La memoria guardada de `(tenant, especialista)`, o una vacía si todavía no hay. */
  async cargar(tenant: string, especialista: string = ESPECIALISTA_TESORERIA): Promise<MemoriaEspecialista> {
    const foto = await this.almacen.cargar(tenant, especialista);
    return foto ? MemoriaEspecialista.restaurar(foto, PREFERENCIAS_ESPECIALISTA) : new MemoriaEspecialista(tenant, especialista, PREFERENCIAS_ESPECIALISTA);
  }

  /** Carga, cambia y guarda la memoria sin que otro cambio se meta en el medio. */
  actualizar(tenant: string, especialista: string, cambio: (m: MemoriaEspecialista) => void, guardadoEn: string): Promise<void> {
    return this.enCola(`${tenant}/${especialista}`, async () => {
      const m = await this.cargar(tenant, especialista);
      cambio(m);
      await this.almacen.guardar(tenant, especialista, m.exportar(guardadoEn));
    });
  }

  /** Gancho para `OpcionesOrquestador.alRecomendacion`. Solo anota lo que sale de una forma cerrada: id, situación, tool, fecha y desenlace. */
  alRecomendacion = async (e: EventoRecomendacion): Promise<void> => {
    if (e.especialista !== ESPECIALISTA_TESORERIA) return;
    const fecha = e.ocurridaEn.slice(0, 10);
    await this.actualizar(
      e.tenant,
      e.especialista,
      (m) => {
        if (e.tipo === 'emitida') m.registrar({ id: e.recomendacionId, situacion: e.situacion, ...(e.tool ? { tool: e.tool } : {}), fecha, desenlace: 'pendiente' });
        else m.anotarDesenlace(e.recomendacionId, e.tipo === 'aceptada' ? 'aceptada' : 'rechazada');
      },
      e.ocurridaEn,
    );
  };

  /** Cambia el plazo de silencio tras un rechazo. Devuelve false si el valor no está en el conjunto permitido. */
  async fijarSilencio(tenant: string, dias: (typeof PREFERENCIAS_ESPECIALISTA.silencio_tras_rechazo_dias)[number], guardadoEn: string = new Date().toISOString()): Promise<boolean> {
    let ok = false;
    await this.actualizar(tenant, ESPECIALISTA_TESORERIA, (m) => void (ok = m.fijarPreferencia('silencio_tras_rechazo_dias', dias)), guardadoEn);
    return ok;
  }
}

export interface OpcionesRondaEspecialista {
  /** Tenant de la memoria y de la sesión de la ronda. Por defecto `demo`. */
  tenant?: string;
  /** Día de la ronda, AAAA-MM-DD, en la hora del negocio. Por defecto, la fecha del reloj del despliegue. */
  hoy?: string;
  /** Rol con el que corre la ronda: tiene que ser de solo lectura. Por defecto `lectura`. */
  rol?: string;
  topeUsd?: number;
  topePasos?: number;
}

/**
 * Por qué una ronda no usó el modelo, o cómo terminó la que sí lo usó:
 * - `sin_situaciones`: el cálculo del servidor no encontró nada. No hubo ronda.
 * - `silenciadas`: había situaciones, pero la memoria marca todas como rechazadas hace poco. No hubo ronda.
 * - `resultado`, `sin_novedades`, `error`: la ronda corrió con el modelo (ver `ronda`).
 */
export type EstadoRondaEspecialista = 'sin_situaciones' | 'silenciadas' | ResultadoRonda['estado'];

export interface ResultadoRondaEspecialista {
  estado: EstadoRondaEspecialista;
  /** Situaciones que detectó el servidor, sin repetir. */
  situaciones: string[];
  /** De esas, las que la memoria silenció por un rechazo reciente. */
  silenciadas: string[];
  /** Plazo de silencio que se aplicó, en días. */
  silencioDias: number;
  /** Solo si hubo ronda con el modelo. */
  ronda?: ResultadoRonda;
  modeloConsultado: boolean;
}

/**
 * Corre la ronda del especialista de tesorería (ADR-005):
 * 1. Detectar es cálculo: antes de gastar una llamada al modelo, consulta al servidor las situaciones (`sugerir_recomendaciones_tesoreria`).
 * 2. Memoria: descarta las situaciones que la persona rechazó hace menos del plazo de silencio. Si no queda ninguna, no hay ronda con modelo.
 * 3. Con lo que queda, `correrRonda` con un rol de solo lectura, topes y SOLO esas situaciones permitidas (el núcleo rechaza otra).
 * La recomendación que muestre la ronda queda anotada como pendiente en la memoria por el gancho `alRecomendacion` del despliegue.
 */
export async function correrRondaTesoreria(d: Despliegue, o: OpcionesRondaEspecialista = {}): Promise<ResultadoRondaEspecialista> {
  const tenant = o.tenant ?? 'demo';
  const hoy = o.hoy ?? d.reloj().toISOString().slice(0, 10);
  const rol = o.rol ?? 'lectura';
  const contexto: ContextoSesion = { tenant, usuario: 'especialista_tesoreria', rol };
  const guardadoEn = d.reloj().toISOString();

  const memoria = await d.especialistas.cargar(tenant);
  // Lo pendiente que nadie tocó en un par de días se anota vencido: así la memoria no acumula pendientes eternos.
  const vencidas = memoria.recomendaciones.filter((r) => r.desenlace === 'pendiente' && diasEntre(r.fecha, hoy) - 1 >= DIAS_HASTA_VENCIDA);
  if (vencidas.length) {
    await d.especialistas.actualizar(tenant, ESPECIALISTA_TESORERIA, (m) => vencidas.forEach((r) => m.anotarDesenlace(r.id, 'vencida')), guardadoEn);
  }
  const silencioDias = Number(memoria.preferencias.get('silencio_tras_rechazo_dias') ?? SILENCIO_POR_DEFECTO_DIAS);

  // El cálculo del servidor decide si hay algo para mirar; el modelo no participa.
  const lectura = await d.herramientas.invocar(TOOL_RECOMENDACIONES_TESORERIA, {}, contexto, { intentId: 'int_precheck', callId: `precheck_${hoy}` });
  const lista = lectura.resultado.ok && Array.isArray(lectura.resultado.datos['recomendaciones']) ? lectura.resultado.datos['recomendaciones'] : [];
  const situaciones = [...new Set(lista.flatMap((r) => (esObjeto(r) && typeof r['situacion'] === 'string' ? [r['situacion']] : [])))];
  const silenciadas = situaciones.filter((s) => memoria.rechazadaReciente(s, hoy, silencioDias));
  const permitidas = situaciones.filter((s) => !silenciadas.includes(s));
  const base = { situaciones, silenciadas, silencioDias };
  if (situaciones.length === 0) return { estado: 'sin_situaciones', ...base, modeloConsultado: false };
  if (permitidas.length === 0) return { estado: 'silenciadas', ...base, modeloConsultado: false };

  const sesion = d.orquestador.crearSesion(contexto);
  const ronda = await sesion.correrRonda(ESPECIALISTA_TESORERIA, {
    consigna: CONSIGNA_RONDA_TESORERIA,
    contexto: `${memoria.texto()} Situaciones que se pueden recomendar hoy: ${permitidas.join(', ')}.`,
    topeUsd: o.topeUsd ?? 0.25,
    topePasos: o.topePasos ?? 5,
    situacionesPermitidas: permitidas,
  });
  return { estado: ronda.estado, ...base, ronda, modeloConsultado: ronda.pasos > 0 };
}
