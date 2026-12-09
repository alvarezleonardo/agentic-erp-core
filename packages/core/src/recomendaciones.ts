import { clonar, type Obj } from './util.js';

/** Cuánto vive una recomendación en el registro si el despliegue no pide otra cosa: un día. Es independiente del TTL de 15 minutos de `ProposalStore`. */
export const VIGENCIA_RECOMENDACION_MS = 24 * 3_600_000;
/** Tope de recomendaciones que guarda el registro en memoria: pasado el tope se olvida la más vieja. */
export const MAX_RECOMENDACIONES_REGISTRADAS = 500;

/**
 * Estado de una recomendación en el registro. `en_curso` es el instante en que una persona la aceptó y el servidor está preparando la
 * operación: impide que dos personas la acepten a la vez. `aceptada` y `descartada` son definitivos: no se vuelve a accionar.
 */
export type EstadoRecomendacion = 'pendiente' | 'en_curso' | 'aceptada' | 'descartada';

/** A dónde lleva "Aceptar". Lo arma el servidor MCP con datos propios; nunca llega a la pantalla ni al modelo. */
export interface DestinoRecomendacion {
  /** Un `preparar_*` o una lectura; nunca un `confirmar_*`. */
  tool: string;
  args: Obj;
}

/** Lo que el servidor guarda de una recomendación emitida. Sin tokens, sin texto del modelo. */
export interface RecomendacionRegistrada {
  /** `recomendacion_id` de la lectura. */
  id: string;
  tenant: string;
  /** Especialista que la emitió (de la lectura). */
  especialista: string;
  /** Código de la situación (de la lectura). */
  situacion: string;
  prioridad: string;
  /** Intención y traza de la corrida que la mostró (una ronda o un turno). */
  intentId: string;
  traceId: string;
  /** Momento de emisión, en ms del reloj del orquestador. */
  emitidaEn: number;
  estado: EstadoRecomendacion;
  /** Ausente si la recomendación solo aconseja (sin acción) o si el destino no pasó la validación. */
  destino?: DestinoRecomendacion;
}

export type ResultadoTransicion = { ok: true; recomendacion: RecomendacionRegistrada } | { ok: false; motivo: 'desconocida' } | { ok: false; motivo: 'estado'; estado: EstadoRecomendacion };

/**
 * Dónde vive el destino de las recomendaciones emitidas. Es un puerto: la implementación por defecto es en memoria del proceso del
 * orquestador (`RegistroRecomendacionesMemoria`); un despliegue con varias instancias pone el suyo (base compartida). Todo está
 * acotado por `tenant`: una persona de otro tenant nunca encuentra la recomendación. `transicionar` tiene que ser atómica (es lo que
 * impide aceptar dos veces).
 */
export interface RegistroRecomendaciones {
  /** Registra una recomendación recién emitida. Devuelve false, sin pisar nada, si ya había una con ese `(tenant, id)`. */
  registrar(r: RecomendacionRegistrada): Promise<boolean>;
  /** La recomendación vigente, o `undefined` si no existe, es de otro tenant o venció. */
  obtener(tenant: string, id: string): Promise<RecomendacionRegistrada | undefined>;
  /** Cambia el estado solo si el actual es uno de `desde`. */
  transicionar(tenant: string, id: string, desde: readonly EstadoRecomendacion[], hacia: EstadoRecomendacion): Promise<ResultadoTransicion>;
}

/**
 * Registro en memoria. No entra en la foto de la sesión (`EstadoSesion`): una recomendación es del tenant, no de una sesión (la emite una
 * ronda en una sesión y la acepta una persona en otra), y su vida es de horas o días, no de minutos. Si el proceso se reinicia se pierden:
 * la persona recibe el aviso de siempre ("no encuentro esa recomendación") y la próxima ronda la vuelve a generar si la situación sigue.
 */
export class RegistroRecomendacionesMemoria implements RegistroRecomendaciones {
  private readonly datos = new Map<string, RecomendacionRegistrada>();

  constructor(
    private readonly reloj: () => number = Date.now,
    private readonly vigenciaMs: number = VIGENCIA_RECOMENDACION_MS,
  ) {
    if (!(vigenciaMs > 0) || !Number.isFinite(vigenciaMs)) throw new RangeError('La vigencia de las recomendaciones tiene que ser un número de milisegundos mayor que cero');
  }

  private clave = (tenant: string, id: string): string => `${tenant}\u0000${id}`;

  private vigente(tenant: string, id: string): RecomendacionRegistrada | undefined {
    const k = this.clave(tenant, id);
    const r = this.datos.get(k);
    if (!r) return undefined;
    if (this.reloj() - r.emitidaEn > this.vigenciaMs) {
      this.datos.delete(k);
      return undefined;
    }
    return r;
  }

  async registrar(r: RecomendacionRegistrada): Promise<boolean> {
    if (this.vigente(r.tenant, r.id)) return false;
    const corte = this.reloj() - this.vigenciaMs;
    for (const [k, x] of this.datos) if (x.emitidaEn < corte) this.datos.delete(k);
    this.datos.set(this.clave(r.tenant, r.id), clonar(r));
    if (this.datos.size > MAX_RECOMENDACIONES_REGISTRADAS) {
      const masVieja = this.datos.keys().next();
      if (!masVieja.done) this.datos.delete(masVieja.value);
    }
    return true;
  }

  async obtener(tenant: string, id: string): Promise<RecomendacionRegistrada | undefined> {
    const r = this.vigente(tenant, id);
    return r ? clonar(r) : undefined;
  }

  async transicionar(tenant: string, id: string, desde: readonly EstadoRecomendacion[], hacia: EstadoRecomendacion): Promise<ResultadoTransicion> {
    const r = this.vigente(tenant, id);
    if (!r) return { ok: false, motivo: 'desconocida' };
    if (!desde.includes(r.estado)) return { ok: false, motivo: 'estado', estado: r.estado };
    r.estado = hacia;
    return { ok: true, recomendacion: clonar(r) };
  }
}

/** Lo que el despliegue se entera de una recomendación (ganchos `alRecomendacion` de `OpcionesOrquestador`). Sin tool args, texto ni montos. */
export interface EventoRecomendacion {
  tipo: 'emitida' | 'aceptada' | 'descartada';
  recomendacionId: string;
  tenant: string;
  especialista: string;
  situacion: string;
  prioridad: string;
  /** Nombre de la tool a la que lleva la acción, si tiene una. */
  tool?: string;
  intentId: string;
  /** ISO, del reloj del orquestador. */
  ocurridaEn: string;
}
