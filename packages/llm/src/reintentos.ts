import { LlmError, type LlmProvider, type LlmRequest, type LlmResponse } from './LlmProvider.js';

/** Backoff exponencial con tope. Lo comparten el proveedor de LLM y los reintentos de tools del núcleo. */
export interface PoliticaEspera {
  /** Espera antes del primer reintento. */
  intervaloInicialMs: number;
  /** Cuánto crece la espera en cada reintento. */
  factor: number;
  intervaloMaximoMs: number;
  /** Reparte la espera entre la mitad y el total de lo calculado, para que varios clientes no reintenten a la vez. */
  jitter: boolean;
}

export const POLITICA_ESPERA: PoliticaEspera = { intervaloInicialMs: 500, factor: 2, intervaloMaximoMs: 8000, jitter: true };

/** Espera en ms antes del reintento número `reintento` (1 = el primero). `azar` devuelve un número en [0, 1). */
export function calcularEsperaMs(reintento: number, p: PoliticaEspera = POLITICA_ESPERA, azar: () => number = Math.random): number {
  const base = Math.min(p.intervaloMaximoMs, p.intervaloInicialMs * p.factor ** (reintento - 1));
  return Math.round(p.jitter ? base * (0.5 + 0.5 * azar()) : base);
}

/** Espera real; con señal, se corta apenas se aborta (quien llama revisa la señal al volver). */
export function esperarMs(ms: number, senal?: AbortSignal): Promise<void> {
  return new Promise((resolver) => {
    if (senal?.aborted) return resolver();
    const alAbortar = (): void => {
      clearTimeout(timer);
      resolver();
    };
    const timer = setTimeout(() => {
      senal?.removeEventListener('abort', alAbortar);
      resolver();
    }, ms);
    senal?.addEventListener('abort', alAbortar, { once: true });
  });
}

export interface InfoReintento {
  /** Número del intento que acaba de fallar (1 = el primero). */
  intento: number;
  esperaMs: number;
  error: LlmError;
  etiqueta: string;
}

export interface OpcionesReintentos extends Partial<PoliticaEspera> {
  /** Intentos en total, el primero incluido. */
  maxIntentos?: number;
  /** Inyectable para pruebas: por defecto espera de verdad. */
  esperar?: (ms: number, senal?: AbortSignal) => Promise<void>;
  /** Inyectable para pruebas: por defecto `Math.random`. */
  azar?: () => number;
  alReintentar?: (info: InfoReintento) => void;
}

/**
 * Reintenta las fallas pasajeras del proveedor (`LlmError.reintentable`) con backoff exponencial. Cualquier otro
 * error sale tal cual, y al agotar los intentos se relanza el último. Si la señal de la request ya está abortada
 * no se reintenta.
 *
 * Orden recomendado con el tope de gasto: `new ProveedorConPresupuesto(new ProveedorConReintentos(real), uso)`.
 * Así el presupuesto se verifica una vez por llamada lógica (no una por intento) y el uso se registra una vez, con la
 * respuesta que sí llegó: los intentos fallidos no traen `uso`, y `ProveedorConPresupuesto` solo anota el de la respuesta final.
 */
export class ProveedorConReintentos implements LlmProvider {
  private readonly maxIntentos: number;
  private readonly politica: PoliticaEspera;
  private readonly esperar: (ms: number, senal?: AbortSignal) => Promise<void>;
  private readonly azar: () => number;

  constructor(
    private readonly interno: LlmProvider,
    private readonly o: OpcionesReintentos = {},
  ) {
    this.maxIntentos = Math.max(1, o.maxIntentos ?? 3);
    this.politica = {
      intervaloInicialMs: o.intervaloInicialMs ?? POLITICA_ESPERA.intervaloInicialMs,
      factor: o.factor ?? POLITICA_ESPERA.factor,
      intervaloMaximoMs: o.intervaloMaximoMs ?? POLITICA_ESPERA.intervaloMaximoMs,
      jitter: o.jitter ?? POLITICA_ESPERA.jitter,
    };
    this.esperar = o.esperar ?? esperarMs;
    this.azar = o.azar ?? Math.random;
  }

  get nombre(): string {
    return `${this.interno.nombre}+reintentos`;
  }

  async generate(req: LlmRequest): Promise<LlmResponse> {
    for (let intento = 1; ; intento++) {
      try {
        return await this.interno.generate(req);
      } catch (e) {
        if (!(e instanceof LlmError) || !e.reintentable || intento >= this.maxIntentos || req.senal?.aborted) throw e;
        const esperaMs = calcularEsperaMs(intento, this.politica, this.azar);
        this.o.alReintentar?.({ intento, esperaMs, error: e, etiqueta: req.etiqueta });
        await this.esperar(esperaMs, req.senal);
        // Se canceló durante la espera: se sale con el último error en vez de pegarle de nuevo al modelo.
        if (req.senal?.aborted) throw e;
      }
    }
  }
}
