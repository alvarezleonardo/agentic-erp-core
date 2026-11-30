/** Tope por defecto: sesiones nuevas que una misma IP puede crear en la ventana. */
export const MAX_SESIONES_POR_IP = 20;
export const VENTANA_IP_MS = 10 * 60_000;
/** Cuantas IP distintas se recuerdan como maximo (la memoria del limitador nunca crece sin tope). */
export const MAX_IPS_RECORDADAS = 5_000;

export interface OpcionesLimite {
  max?: number;
  ventanaMs?: number;
  maxIps?: number;
  reloj?: () => number;
}

export type Veredicto = { permitido: true } | { permitido: false; reintentarEnMs: number };

/**
 * Limite basico de abuso, en memoria de la instancia: ventana deslizante de `max` creaciones por clave (la IP) en
 * `ventanaMs`. Sin dependencias ni servicios externos; con varias instancias cada una cuenta por su lado.
 */
export class LimitePorIp {
  private readonly max: number;
  private readonly ventanaMs: number;
  private readonly maxIps: number;
  private readonly reloj: () => number;
  private readonly marcas = new Map<string, number[]>();

  constructor(o: OpcionesLimite = {}) {
    this.max = o.max ?? MAX_SESIONES_POR_IP;
    this.ventanaMs = o.ventanaMs ?? VENTANA_IP_MS;
    this.maxIps = o.maxIps ?? MAX_IPS_RECORDADAS;
    this.reloj = o.reloj ?? Date.now;
  }

  /** Registra un intento de la clave y dice si pasa. Un intento rechazado no consume cupo. */
  intentar(clave: string): Veredicto {
    const ahora = this.reloj();
    const corte = ahora - this.ventanaMs;
    const vigentes = (this.marcas.get(clave) ?? []).filter((t) => t > corte);
    if (vigentes.length >= this.max) {
      this.marcas.set(clave, vigentes);
      return { permitido: false, reintentarEnMs: Math.max(1, vigentes[0]! + this.ventanaMs - ahora) };
    }
    vigentes.push(ahora);
    // Se reinserta para que el orden del Map sea de menos a mas reciente.
    this.marcas.delete(clave);
    this.marcas.set(clave, vigentes);
    this.podar(corte);
    return { permitido: true };
  }

  get claves(): number {
    return this.marcas.size;
  }

  private podar(corte: number): void {
    if (this.marcas.size <= this.maxIps) return;
    for (const [clave, ts] of this.marcas) {
      if (ts.every((t) => t <= corte)) this.marcas.delete(clave);
    }
    // Si sigue pasado el tope (todas vigentes), se descartan las menos recientes.
    for (const clave of this.marcas.keys()) {
      if (this.marcas.size <= this.maxIps) break;
      this.marcas.delete(clave);
    }
  }
}

/**
 * IP del pedido. Detras de Vercel, `x-forwarded-for` lo escribe la plataforma (el primer valor es el cliente); en
 * local no hay proxy y todo cae en la misma clave, que es lo esperable para una sola persona.
 */
export function ipDe(req: Request): string {
  const reenviada = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return reenviada || req.headers.get('x-real-ip')?.trim() || 'desconocida';
}

const CLAVE = Symbol.for('agentic-erp.web.limite-por-ip');
type ConLimite = typeof globalThis & { [CLAVE]?: LimitePorIp };

const entero = (v: string | undefined): number | undefined => {
  const n = Number(v);
  return v && Number.isInteger(n) && n > 0 ? n : undefined;
};

/** Limitador unico del proceso. `AGENTIC_WEB_MAX_SESIONES_IP` (opcional) ajusta el tope; sin ella rige el valor por defecto. */
export function limitePorIp(): LimitePorIp {
  const g = globalThis as ConLimite;
  return (g[CLAVE] ??= new LimitePorIp({ max: entero(process.env['AGENTIC_WEB_MAX_SESIONES_IP']) }));
}

/** Solo para pruebas. */
export function reiniciarLimite(): void {
  delete (globalThis as ConLimite)[CLAVE];
}
