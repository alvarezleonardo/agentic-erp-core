import { LlmError, type LlmMessage, type LlmProvider, type LlmRequest, type LlmResponse, type LlmToolCall, type Obj } from './LlmProvider.js';
import { costoUsd, precioDe, preciosDeEntorno, type PrecioModelo } from './presupuesto.js';

type Fetch = typeof fetch;

export interface OpcionesOpenAiCompatible {
  /** Por ejemplo https://api.example.com/v1 (sin la barra final). */
  baseUrl: string;
  apiKey: string;
  modelo: string;
  precios?: Record<string, PrecioModelo>;
  timeoutMs?: number;
  /** Inyectable para pruebas. */
  fetchImpl?: Fetch;
}

/**
 * Adaptador de ejemplo para cualquier endpoint compatible con `/chat/completions` con tool calling.
 * No trae claves: salen de las variables de entorno (ver `desdeEntorno`). Es una referencia, no un SDK:
 * cada despliegue puede reemplazarlo implementando `LlmProvider`.
 */
export class OpenAiCompatibleProvider implements LlmProvider {
  readonly nombre: string;
  private readonly fetchImpl: Fetch;
  private readonly precios: Record<string, PrecioModelo>;

  constructor(private readonly o: OpcionesOpenAiCompatible) {
    this.nombre = `openai-compatible:${o.modelo}`;
    this.fetchImpl = o.fetchImpl ?? fetch;
    this.precios = { ...preciosDeEntorno(), ...(o.precios ?? {}) };
  }

  /** Lee LLM_BASE_URL, LLM_API_KEY y LLM_MODEL. Falla con un mensaje claro si falta alguna. */
  static desdeEntorno(env: Record<string, string | undefined> = process.env, extra: Partial<OpcionesOpenAiCompatible> = {}): OpenAiCompatibleProvider {
    const faltan = ['LLM_BASE_URL', 'LLM_API_KEY', 'LLM_MODEL'].filter((k) => !env[k]);
    if (faltan.length) throw new LlmError(`Faltan variables de entorno: ${faltan.join(', ')} (ver .env.example)`, undefined, 'LLM_NO_DISPONIBLE');
    return new OpenAiCompatibleProvider({ baseUrl: env['LLM_BASE_URL']!, apiKey: env['LLM_API_KEY']!, modelo: env['LLM_MODEL']!, ...extra });
  }

  async generate(req: LlmRequest): Promise<LlmResponse> {
    const cuerpo: Obj = {
      model: this.o.modelo,
      messages: [{ role: 'system', content: req.system }, ...req.messages.flatMap(aMensajes)],
      tools: req.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } })),
      tool_choice: req.toolMode === 'any' ? 'required' : 'auto',
    };
    // El timeout propio y la señal de la persona se combinan; si la que cortó fue la de la persona, no es una falla del modelo.
    const senal = req.senal ? AbortSignal.any([req.senal, AbortSignal.timeout(this.o.timeoutMs ?? 60_000)]) : AbortSignal.timeout(this.o.timeoutMs ?? 60_000);
    const cancelada = (e: unknown): LlmError => new LlmError('Llamada al modelo cancelada', e, 'LLM_CANCELADO');
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.o.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${this.o.apiKey}` },
        body: JSON.stringify(cuerpo),
        signal: senal,
      });
    } catch (e) {
      if (req.senal?.aborted) throw cancelada(e);
      throw new LlmError('No se pudo contactar al modelo', e, 'LLM_NO_DISPONIBLE', { reintentable: true });
    }
    if (!res.ok) {
      const detalle = await res.text().catch(() => '');
      throw new LlmError(`El modelo respondió ${res.status}`, detalle, 'LLM_NO_DISPONIBLE', { reintentable: statusReintentable(res.status), status: res.status });
    }
    let json: {
      choices?: { message?: { content?: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[] } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    try {
      json = (await res.json()) as typeof json;
    } catch (e) {
      if (req.senal?.aborted) throw cancelada(e);
      // Cuerpo ilegible con status ok: lo típico es una conexión cortada a mitad de la respuesta, que repetir suele arreglar.
      throw new LlmError('No se pudo leer la respuesta del modelo', e, 'LLM_NO_DISPONIBLE', { reintentable: true, status: res.status });
    }
    const msg = json.choices?.[0]?.message;
    // JSON válido pero sin mensaje: el endpoint respondió algo bien formado y inútil; repetir da lo mismo, no se reintenta.
    if (!msg) throw new LlmError('Respuesta del modelo sin mensaje', json, 'LLM_NO_DISPONIBLE', { status: res.status });
    const toolCalls: LlmToolCall[] = (msg.tool_calls ?? []).map((c) => ({ id: c.id, name: c.function.name, args: parsearArgs(c.function.arguments) }));
    const entrada = json.usage?.prompt_tokens ?? 0;
    const salida = json.usage?.completion_tokens ?? 0;
    return {
      ...(msg.content ? { text: msg.content } : {}),
      toolCalls,
      uso: { modelo: this.o.modelo, tokensEntrada: entrada, tokensSalida: salida, costoUsd: costoUsd(precioDe(this.o.modelo, this.precios), entrada, salida) },
    };
  }
}

/** Reintentable: tiempo agotado del servidor (408), límite de tasa (429) y fallas del servidor (5xx). El resto de los 4xx es un error del pedido o de la clave: repetir no lo arregla. */
export const statusReintentable = (status: number): boolean => status === 408 || status === 429 || status >= 500;

function parsearArgs(crudo: string): Obj {
  try {
    const v: unknown = JSON.parse(crudo || '{}');
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Obj) : {};
  } catch {
    return {};
  }
}

function aMensajes(m: LlmMessage): Obj[] {
  if (m.role === 'user') return [{ role: 'user', content: m.text }];
  if (m.role === 'assistant') {
    return [
      {
        role: 'assistant',
        content: m.text ?? null,
        ...(m.toolCalls.length ? { tool_calls: m.toolCalls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } })) } : {}),
      },
    ];
  }
  return m.results.map((r) => ({ role: 'tool', tool_call_id: r.callId, content: JSON.stringify(r.result) }));
}
