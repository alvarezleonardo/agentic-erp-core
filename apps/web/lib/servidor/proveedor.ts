import { LlmError, ScriptedProvider, type LlmProvider, type LlmRequest, type LlmResponse, type PasoGuion } from '@agentic-erp/llm';

const copia = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/**
 * Unico `LlmProvider` del orquestador de una sesion web. En modo guionado reproduce el guion del turno en curso
 * (un `ScriptedProvider` nuevo por turno, asi un guion a medio consumir no contamina el siguiente); en modo real
 * delega en el proveedor real. En los dos casos acumula todo lo que recibio y pidio el modelo para auditarlo despues.
 */
export class ProveedorDeSesion implements LlmProvider {
  /** Las peticiones que recibio el modelo en los turnos de la persona (copias profundas). */
  readonly peticiones: LlmRequest[] = [];
  /** Nombre de cada tool que el modelo pidio llamar en los turnos de la persona. */
  readonly herramientasPedidas: string[] = [];
  /** Lo mismo, pero de las rondas que arranca el servidor (el especialista). Las garantias auditan las dos listas. */
  readonly peticionesRonda: LlmRequest[] = [];
  readonly herramientasPedidasRonda: string[] = [];
  /** Llamadas al modelo hechas por turnos de la persona. Las de las rondas del especialista se cuentan aparte (`llamadasRonda`). */
  llamadas = 0;
  /** Llamadas al modelo hechas por rondas que arranca el servidor (el especialista). */
  llamadasRonda = 0;
  private turno: ScriptedProvider | undefined;
  private rondaEnCurso = false;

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

  /**
   * Corre `fn` como una ronda del servidor: sus llamadas, peticiones y herramientas pedidas se anotan aparte de las de los turnos de la
   * persona (`llamadasRonda`, `peticionesRonda`, `herramientasPedidasRonda`); las garantias auditan las dos. En modo guionado carga `guion`.
   */
  async enRonda<T>(guion: PasoGuion[] | undefined, fn: () => Promise<T>): Promise<T> {
    // El guion activo es unico: la sesion serializa los pedidos (`SesionWeb.ejecutar`); si igual llegaran dos, es un error de programacion.
    if (this.rondaEnCurso) throw new Error('Ya hay una ronda en curso en esta sesion: las rondas van de a una.');
    this.rondaEnCurso = true;
    if (guion && !this.real) this.cargarGuion(guion);
    try {
      return await fn();
    } finally {
      this.rondaEnCurso = false;
      if (guion && !this.real) this.finDeTurno();
    }
  }

  async generate(req: LlmRequest): Promise<LlmResponse> {
    const ronda = this.rondaEnCurso;
    if (ronda) this.llamadasRonda++;
    else this.llamadas++;
    (ronda ? this.peticionesRonda : this.peticiones).push(copia(req));
    const interno = this.real ?? this.turno;
    if (!interno) throw new LlmError('No hay guion cargado para este turno: el modo demo solo responde a las frases del catalogo.');
    const r = await interno.generate(req);
    for (const tc of r.toolCalls) (ronda ? this.herramientasPedidasRonda : this.herramientasPedidas).push(tc.name);
    return r;
  }
}
