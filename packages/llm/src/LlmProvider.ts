/** Interfaz propia de acceso al modelo: los agentes no conocen al proveedor (ADR-002). */

export type Obj = Record<string, unknown>;

export interface LlmToolDeclaration {
  name: string;
  description: string;
  /** JSON Schema (objeto) de los parámetros que ve el modelo. */
  parameters: Obj;
}

export interface LlmToolCall {
  id: string;
  name: string;
  args: Obj;
}

export interface LlmToolResult {
  callId: string;
  name: string;
  /** Resultado ya saneado (sin tokens ni credencial). */
  result: unknown;
}

export type LlmMessage =
  | { role: 'user'; text: string }
  | { role: 'assistant'; text?: string; toolCalls: LlmToolCall[]; /** Contenido nativo del proveedor, se reenvía tal cual. */ raw?: unknown }
  | { role: 'tool'; results: LlmToolResult[] };

export interface LlmRequest {
  system: string;
  messages: LlmMessage[];
  tools: LlmToolDeclaration[];
  /** 'any' obliga a responder con una llamada a función. */
  toolMode: 'auto' | 'any';
  /** Quién llama ('router', 'agente:ventas'): sirve para trazas y guiones de prueba. */
  etiqueta: string;
  /** La persona canceló: el proveedor que la soporte corta la llamada de red y lanza `LLM_CANCELADO`. */
  senal?: AbortSignal;
}

/** Lo que costó una llamada (estimado con la tabla de precios). Solo lo informan los proveedores que cobran. */
export interface UsoRespuesta {
  modelo: string;
  tokensEntrada: number;
  tokensSalida: number;
  costoUsd: number;
}

export interface LlmResponse {
  text?: string;
  toolCalls: LlmToolCall[];
  raw?: unknown;
  uso?: UsoRespuesta;
}

export interface LlmProvider {
  readonly nombre: string;
  generate(req: LlmRequest): Promise<LlmResponse>;
}

export type CodigoLlm = 'PRESUPUESTO_AGOTADO' | 'LLM_NO_DISPONIBLE' | 'LLM_CANCELADO';

export interface OpcionesLlmError {
  /** Repetir la misma llamada puede funcionar (red, tiempo agotado, 408, 429, 5xx). Por defecto `false`. */
  reintentable?: boolean;
  /** Estado HTTP, si el fallo vino de una respuesta. */
  status?: number;
}

export class LlmError extends Error {
  readonly reintentable: boolean;
  readonly status?: number;

  constructor(
    mensaje: string,
    readonly causa?: unknown,
    readonly codigo?: CodigoLlm,
    opciones: OpcionesLlmError = {},
  ) {
    super(mensaje);
    this.name = 'LlmError';
    // Presupuesto agotado y cancelación nunca se reintentan, pase lo que pase.
    this.reintentable = codigo === 'PRESUPUESTO_AGOTADO' || codigo === 'LLM_CANCELADO' ? false : (opciones.reintentable ?? false);
    if (opciones.status !== undefined) this.status = opciones.status;
  }
}
