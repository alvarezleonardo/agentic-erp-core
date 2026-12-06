import { createHash, randomUUID } from 'node:crypto';
import { calcularEsperaMs, esperarMs, POLITICA_ESPERA, type LlmToolDeclaration, type PoliticaEspera } from '@agentic-erp/llm';
import { CAMPOS_RESERVADOS, esPreparar, esquemaParaModelo, verificarConformidad, type Autorizacion, type Capacidad, type ContextoSesion, type ResultadoTool, type ToolClient, type ToolMcp } from '@agentic-erp/mcp-contract';
import { Ajv2020, type ErrorObject, type ValidateFunction } from 'ajv/dist/2020.js';
import addFormatsModulo from 'ajv-formats';
import { esObjeto, type Obj } from './util.js';

// ajv-formats es CommonJS: con NodeNext el export por defecto llega envuelto en `.default`.
const addFormats = (addFormatsModulo as unknown as { default: (a: Ajv2020) => void }).default;

export interface OpcionesHerramientas {
  /** Tiempo máximo de cada llamada al servidor. 0 o `Infinity` lo desactiva. Por defecto 30 000. */
  timeoutToolMs?: number;
  /** Intentos en total (el primero incluido) de una lectura que falla por el transporte o por tiempo. Por defecto 2. */
  intentosLectura?: number;
  /** Ídem para `preparar_*`, y solo si el esquema de la tool declara `idempotency_key`. Por defecto 2. */
  intentosPreparar?: number;
  /** Backoff entre intentos (mismos valores por defecto que los reintentos del LLM). */
  espera?: Partial<PoliticaEspera>;
  /** Inyectable para pruebas: por defecto espera de verdad. */
  esperar?: (ms: number) => Promise<void>;
  /** Inyectable para pruebas: por defecto `Math.random`. */
  azar?: () => number;
}

export interface OpcionesDesde extends OpcionesHerramientas {
  /** Capacidades que declara el servidor (se pasan a `verificarConformidad`). Sin ellas se exigen todas. */
  capacidades?: readonly Capacidad[];
  /** `false` saltea la verificación de conformidad (solo para pruebas con servidores falsos). Por defecto se verifica. */
  verificar?: boolean;
}

/** Lo que devuelve `invocar` además del resultado: avisos para que el llamador los deje en la traza. */
export interface InvocacionTool {
  resultado: ResultadoTool;
  argsLimpios: Obj;
  reservadosDescartados: string[];
  /** El servidor no se llamó porque los argumentos del modelo no cumplen el esquema de la tool. */
  argsInvalidos?: true;
  /** Mensaje de la excepción del transporte, si `mcp.llamar` lanzó: el resultado ya viene como `TOOL_NO_DISPONIBLE`. */
  excepcion?: string;
  /** Solo la primera vez por tool: el esquema del servidor no compiló y no se validan sus argumentos (el servidor es la autoridad). */
  validacionOmitida?: string;
  /** Llamadas hechas al servidor (1 si no hubo reintentos): el llamador deja `tool_reintento` en la traza si es mayor a 1. */
  intentos?: number;
}

/** La llamada al servidor no respondió a tiempo. Se trata como una falla del transporte. */
export class TiempoAgotadoTool extends Error {
  constructor(
    readonly tool: string,
    readonly timeoutMs: number,
  ) {
    super(`Tiempo agotado (${timeoutMs} ms) llamando a ${tool}`);
    this.name = 'TiempoAgotadoTool';
  }
}

const formatearErrores = (errs: ErrorObject[] | null | undefined): string =>
  (errs ?? []).map((e) => `${e.instancePath || '(raiz)'} ${e.message ?? 'inválido'}${e.params && 'additionalProperty' in e.params ? ` (${String(e.params['additionalProperty'])})` : ''}`).join('; ');

/** El modelo no debe saber que existe un token: se limpian las menciones de las descripciones del servidor. */
export function descripcionParaLlm(d: string): string {
  return d.replace(/\s+(?:y|e)\s+un\s+confirmation_token/gi, '').replace(/confirmation_token/gi, 'confirmación');
}

interface Registro {
  tool: ToolMcp;
  declaracion: LlmToolDeclaration;
  inyectados: string[];
  /** Validador de los argumentos del modelo: se compila al primer uso. `null` = el esquema no compiló y se saltea. */
  validador?: ValidateFunction | null;
}

/**
 * Catálogo de tools del MCP con las dos caras: lo que ve el modelo (sin `contexto`, sin
 * `idempotency_key`, sin `id_intencion`) y lo que se manda al servidor (con todo reinyectado).
 */
export class Herramientas {
  private readonly registro = new Map<string, Registro>();
  private ajv: Ajv2020 | undefined;

  constructor(
    tools: readonly ToolMcp[],
    private readonly mcp: ToolClient,
    private readonly opciones: OpcionesHerramientas = {},
  ) {
    for (const t of tools) {
      const props = esObjeto(t.esquema['properties']) ? t.esquema['properties'] : {};
      const inyectados = CAMPOS_RESERVADOS.filter((c) => c in props);
      this.registro.set(t.nombre, {
        tool: t,
        inyectados,
        declaracion: { name: t.nombre, description: descripcionParaLlm(t.descripcion), parameters: esquemaParaModelo(t.esquema) },
      });
    }
  }

  /** Conecta el catálogo del servidor. Un servidor que no cumple el contrato no se conecta: lanza un Error con los hallazgos de nivel `error`. */
  static async desde(mcp: ToolClient, opciones: OpcionesDesde = {}): Promise<Herramientas> {
    const tools = await mcp.listarTools();
    if (opciones.verificar !== false) {
      const informe = verificarConformidad(tools, opciones.capacidades ? { capacidades: opciones.capacidades } : {});
      const errores = informe.hallazgos.filter((h) => h.nivel === 'error');
      if (errores.length) {
        throw new Error(`El servidor MCP no cumple el contrato:\n- ${errores.map((h) => (h.tool ? `${h.tool}: ${h.mensaje}` : h.mensaje)).join('\n- ')}`);
      }
    }
    return new Herramientas(tools, mcp, opciones);
  }

  nombres(): string[] {
    return [...this.registro.keys()];
  }

  existe(nombre: string): boolean {
    return this.registro.has(nombre);
  }

  declaracionesPara(nombres: readonly string[]): LlmToolDeclaration[] {
    return nombres.map((n) => {
      const r = this.registro.get(n);
      if (!r) throw new Error(`tool desconocida: ${n}`);
      return r.declaracion;
    });
  }

  /**
   * Llama una tool por el camino del modelo. Lo que el modelo haya mandado en los campos reservados se
   * descarta y se reemplaza. Devuelve también los argumentos efectivos sin los campos inyectados.
   */
  async invocar(nombre: string, argsModelo: Obj, contexto: ContextoSesion, ref: { intentId: string; callId: string }): Promise<InvocacionTool> {
    const r = this.registro.get(nombre);
    if (!r) throw new Error(`tool desconocida: ${nombre}`);
    const argsLimpios: Obj = { ...argsModelo };
    const reservadosDescartados: string[] = [];
    for (const campo of CAMPOS_RESERVADOS) {
      if (campo in argsLimpios) {
        delete argsLimpios[campo];
        reservadosDescartados.push(campo);
      }
    }
    // Lo que el modelo mandó se valida contra el esquema que ve el modelo, antes de llamar al servidor.
    const { errores, omitida } = this.validarArgs(r, argsLimpios);
    const aviso = omitida ? { validacionOmitida: omitida } : {};
    if (errores) {
      const datos = { codigo: 'PARAMETRO_INVALIDO', mensaje: `Argumentos inválidos para ${nombre}: ${errores}`, accion_sugerida: 'Corregí los argumentos según el esquema de la tool.' };
      return { resultado: { ok: false, datos }, argsLimpios, reservadosDescartados, argsInvalidos: true, ...aviso };
    }
    const completos: Obj = { ...argsLimpios };
    if (r.inyectados.includes('idempotency_key')) {
      completos['idempotency_key'] = `idk_${createHash('sha256').update(`${ref.intentId}:${ref.callId}`).digest('hex').slice(0, 32)}`;
    }
    if (r.inyectados.includes('id_intencion')) completos['id_intencion'] = `int_${randomUUID()}`;
    // Un preparar_* solo se repite si el servidor deduplica por idempotency_key: sin ella un reintento podría crear dos propuestas.
    // Los argumentos (con la clave y el id_intencion de arriba) se arman una sola vez: todos los intentos mandan lo mismo.
    const intentosMax = esPreparar(nombre) ? (r.inyectados.includes('idempotency_key') ? (this.opciones.intentosPreparar ?? 2) : 1) : (this.opciones.intentosLectura ?? 2);
    let intentos = 0;
    for (;;) {
      intentos++;
      try {
        const resultado = await this.conTimeout(nombre, () => this.mcp.llamar(nombre, completos, { ...contexto, origen: 'agente' }));
        return { resultado, argsLimpios, reservadosDescartados, intentos, ...aviso };
      } catch (e) {
        if (intentos < intentosMax) {
          await (this.opciones.esperar ?? esperarMs)(calcularEsperaMs(intentos, { ...POLITICA_ESPERA, ...this.opciones.espera }, this.opciones.azar));
          continue;
        }
        // El transporte falló (servidor caído, tiempo agotado): no se escapa al bucle; se trata como una tool no disponible.
        const datos = { codigo: 'TOOL_NO_DISPONIBLE', mensaje: `No pude comunicarme con el servidor para ${nombre}.`, accion_sugerida: 'Probá de nuevo en unos segundos.' };
        return { resultado: { ok: false, datos }, argsLimpios, reservadosDescartados, excepcion: e instanceof Error ? e.message : String(e), intentos, ...aviso };
      }
    }
  }

  /** Corta la espera a los `timeoutToolMs`. No aborta la llamada subyacente (el `ToolClient` no lo permite): el timer se limpia siempre. */
  private async conTimeout<T>(nombre: string, llamar: () => Promise<T>): Promise<T> {
    const ms = this.opciones.timeoutToolMs ?? 30_000;
    if (!(ms > 0) || !Number.isFinite(ms)) return llamar();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const vencido = new Promise<never>((_, rechazar) => {
      timer = setTimeout(() => rechazar(new TiempoAgotadoTool(nombre, ms)), ms);
    });
    const llamada = llamar();
    try {
      return await Promise.race([llamada, vencido]);
    } finally {
      clearTimeout(timer);
      llamada.catch(() => undefined);
    }
  }

  /** Valida con ajv tolerante (`strict: false`). Si el esquema del servidor no compila no se bloquea: se saltea y se avisa una sola vez. */
  private validarArgs(r: Registro, args: Obj): { errores?: string; omitida?: string } {
    let omitida: string | undefined;
    if (r.validador === undefined) {
      try {
        if (!this.ajv) {
          this.ajv = new Ajv2020({ allErrors: true, strict: false });
          addFormats(this.ajv);
        }
        // El `$schema` declarado por el servidor (por ejemplo draft-07) no está registrado en esta instancia: se ignora.
        const { $schema: _ignorado, $id: _id, ...esquema } = r.declaracion.parameters as Obj;
        r.validador = this.ajv.compile(esquema);
      } catch (e) {
        r.validador = null;
        omitida = `${r.tool.nombre}: ${e instanceof Error ? e.message : String(e)}`;
      }
    }
    if (!r.validador || r.validador(args)) return omitida ? { omitida } : {};
    return { errores: formatearErrores(r.validador.errors), ...(omitida ? { omitida } : {}) };
  }

  /** Llamada del propio orquestador a un confirmar_*: el token y la clave salen del almacén y del toque humano, nunca del modelo. */
  async confirmar(
    nombre: string,
    args: { proposal_id: string; confirmation_token: string; idempotency_key: string; autorizacion?: Autorizacion },
    contexto: ContextoSesion,
  ): Promise<ResultadoTool> {
    if (!this.registro.has(nombre)) throw new Error(`tool desconocida: ${nombre}`);
    // Nunca se reintenta sola: si falla o vence no se sabe si el servidor aplicó el cambio, y decidir si repetir es de la persona
    // (el Confirmador deja la propuesta abierta y repetir con la misma clave es seguro). Solo se acota el tiempo.
    return this.conTimeout(nombre, () => this.mcp.llamar(nombre, { ...args }, { ...contexto, origen: 'humano' }));
  }
}
