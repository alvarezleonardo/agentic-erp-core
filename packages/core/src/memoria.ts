import type { Obj } from './util.js';

const SIN_ID = new Set(['proposal_id', 'source_id', 'confirmation_token']);

/** Memoria de una intención: se comparte entre los agentes del plan y se descarta al cerrarla. Guarda ids, nunca montos. */
export class MemoriaIntencion {
  readonly entidades = new Map<string, string>();
  readonly completados: string[] = [];

  /** Toma los ids (`id`, `*_id`) escalares de primer nivel de un resultado de tool. */
  absorber(salida: Obj): void {
    for (const [k, v] of Object.entries(salida)) {
      if ((k === 'id' || k.endsWith('_id')) && !SIN_ID.has(k) && typeof v === 'string') this.entidades.set(k, v);
    }
  }

  texto(): string {
    if (this.entidades.size === 0) return 'sin datos todavía';
    return [...this.entidades].map(([k, v]) => `${k}=${v}`).join('; ');
  }
}

export interface IntencionPrevia {
  texto: string;
  dominios: string[];
  /** Entidad sobre la que se estaba trabajando (por ejemplo un proveedor o un insumo). */
  foco?: { tipo: string; id: string };
}

/**
 * Qué pasó con una propuesta, desde lo que sabe el orquestador. `rechazada` es un cierre definitivo del servidor;
 * `abandonada` es una propuesta que nadie aplicó ni canceló a propósito (llegó otra intención o la pantalla la retiró por
 * `superseded` o `timeout`). Ninguno se aplicó salvo `confirmada`.
 */
export type DesenlacePropuesta = 'confirmada' | 'cancelada' | 'vencida' | 'rechazada' | 'abandonada';

export interface DesenlaceAnotado {
  proposalId: string;
  tool: string;
  desenlace: DesenlacePropuesta;
}

const DESENLACES: ReadonlySet<string> = new Set<DesenlacePropuesta>(['confirmada', 'cancelada', 'vencida', 'rechazada', 'abandonada']);
/** Lo que entra al texto del modelo es solo tool, id y desenlace; un id o una tool con espacios u otros signos no se anota. */
const IDENTIFICADOR = /^[A-Za-z0-9_.:-]{1,80}$/;
/** True si el valor es un texto con la forma de un identificador (sin espacios ni signos): lo único que puede entrar a un prompt desde una memoria. */
export const esIdentificador = (v: unknown): v is string => typeof v === 'string' && IDENTIFICADOR.test(v);
const esDesenlace = (d: unknown): d is DesenlaceAnotado =>
  typeof d === 'object' && d !== null && typeof (d as DesenlaceAnotado).proposalId === 'string' && IDENTIFICADOR.test((d as DesenlaceAnotado).proposalId) && typeof (d as DesenlaceAnotado).tool === 'string' && IDENTIFICADOR.test((d as DesenlaceAnotado).tool) && DESENLACES.has((d as DesenlaceAnotado).desenlace);

export interface EstadoMemoriaSesion {
  foco?: { tipo: string; id: string };
  ultimas: IntencionPrevia[];
  /** Opcional: una foto anterior a este campo se restaura igual, sin desenlaces. */
  desenlaces?: DesenlaceAnotado[];
}

/**
 * Memoria corta de la sesión: foco, últimas intenciones y desenlace de las últimas propuestas (ventanas de 5). Sirve para
 * "y a ese proveedor pedile más" y para "¿quedó hecho lo anterior?". Del desenlace guarda solo tool, id y estado: nunca
 * montos, motivos, usuarios ni tokens.
 */
export class MemoriaSesion {
  foco: { tipo: string; id: string } | undefined;
  readonly ultimas: IntencionPrevia[] = [];
  readonly desenlaces: DesenlaceAnotado[] = [];

  /** Anota (o actualiza, sin duplicar) qué pasó con una propuesta. Ignora un id o una tool con forma rara. */
  anotarDesenlace(d: DesenlaceAnotado): void {
    if (!esDesenlace(d)) return;
    const i = this.desenlaces.findIndex((x) => x.proposalId === d.proposalId);
    if (i >= 0) this.desenlaces.splice(i, 1);
    this.desenlaces.push({ proposalId: d.proposalId, tool: d.tool, desenlace: d.desenlace });
    if (this.desenlaces.length > 5) this.desenlaces.shift();
  }

  recordar(i: IntencionPrevia): void {
    this.ultimas.push(i);
    if (this.ultimas.length > 5) this.ultimas.shift();
    if (i.foco) this.foco = i.foco;
  }

  exportar(): EstadoMemoriaSesion {
    return structuredClone({ ultimas: this.ultimas, ...(this.foco ? { foco: this.foco } : {}), ...(this.desenlaces.length ? { desenlaces: this.desenlaces } : {}) });
  }

  static restaurar(e: EstadoMemoriaSesion): MemoriaSesion {
    const m = new MemoriaSesion();
    m.foco = e.foco ? { ...e.foco } : undefined;
    m.ultimas.push(...structuredClone(e.ultimas).slice(-5));
    for (const d of Array.isArray(e.desenlaces) ? e.desenlaces.slice(-5) : []) m.anotarDesenlace(d);
    return m;
  }

  texto(): string {
    const foco = this.foco ? `En foco: ${this.foco.tipo} ${this.foco.id}.` : 'Sin foco.';
    const prev = this.ultimas.length ? ` Intenciones previas: ${this.ultimas.map((u) => `"${u.texto}" (${u.dominios.join('+') || 'sin clasificar'})`).join('; ')}.` : '';
    const props = this.desenlaces.length ? ` Propuestas recientes: ${this.desenlaces.map((d) => `${d.tool} ${d.proposalId} ${d.desenlace}`).join('; ')}.` : '';
    return foco + prev + props;
  }
}
