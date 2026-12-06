import { createHash } from 'node:crypto';
import type { EventoTraza } from './trace.js';

/**
 * Exportador de trazas OTLP/HTTP (JSON) escrito a mano, sin dependencias: convierte los eventos de `Trace` en spans y los manda
 * a cualquier colector o backend que reciba OTLP. Los nombres de atributos `gen_ai.*` siguen las convenciones semánticas de
 * OpenTelemetry para GenAI, que a la fecha están en estado "Development": pueden cambiar.
 * `gen_ai.provider.name` (requerido por la spec en spans de inferencia) no se emite: los eventos no llevan el proveedor.
 *
 * Qué NO sale nunca: argumentos de tools, textos de la persona (salvo `incluirTexto`), motivos de step-up, mensajes de error ni valores
 * de resultados. Solo nombres, ids, códigos, conteos y duraciones. Los eventos ya vienen redactados; acá no se agrega nada de otra fuente.
 */

type ValorOtlp = { stringValue: string } | { intValue: string } | { doubleValue: number } | { boolValue: boolean } | { arrayValue: { values: { stringValue: string }[] } };
export interface AtributoOtlp {
  key: string;
  value: ValorOtlp;
}
export interface SpanOtlp {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  /** 1 INTERNAL, 3 CLIENT. */
  kind: number;
  startTimeUnixNano: string;
  endTimeUnixNano: string;
  attributes: AtributoOtlp[];
  /** Solo si falló: code 2 (ERROR). Sin mensaje a propósito. */
  status?: { code: number };
}
export interface CuerpoOtlp {
  resourceSpans: { resource: { attributes: AtributoOtlp[] }; scopeSpans: { scope: { name: string }; spans: SpanOtlp[] }[] }[];
}

export interface OpcionesOtlp {
  /** `service.name` del recurso. Por defecto `agentic-erp`. */
  servicio?: string;
  /** Suma el texto de la intención al span raíz (atributo `agentic_erp.texto`) y nada más. Por defecto false. */
  incluirTexto?: boolean;
  /** Posición del primer evento dentro de su traza, si ya se exportó una parte: mantiene únicos y estables los ids de los spans. */
  indiceInicial?: number;
}

const INTERNAL = 1;
const CLIENT = 3;
const ERROR = 2;

const sha = (...partes: (string | number)[]): string => createHash('sha256').update(partes.join('|')).digest('hex');
const idTraza = (traceId: string): string => sha('trace', traceId).slice(0, 32);
const idSpan = (traceId: string, intentId: string, tipo: string, indice: number): string => sha('span', traceId, intentId, tipo, indice).slice(0, 16);

const str = (k: string, v: unknown): AtributoOtlp[] => (typeof v === 'string' && v !== '' ? [{ key: k, value: { stringValue: v } }] : []);
const num = (k: string, v: unknown): AtributoOtlp[] =>
  typeof v === 'number' && Number.isFinite(v) ? [{ key: k, value: Number.isInteger(v) ? { intValue: String(v) } : { doubleValue: v } }] : [];
const bool = (k: string, v: unknown): AtributoOtlp[] => (typeof v === 'boolean' ? [{ key: k, value: { boolValue: v } }] : []);
const lista = (k: string, v: unknown): AtributoOtlp[] =>
  Array.isArray(v) && v.every((x) => typeof x === 'string') ? [{ key: k, value: { arrayValue: { values: v.map((x) => ({ stringValue: x })) } } }] : [];

/** Instante en nanosegundos (string, como pide OTLP/JSON para enteros de 64 bits). `ts` tiene resolución de milisegundos. */
const nano = (ms: number): string => (BigInt(Math.round(ms)) * 1_000_000n).toString();

interface Ev {
  e: EventoTraza;
  i: number;
}

const dur = (e: EventoTraza): number | undefined => (typeof e['duracion_ms'] === 'number' && Number.isFinite(e['duracion_ms']) ? Math.max(0, e['duracion_ms']) : undefined);
const codigoDe = (e: EventoTraza): string | undefined => {
  const r = e['resultado'];
  const c = e['codigo'] ?? (r && typeof r === 'object' ? (r as Record<string, unknown>)['codigo'] : undefined);
  return typeof c === 'string' ? c : undefined;
};

/** Atributos de uso del modelo (convención GenAI) a partir de los campos del evento. */
const usoGenAi = (e: EventoTraza): AtributoOtlp[] => [...str('gen_ai.request.model', e['modelo']), ...num('gen_ai.usage.input_tokens', e['entrada_tok']), ...num('gen_ai.usage.output_tokens', e['salida_tok']), ...num('agentic_erp.costo_usd', e['costo_usd'])];

/**
 * Convierte eventos de `Trace` (de una o varias intenciones) al cuerpo JSON de OTLP/HTTP para trazas.
 * Un span raíz por cada `intencion_fin` (la intención o su tramo tras una aclaración), con spans hijos por llamada al modelo, tool,
 * router y confirmación. El inicio de cada span es el `ts` del evento de cierre menos su `duracion_ms`. Los ids se derivan con sha256
 * de los ids propios y la posición del evento, así reexportar da los mismos. Los eventos de confirmación que llegan después del
 * `intencion_fin` salen como spans sin padre dentro de la misma traza.
 */
export function trazaAOtlp(eventos: readonly EventoTraza[], opciones: OpcionesOtlp = {}): CuerpoOtlp {
  const base = opciones.indiceInicial ?? 0;
  const evs: Ev[] = eventos.map((e, k) => ({ e, i: base + k }));
  const clave = (e: EventoTraza): string => `${e.trace_id}|${e.intent_id}`;
  const fines = evs.filter((x) => x.e.evento === 'intencion_fin');
  const ms = (e: EventoTraza): number => Date.parse(e.ts);
  const spans: SpanOtlp[] = [];

  const raizDe = (x: Ev): Ev | undefined => fines.find((f) => clave(f.e) === clave(x.e) && f.i >= x.i);
  const idRaiz = (f: Ev): string => idSpan(String(f.e.trace_id), String(f.e.intent_id), 'raiz', f.i);

  const hijo = (x: Ev, tipo: string, nombre: string, kind: number, atributos: AtributoOtlp[], error: boolean): void => {
    const d = dur(x.e);
    if (d === undefined || Number.isNaN(ms(x.e))) return;
    const fin = ms(x.e);
    const raiz = raizDe(x);
    const trace = String(x.e.trace_id);
    spans.push({
      traceId: idTraza(trace),
      spanId: idSpan(trace, String(x.e.intent_id), tipo, x.i),
      ...(raiz ? { parentSpanId: idRaiz(raiz) } : {}),
      name: nombre,
      kind,
      startTimeUnixNano: nano(fin - d),
      endTimeUnixNano: nano(fin),
      attributes: atributos,
      ...(error ? { status: { code: ERROR } } : {}),
    });
  };

  /** Último evento anterior a `x` (de la misma intención) que cumple el predicado, sin pasar de `corte`. */
  const previo = (x: Ev, pred: (e: EventoTraza) => boolean, corte?: (e: EventoTraza) => boolean): EventoTraza | undefined => {
    for (let k = evs.indexOf(x) - 1; k >= 0; k--) {
      const e = (evs[k] as Ev).e;
      if (clave(e) !== clave(x.e)) continue;
      if (pred(e)) return e;
      if (corte?.(e)) return undefined;
    }
    return undefined;
  };

  for (const x of evs) {
    const e = x.e;
    const agente = str('agentic_erp.agente', e['agente']);
    switch (e.evento) {
      case 'llm_respuesta':
      case 'llm_error': {
        const falla = e.evento === 'llm_error';
        const modelo = typeof e['modelo'] === 'string' ? e['modelo'] : undefined;
        hijo(x, 'llm', modelo ? `chat ${modelo}` : 'chat', CLIENT, [...str('gen_ai.operation.name', 'chat'), ...usoGenAi(e), ...agente, ...num('agentic_erp.paso', e['paso']), ...(falla ? str('error.type', typeof e['codigo'] === 'string' ? e['codigo'] : '_OTHER') : [])], falla);
        break;
      }
      case 'router': {
        const modelo = typeof e['modelo'] === 'string';
        hijo(x, 'router', modelo ? `chat ${String(e['modelo'])}` : 'router', modelo ? CLIENT : INTERNAL, [...(modelo ? str('gen_ai.operation.name', 'chat') : []), ...usoGenAi(e), ...str('agentic_erp.origen_router', e['origen']), ...lista('agentic_erp.dominios', e['plan']), ...str('agentic_erp.motivo_router', e['motivo'])], false);
        break;
      }
      case 'tool_ok':
      case 'tool_error':
      case 'propuesta_guardada': {
        const tool = typeof e['tool'] === 'string' ? e['tool'] : undefined;
        if (!tool) break;
        const mismo = (y: EventoTraza): boolean => y['tool'] === tool;
        const corte = (y: EventoTraza): boolean => y.evento === 'tool_llamada' && mismo(y);
        const reintento = previo(x, (y) => y.evento === 'tool_reintento' && mismo(y), corte);
        const excepcion = previo(x, (y) => y.evento === 'tool_excepcion' && mismo(y), corte);
        const falla = e.evento === 'tool_error';
        hijo(
          x,
          'tool',
          `execute_tool ${tool}`,
          INTERNAL,
          [...str('gen_ai.operation.name', 'execute_tool'), ...str('gen_ai.tool.name', tool), ...str('gen_ai.agent.name', e['agente']), ...str('agentic_erp.proposal_id', e['proposal_id']), ...num('agentic_erp.intentos', reintento?.['intentos'] ?? 1), ...(falla ? str('error.type', excepcion ? 'TOOL_EXCEPCION' : (codigoDe(e) ?? '_OTHER')) : [])],
          falla,
        );
        break;
      }
      case 'confirmacion_aplicada':
      case 'confirmacion_rechazada':
      case 'confirmacion_sin_respuesta': {
        if (e.evento === 'confirmacion_rechazada' && e['origen'] !== 'servidor') break;
        const enviada = previo(x, (y) => y.evento === 'confirmacion_enviada' && y['proposal_id'] === e['proposal_id']);
        const tool = typeof e['tool'] === 'string' ? e['tool'] : typeof enviada?.['tool'] === 'string' ? enviada['tool'] : undefined;
        const nivel = enviada?.['step_up'];
        const falla = e.evento !== 'confirmacion_aplicada';
        hijo(
          x,
          'confirmacion',
          tool ? `execute_tool ${tool}` : 'confirmacion',
          INTERNAL,
          [...str('gen_ai.operation.name', 'execute_tool'), ...str('gen_ai.tool.name', tool), ...str('agentic_erp.proposal_id', e['proposal_id']), ...bool('agentic_erp.confirmacion', true), ...(typeof nivel === 'string' ? [...str('agentic_erp.step_up', nivel), ...bool('agentic_erp.step_up_exigido', nivel !== 'none')] : []), ...bool('agentic_erp.idempotente', e['idempotente']), ...(falla ? str('error.type', e.evento === 'confirmacion_sin_respuesta' ? 'CONFIRMACION_SIN_RESPUESTA' : (codigoDe(e) ?? '_OTHER')) : [])],
          falla,
        );
        break;
      }
      case 'intencion_fin': {
        const d = dur(e);
        if (d === undefined || Number.isNaN(ms(e))) break;
        const trace = String(e.trace_id);
        const inicio = evs.find((y) => y.e.evento === 'intencion_inicio' && clave(y.e) === clave(e) && y.i < x.i);
        const dominios = evs.find((y) => y.e.evento === 'router' && clave(y.e) === clave(e) && y.i < x.i)?.e['plan'];
        const final = [...evs].reverse().find((y) => y.e.evento === 'directiva_final' && clave(y.e) === clave(e) && y.i < x.i && (!fines.some((f) => clave(f.e) === clave(e) && f.i < x.i && f.i > y.i)));
        const resultado = e['resultado'];
        spans.push({
          traceId: idTraza(trace),
          spanId: idRaiz(x),
          name: 'intencion',
          kind: INTERNAL,
          startTimeUnixNano: nano(ms(e) - d),
          endTimeUnixNano: nano(ms(e)),
          attributes: [
            ...str('agentic_erp.resultado', resultado),
            ...str('error.type', resultado === 'error' ? (typeof e['codigo'] === 'string' ? e['codigo'] : '_OTHER') : undefined),
            ...lista('agentic_erp.dominios', dominios),
            ...str('agentic_erp.componente_final', final?.e['componente']),
            ...str('agentic_erp.modo', inicio?.e['modo']),
            ...num('agentic_erp.llamadas_modelo', e['llamadas_modelo']),
            ...num('agentic_erp.tools', e['tools']),
            ...num('agentic_erp.entrada_tok', e['entrada_tok']),
            ...num('agentic_erp.salida_tok', e['salida_tok']),
            ...num('agentic_erp.costo_usd', e['costo_usd']),
            ...(opciones.incluirTexto ? str('agentic_erp.texto', inicio?.e['texto']) : []),
          ],
          ...(resultado === 'error' ? { status: { code: ERROR } } : {}),
        });
        break;
      }
      default:
    }
  }

  return {
    resourceSpans: [{ resource: { attributes: str('service.name', opciones.servicio ?? 'agentic-erp') }, scopeSpans: [{ scope: { name: '@agentic-erp/core' }, spans }] }],
  };
}

export interface OpcionesExportarOtlp extends OpcionesOtlp {
  /** Endpoint completo, por ejemplo `http://localhost:4318/v1/traces`. */
  url: string;
  /** Cabeceras extra (por ejemplo de autenticación del backend). Nunca se registran. */
  headers?: Record<string, string>;
  /** `fetch` a usar (por defecto el global); permite inyectar uno falso en pruebas. */
  fetch?: typeof fetch;
  /** Tiempo máximo de la petición, en milisegundos. Por defecto 5000. */
  timeoutMs?: number;
}

export interface ResultadoExportacion {
  ok: boolean;
  /** Estado HTTP si hubo respuesta. */
  status?: number;
  /** Por qué no salió: error de red, tiempo agotado o `sin_spans`. */
  motivo?: string;
}

/** Manda las trazas por POST. Nunca lanza: exportar no puede romper el flujo de la persona. */
export async function exportarOtlp(eventos: readonly EventoTraza[], o: OpcionesExportarOtlp): Promise<ResultadoExportacion> {
  try {
    const cuerpo = trazaAOtlp(eventos, o);
    if (cuerpo.resourceSpans.every((r) => r.scopeSpans.every((s) => s.spans.length === 0))) return { ok: true, motivo: 'sin_spans' };
    const res = await (o.fetch ?? fetch)(o.url, {
      method: 'POST',
      headers: { ...o.headers, 'content-type': 'application/json' },
      body: JSON.stringify(cuerpo),
      signal: AbortSignal.timeout(o.timeoutMs ?? 5000),
    });
    return { ok: res.ok, status: res.status };
  } catch (e) {
    return { ok: false, motivo: e instanceof Error ? `${e.name}: ${e.message}` : String(e) };
  }
}

export interface OpcionesExportador extends OpcionesExportarOtlp {
  /** Tope de eventos guardados por traza sin cerrar; al pasarlo se descartan (una intención que nunca cierra no puede crecer sin límite). */
  maxEventosPorTraza?: number;
  /** Tope de trazas abiertas a la vez; al pasarlo se descarta la más vieja. */
  maxTrazas?: number;
  /** Se llama con el resultado de cada exportación (por ejemplo para loguear fallos). Una excepción acá se ignora. */
  alResultado?: (r: ResultadoExportacion) => void;
}

const CIERRES = new Set(['intencion_fin', 'confirmacion_aplicada', 'confirmacion_rechazada', 'confirmacion_sin_respuesta']);

/**
 * Se conecta a `Trace` por `alRegistrar`, junta los eventos por `trace_id` y exporta al ver el cierre de una intención
 * (`intencion_fin`) o de una confirmación. Sin timers ni colas: cada cierre dispara un POST; `vaciar()` espera a los que están en vuelo.
 *
 *   const exportador = new ExportadorOtlp({ url: 'http://localhost:4318/v1/traces' });
 *   const trace = new Trace({ alRegistrar: exportador.alRegistrar });
 */
export class ExportadorOtlp {
  private readonly trazas = new Map<string, { eventos: EventoTraza[]; exportados: number }>();
  private readonly enVuelo = new Set<Promise<void>>();

  constructor(private readonly o: OpcionesExportador) {}

  /** Función lista para pasar a `new Trace({ alRegistrar })`. */
  readonly alRegistrar = (e: EventoTraza): void => {
    const maxEventos = this.o.maxEventosPorTraza ?? 500;
    let t = this.trazas.get(e.trace_id);
    if (!t) {
      t = { eventos: [], exportados: 0 };
      this.trazas.set(e.trace_id, t);
      if (this.trazas.size > (this.o.maxTrazas ?? 200)) {
        const masVieja = this.trazas.keys().next().value;
        if (masVieja !== undefined) this.trazas.delete(masVieja);
      }
    }
    t.eventos.push(e);
    if (t.eventos.length > maxEventos) {
      // Se pierde esa parte de la traza, pero los índices siguen corriendo para no repetir ids de spans.
      t.exportados += t.eventos.length;
      t.eventos = [];
      return;
    }
    if (!CIERRES.has(e.evento)) return;
    const lote = t.eventos;
    const indiceInicial = t.exportados;
    t.eventos = [];
    t.exportados += lote.length;
    const envio = exportarOtlp(lote, { ...this.o, indiceInicial }).then((r) => {
      try {
        this.o.alResultado?.(r);
      } catch {
        // el observador no puede romper nada
      }
    });
    this.enVuelo.add(envio);
    void envio.finally(() => this.enVuelo.delete(envio));
  };

  /** Espera a que terminen las exportaciones en vuelo (por ejemplo antes de cerrar el proceso). */
  async vaciar(): Promise<void> {
    await Promise.allSettled([...this.enVuelo]);
  }
}
