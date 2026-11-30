import { LlmError, ScriptedProvider, type LlmProvider, type LlmRequest, type LlmResponse, type PasoGuion } from '@agentic-erp/llm';

const copia = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/**
 * Unico `LlmProvider` del orquestador de una sesion web. En modo guionado reproduce el guion del turno en curso
 * (un `ScriptedProvider` nuevo por turno, asi un guion a medio consumir no contamina el siguiente); en modo real
 * delega en el proveedor real. En los dos casos acumula todo lo que recibio y pidio el modelo para auditarlo despues.
 */
export class ProveedorDeSesion implements LlmProvider {
  /** Todas las peticiones que recibio el modelo en la sesion (copias profundas). */
  readonly peticiones: LlmRequest[] = [];
  /** Nombre de cada tool que el modelo pidio llamar. */
  readonly herramientasPedidas: string[] = [];
  /** Llamadas al modelo hechas en la sesion. */
  llamadas = 0;
  private turno: ScriptedProvider | undefined;

  constructor(private readonly real?: LlmProvider) {}

  get nombre(): string {
    return this.real ? `real:${this.real.nombre}` : 'guionado-por-turno';
  }

  get esReal(): boolean {
    return this.real !== undefined;
  }

  /** Carga el guion del turno que arranca, descartando lo que haya quedado sin consumir. */
  cargarGuion(pasos: PasoGuion[]): void {
    this.turno = new ScriptedProvider(pasos);
  }

  /** Cierra el turno y devuelve cuantos pasos del guion no se consumieron. */
  finDeTurno(): number {
    const sobrantes = this.turno?.pendientes ?? 0;
    this.turno = undefined;
    return sobrantes;
  }

  async generate(req: LlmRequest): Promise<LlmResponse> {
    this.llamadas++;
    this.peticiones.push(copia(req));
    const interno = this.real ?? this.turno;
    if (!interno) throw new LlmError('No hay guion cargado para este turno: el modo demo solo responde a las frases del catalogo.');
    const r = await interno.generate(req);
    for (const tc of r.toolCalls) this.herramientasPedidas.push(tc.name);
    return r;
  }
}
