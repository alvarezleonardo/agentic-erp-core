import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { clonar, redactar } from './util.js';

export interface EventoTraza {
  ts: string;
  trace_id: string;
  intent_id: string;
  evento: string;
  [k: string]: unknown;
}

export interface OpcionesTrace {
  /** Carpeta de los .jsonl (uno por traza). Sin carpeta solo se guarda en memoria. */
  dir?: string;
  reloj?: () => Date;
  /** Se llama con cada evento ya redactado, después de guardarlo. Una excepción del suscriptor se atrapa: observar no puede romper el flujo. */
  alRegistrar?: (evento: EventoTraza) => void;
}

/** Reloj monótono en milisegundos (con fracción) para medir duraciones; es inyectable para que las pruebas sean deterministas. */
export type RelojMs = () => number;
export const relojMsPorDefecto: RelojMs = () => performance.now();

/** Duración entera en milisegundos, nunca negativa. */
export const duracionMs = (inicio: number, fin: number): number => Math.max(0, Math.round(fin - inicio));

/**
 * Uso del modelo en los campos de un evento. Los nombres evitan la palabra "token" a propósito: `redactar()` tapa
 * todo campo cuyo nombre la contenga, y el conteo de tokens no es un secreto. `costo_usd` es una estimación (null si no es un número).
 */
export function camposDeUso(uso: { modelo: string; tokensEntrada: number; tokensSalida: number; costoUsd: number } | undefined): Record<string, unknown> {
  if (!uso) return {};
  return { modelo: uso.modelo, entrada_tok: uso.tokensEntrada, salida_tok: uso.tokensSalida, costo_usd: Number.isFinite(uso.costoUsd) ? uso.costoUsd : null };
}

/** Acumulador de una intención (o de un tramo de ella, si hubo una aclaración) para el evento `intencion_fin`. */
export class MedicionIntencion {
  llamadasModelo = 0;
  tools = 0;
  entradaTok = 0;
  salidaTok = 0;
  private costo = 0;
  private conCosto = false;
  cerrada = false;

  constructor(readonly inicioMs: number) {}

  /** Una llamada al modelo, con o sin uso informado. */
  llamadaModelo(uso?: { tokensEntrada: number; tokensSalida: number; costoUsd: number }): void {
    this.llamadasModelo++;
    if (!uso) return;
    this.entradaTok += uso.tokensEntrada;
    this.salidaTok += uso.tokensSalida;
    if (Number.isFinite(uso.costoUsd)) {
      this.costo += uso.costoUsd;
      this.conCosto = true;
    }
  }

  /** Costo acumulado en USD, o `null` si ninguna llamada informó uno. */
  get gastoUsd(): number | null {
    return this.conCosto ? this.costo : null;
  }

  campos(): Record<string, unknown> {
    return { llamadas_modelo: this.llamadasModelo, entrada_tok: this.entradaTok, salida_tok: this.salidaTok, costo_usd: this.conCosto ? this.costo : null, tools: this.tools };
  }
}

/**
 * Traza JSONL por intención: router, agente, tools, propuestas, validaciones.
 * Todo pasa por redactar(): ningún token, credencial de confirmación ni clave de API llega al disco ni a la memoria.
 */
export class Trace {
  readonly eventos: EventoTraza[] = [];
  private dirListo = false;

  constructor(private readonly opciones: OpcionesTrace = {}) {}

  registrar(traceId: string, intentId: string, evento: string, datos: Record<string, unknown> = {}): void {
    const reloj = this.opciones.reloj ?? (() => new Date());
    const e: EventoTraza = redactar({ ts: reloj().toISOString(), trace_id: traceId, intent_id: intentId, evento, ...clonar(datos) });
    this.eventos.push(e);
    const dir = this.opciones.dir;
    if (dir) {
      try {
        if (!this.dirListo) {
          mkdirSync(dir, { recursive: true });
          this.dirListo = true;
        }
        appendFileSync(join(dir, `${traceId}.jsonl`), `${JSON.stringify(e)}\n`);
      } catch (err) {
        console.error('[trace] no se pudo escribir la traza', (err as Error).message);
      }
    }
    try {
      this.opciones.alRegistrar?.(e);
    } catch (err) {
      console.error('[trace] falló el suscriptor alRegistrar', (err as Error).message);
    }
  }

  porIntencion(intentId: string): EventoTraza[] {
    return this.eventos.filter((e) => e.intent_id === intentId);
  }

  serializado(): string {
    return this.eventos.map((e) => JSON.stringify(e)).join('\n');
  }
}

/** Vista acotada de un resultado de tool para trazas: la forma, no el contenido. */
export function resumenResultado(datos: unknown): unknown {
  if (datos && typeof datos === 'object' && !Array.isArray(datos)) {
    const o = datos as Record<string, unknown>;
    if (typeof o['codigo'] === 'string') return { codigo: o['codigo'], mensaje: o['mensaje'] };
    return { campos: Object.keys(o), ...(typeof o['proposal_id'] === 'string' ? { proposal_id: o['proposal_id'] } : {}) };
  }
  return { tipo: typeof datos };
}
