import { randomBytes } from 'node:crypto';
import { ContractValidator, type Sesion } from '@agentic-erp/core';
import { contextoDe, crearDespliegue, HOY, type Despliegue, type OpcionesErp } from '@ejemplo/erp-sintetico';
import { directorioContratos } from './contratos';
import { ESTADO_INICIAL_ESPECIALISTA, RegistroRecomendacionesDeLaDemo, type EstadoInternoEspecialista } from './especialista';
import { crearProveedorReal, estadoModoReal } from './modoReal';
import { ProveedorDeSesion } from './proveedor';
import { TrazaEnVivo } from './trazaEnVivo';

export const MAX_SESIONES = 50;
export const VENCIMIENTO_MS = 30 * 60_000;
export const MAX_MENSAJES_POR_SESION = 120;

/** Instante inicial del reloj de cada sesion: el mediodia de la fecha de referencia del ERP sintetico. */
export const INICIO_RELOJ_ERP = Date.parse(`${HOY}T12:00:00.000Z`);

/**
 * Reloj del ERP sintetico de UNA sesion: arranca en la fecha de referencia y avanza con el tiempo real transcurrido.
 * Asi las propuestas nacen con su vencimiento en el futuro y la cuenta regresiva de la tarjeta es real.
 */
export function crearRelojDeSesion(ahoraReal: () => number = Date.now): () => Date {
  const t0 = ahoraReal();
  return () => new Date(INICIO_RELOJ_ERP + (ahoraReal() - t0));
}

const RELOJ_FIJO = (): Date => new Date(INICIO_RELOJ_ERP);

/** Todo lo de un navegador: un despliegue (ERP sintetico propio), su proveedor de modelo, su traza y una Sesion del orquestador por rol. */
export class SesionWeb {
  readonly turnos = { total: 0 };
  /** Tokens de confirmacion que la superficie recibio (para auditar que nunca llegan al modelo ni a la traza). */
  readonly tokensEmitidos = new Set<string>();
  /** Credenciales que la superficie mando en confirmaciones (idem). Quedan solo en memoria del servidor. */
  readonly credenciales = new Set<string>();
  /** Lo que se le emitio a la superficie como traza, tal cual salio. */
  trazaEmitida = '';
  ultimoUso: number;
  /** Estado de la ronda del especialista de tesoreria de esta sesion (la memoria vive en el despliegue de la sesion, no se comparte). */
  readonly especialista: EstadoInternoEspecialista = ESTADO_INICIAL_ESPECIALISTA();
  /** Registro de recomendaciones de esta sesion, si el despliegue se armo con uno que se puede vaciar. */
  registroRecomendaciones?: RegistroRecomendacionesDeLaDemo;
  cerrada = false;
  private ocupadas = 0;
  private cola: Promise<unknown> = Promise.resolve();
  private readonly porRol = new Map<string, Sesion>();

  constructor(
    readonly id: string,
    readonly despliegue: Despliegue,
    readonly proveedor: ProveedorDeSesion,
    readonly traza: TrazaEnVivo,
    ahora: number,
    /** Reloj del ERP de esta sesion (el mismo que se le dio al despliegue). Por defecto, fijo en la fecha de referencia. */
    readonly reloj: () => Date = RELOJ_FIJO,
  ) {
    this.ultimoUso = ahora;
  }

  /** Hora del ERP sintetico de la sesion, en ISO: la que la pantalla usa para calcular su desfase. */
  horaServidor(): string {
    return this.reloj().toISOString();
  }

  get ocupada(): boolean {
    return this.ocupadas > 0;
  }

  /** Los mensajes de una misma sesion se procesan de a uno, en orden de llegada. */
  ejecutar<T>(fn: () => Promise<T>): Promise<T> {
    this.ocupadas++;
    const corrida = this.cola.then(fn);
    this.cola = corrida.then(
      () => undefined,
      () => undefined,
    );
    return corrida.finally(() => {
      this.ocupadas--;
    });
  }

  /** La Sesion del orquestador de ese rol, creada a demanda sobre el mismo orquestador. */
  sesionDe(rol: string): Sesion {
    let s = this.porRol.get(rol);
    if (!s) {
      s = this.despliegue.orquestador.crearSesion(contextoDe(rol));
      this.porRol.set(rol, s);
    }
    return s;
  }

  /** Todas las Sesion creadas (para auditar los tokens guardados). */
  sesiones(): Sesion[] {
    return [...this.porRol.values()];
  }

  /** Cierra el despliegue cuando termina lo que este en curso. */
  cerrar(): Promise<void> {
    if (this.cerrada) return Promise.resolve();
    this.cerrada = true;
    return this.ejecutar(() => this.despliegue.cerrar()).catch(() => undefined);
  }
}

export interface OpcionesRegistro {
  max?: number;
  ttlMs?: number;
  reloj?: () => number;
  /** Para pruebas: alternativa a armar el despliegue completo. */
  crearSesion?: (id: string, ahora: number) => Promise<SesionWeb>;
}

export class RegistroSesiones {
  private readonly sesiones = new Map<string, SesionWeb>();
  private readonly max: number;
  private readonly ttlMs: number;
  private readonly reloj: () => number;
  private readonly fabrica: (id: string, ahora: number) => Promise<SesionWeb>;
  private temporizador: ReturnType<typeof setInterval> | undefined;

  constructor(o: OpcionesRegistro = {}) {
    this.max = o.max ?? MAX_SESIONES;
    this.ttlMs = o.ttlMs ?? VENCIMIENTO_MS;
    this.reloj = o.reloj ?? Date.now;
    this.fabrica = o.crearSesion ?? armarSesion;
    // Barrido periodico para que una sesion abandonada no retenga su ERP hasta el proximo acceso.
    this.temporizador = setInterval(() => this.barrer(), 60_000);
    this.temporizador.unref?.();
  }

  get cantidad(): number {
    return this.sesiones.size;
  }

  get vencimientoMs(): number {
    return this.ttlMs;
  }

  async crear(): Promise<SesionWeb> {
    this.barrer();
    while (this.sesiones.size >= this.max) this.desalojarLaMenosUsada();
    const id = randomBytes(24).toString('base64url');
    const s = await this.fabrica(id, this.reloj());
    this.sesiones.set(id, s);
    return s;
  }

  /** La sesion si existe y no vencio; marca el uso. */
  obtener(id: string): SesionWeb | undefined {
    const s = this.sesiones.get(id);
    if (!s) return undefined;
    if (this.reloj() - s.ultimoUso > this.ttlMs && !s.ocupada) {
      this.quitar(s);
      return undefined;
    }
    s.ultimoUso = this.reloj();
    return s;
  }

  /** Quita las sesiones inactivas mas alla del vencimiento. */
  barrer(): void {
    const corte = this.reloj() - this.ttlMs;
    for (const s of [...this.sesiones.values()]) if (s.ultimoUso < corte && !s.ocupada) this.quitar(s);
  }

  /** Cierra todas y detiene el barrido (pruebas). */
  async cerrarTodo(): Promise<void> {
    if (this.temporizador) clearInterval(this.temporizador);
    this.temporizador = undefined;
    await Promise.all([...this.sesiones.values()].map((s) => s.cerrar()));
    this.sesiones.clear();
  }

  private desalojarLaMenosUsada(): void {
    let menos: SesionWeb | undefined;
    for (const s of this.sesiones.values()) if (!menos || s.ultimoUso < menos.ultimoUso) menos = s;
    if (menos) this.quitar(menos);
  }

  private quitar(s: SesionWeb): void {
    this.sesiones.delete(s.id);
    void s.cerrar();
  }
}

/**
 * Arma una sesion de verdad: ERP sintetico propio y el proveedor de modelo que corresponda (guionado o, si esta habilitado, real).
 * Cada sesion tiene su propio despliegue: su ERP, su memoria del especialista y su registro de recomendaciones (todo en memoria del proceso).
 * `erp` permite a las pruebas partir de otros datos.
 */
export async function armarSesion(id: string, ahora: number, erp: Omit<OpcionesErp, 'reloj'> = {}): Promise<SesionWeb> {
  const proveedor = new ProveedorDeSesion(estadoModoReal().disponible ? crearProveedorReal() : undefined);
  const reloj = crearRelojDeSesion();
  // La traza usa el mismo reloj: sus horas y el vencimiento de la tarjeta cuentan la misma historia.
  const traza = new TrazaEnVivo({ reloj });
  const registroRecomendaciones = new RegistroRecomendacionesDeLaDemo(() => reloj().getTime());
  const d = await crearDespliegue({ llm: proveedor, trace: traza, erp: { ...erp, reloj }, orquestador: { validador: new ContractValidator(directorioContratos()), registroRecomendaciones } });
  const sw = new SesionWeb(id, d, proveedor, traza, ahora, reloj);
  sw.registroRecomendaciones = registroRecomendaciones;
  return sw;
}

const CLAVE = Symbol.for('agentic-erp.web.registro-de-sesiones');
type ConRegistro = typeof globalThis & { [CLAVE]?: RegistroSesiones };

/** Registro unico del proceso, colgado de globalThis para sobrevivir al HMR de `next dev`. */
export function registro(): RegistroSesiones {
  const g = globalThis as ConRegistro;
  return (g[CLAVE] ??= new RegistroSesiones());
}

/** Solo para pruebas: cierra y descarta el registro del proceso. */
export async function reiniciarRegistro(): Promise<void> {
  const g = globalThis as ConRegistro;
  await g[CLAVE]?.cerrarTodo();
  delete g[CLAVE];
}
