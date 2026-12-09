import { LlmError, type LlmMessage, type LlmProvider, type LlmToolCall, type LlmToolResult } from '@agentic-erp/llm';
import { esConfirmar, esPreparar, type ContextoSesion } from '@agentic-erp/mcp-contract';
import { BLOQUE_RONDA, MAX_PASOS_POR_AGENTE, type AgentConfig } from './agentes.js';
import type { AccionCatalogo, Compositor, Sobre } from './Compositor.js';
import { declaracionesFinales, esFinal, parsearDirectiva, type Directiva } from './directivas.js';
import type { Herramientas } from './Herramientas.js';
import type { MemoriaIntencion } from './memoria.js';
import type { Permisos } from './permisos.js';
import { ProposalStore } from './ProposalStore.js';
import { CODIGO_RONDA_TOPE_GASTO, CODIGO_RONDA_TOPE_PASOS, CODIGO_SIN_NOVEDADES, COMPONENTES_SIN_RONDA } from './ronda.js';
import { camposDeUso, duracionMs, relojMsPorDefecto, resumenResultado, type MedicionIntencion, type RelojMs, type Trace } from './trace.js';
import { clonar, esObjeto, quitarSecretos, type Obj } from './util.js';

/** Códigos que el orquestador mismo le pide a los agentes (el prompt común los nombra). */
export const CODIGOS_PROPIOS: ReadonlySet<string> = new Set(['AGENTE_SIN_RESOLUCION', 'PERMISO_DENEGADO']);

/** Límites y modo de una ronda autónoma (`Sesion.correrRonda`): solo lectura, sin nadie del otro lado. */
export interface LimitesRonda {
  topeUsd: number;
  topePasos: number;
  /** Si está, una `Recommendation` cuya situación no figura acá se rechaza (el modelo reintenta una vez): lo decide el despliegue, no el modelo. */
  situacionesPermitidas?: readonly string[];
}

const CLARIFY_EN_RONDA = 'clarify no está disponible en una ronda: no hay nadie que responda. Terminá con render_ui o con report_error (SIN_NOVEDADES si no hay nada para mostrar).';

/** Lo que el agente necesita saber de la intención en curso. */
export interface ContextoIntencion {
  intentId: string;
  traceId: string;
  memoria: MemoriaIntencion;
  /** Historial de mensajes por agente: dentro de una intención (por ejemplo tras una aclaración) el agente retoma su hilo. */
  historiales: Map<string, LlmMessage[]>;
  /** Códigos de error devueltos por tools en esta intención: un report_error solo puede usar uno de estos. */
  codigos: Set<string>;
  /** Acción sugerida (apta para personas) que dio el servidor para cada código. */
  accionesServidor?: Map<string, string>;
  /** La persona canceló la intención en curso: el loop corta entre pasos. */
  senal?: AbortSignal;
  /** Acumulador del evento `intencion_fin`: el runner le suma llamadas al modelo, tokens, costo y tools. */
  medicion?: MedicionIntencion;
  /** Campos que llevan todos los eventos de traza de esta corrida (por ejemplo `iniciada_por`). Es por corrida, no un estado compartido. */
  marca?: Readonly<Record<string, unknown>>;
  /** Si está, la corrida es una ronda: solo lectura, sin `clarify` ni componentes que pidan una decisión, con estos topes. */
  ronda?: LimitesRonda;
}

export interface SalidaAgente {
  sobre: Sobre;
  /** true si el agente terminó en error (modelo caído, tope de pasos, validación fallida dos veces, report_error). */
  esError: boolean;
  codigoError?: string;
  componente: string;
  /** true si la persona canceló mientras el agente trabajaba. */
  cancelado?: boolean;
  fuenteId?: string;
  acciones: AccionCatalogo[];
  opciones?: { id: string; etiqueta: string }[];
}

/** Una `Recommendation` que acaba de pasar la validación y se va a mostrar. */
export interface RecomendacionComposicion {
  sobre: Sobre;
  /** Lectura de la que se hidrató, en el almacén de la sesión. */
  fuenteId: string | undefined;
  agente: string;
  intencion: ContextoIntencion;
}

export interface DepsRunner {
  llm: LlmProvider;
  herramientas: Herramientas;
  trace: Trace;
  permisos?: Permisos;
  maxPasos?: number;
  /** Reloj monótono para las duraciones de las trazas (por defecto `performance.now`). */
  ahoraMs?: RelojMs;
  /** Se llama (y se espera) con cada `Recommendation` aceptada antes de devolverla: la `Sesion` la registra para poder resolver "Aceptar" por id. No debe lanzar. */
  alRecomendacion?: (r: RecomendacionComposicion) => Promise<void>;
}

/** Códigos que solo se aceptan en una ronda (fuera de una ronda un `report_error` con ese código se reemplaza por AGENTE_SIN_RESOLUCION). */
const CODIGOS_DE_RONDA: ReadonlySet<string> = new Set([CODIGO_SIN_NOVEDADES]);

const CANCELADA = Symbol('cancelada');

/**
 * Loop de un agente de dominio (ADR-002): llama tools de lectura y preparar_* y termina SIEMPRE con una
 * directiva final (render_ui, clarify o report_error). Todo lo que el modelo ve pasa por ProposalStore.paraLlm.
 */
export class AgentRunner {
  constructor(private readonly deps: DepsRunner) {}

  async ejecutar(agente: AgentConfig, intencion: ContextoIntencion, contexto: ContextoSesion, store: ProposalStore, compositor: Compositor, entrada: string, contextoNegocio?: string): Promise<SalidaAgente> {
    const { trace, llm, herramientas } = this.deps;
    const ahoraMs = this.deps.ahoraMs ?? relojMsPorDefecto;
    const ronda = intencion.ronda;
    const maxPasosAgente = agente.maxPasos ?? this.deps.maxPasos ?? MAX_PASOS_POR_AGENTE;
    const maxPasos = ronda ? Math.min(maxPasosAgente, ronda.topePasos) : maxPasosAgente;
    const componentes = ronda ? agente.componentes.filter((c) => !COMPONENTES_SIN_RONDA.has(c)) : agente.componentes;
    const ctxComp = { intentId: intencion.intentId, traceId: intencion.traceId, agente: agente.nombre, componentesPermitidos: componentes };
    const t = (evento: string, datos: Record<string, unknown> = {}): void => trace.registrar(intencion.traceId, intencion.intentId, evento, { agente: agente.nombre, ...datos, ...intencion.marca });

    const hist = intencion.historiales.get(agente.nombre) ?? [];
    intencion.historiales.set(agente.nombre, hist);
    hist.push({ role: 'user', text: entrada });

    // El modelo solo ve las tools que existen en el servidor y que el rol puede usar. En una ronda, además, solo las que no escriben.
    const disponibles = agente.tools.filter((n) => herramientas.existe(n) && (this.deps.permisos?.puede(n, contexto.rol) ?? true) && !(ronda && (esPreparar(n) || esConfirmar(n))));
    t('agente_inicio', { tools: disponibles.length });

    const error = (codigo: string, mensaje: string, accion?: string, reintentable?: boolean): SalidaAgente => {
      t('agente_error', { codigo });
      return { sobre: compositor.sobreError(ctxComp, codigo, mensaje, accion, reintentable), esError: true, codigoError: codigo, componente: 'ErrorNotice', acciones: [] };
    };
    if (ronda && componentes.length === 0) return error('SIN_COMPONENTES', 'El agente no tiene un componente para mostrar el resultado de una ronda.', undefined, false);
    if (disponibles.length === 0) return error('SIN_HERRAMIENTAS', 'No tenés acceso a ninguna herramienta de esta área.', 'Pedí el permiso a quien administra el sistema.', false);

    const base = contextoNegocio ? `${agente.systemPrompt}\n\n${contextoNegocio}` : agente.systemPrompt;
    const sistema = ronda ? `${BLOQUE_RONDA}\n\n${base}` : base;
    const finales = ronda ? declaracionesFinales(componentes).filter((d) => d.name !== 'clarify') : declaracionesFinales(componentes);
    const tools = [...herramientas.declaracionesPara(disponibles), ...finales];
    let reintentosValidacion = 0;

    const cancelada = (): boolean => intencion.senal?.aborted === true;
    const salidaCancelada = (): SalidaAgente => {
      t('agente_cancelado');
      return { sobre: compositor.sobreToast(ctxComp, 'info', 'Cancelado'), esError: false, cancelado: true, componente: 'StatusToast', acciones: [] };
    };
    /** Red de seguridad: la señal también viaja en la request y un proveedor que la respeta corta la llamada, pero uno que la ignore no tiene que retener a la persona. */
    const hastaCancelar = async <T>(p: Promise<T>): Promise<T | typeof CANCELADA> => {
      const senal = intencion.senal;
      if (!senal) return p;
      if (senal.aborted) return CANCELADA;
      let alAbortar: (() => void) | undefined;
      const abortada = new Promise<typeof CANCELADA>((res) => {
        alAbortar = () => res(CANCELADA);
        senal.addEventListener('abort', alAbortar, { once: true });
      });
      try {
        return await Promise.race([p, abortada]);
      } finally {
        if (alAbortar) senal.removeEventListener('abort', alAbortar);
        p.catch(() => undefined);
      }
    };

    for (let paso = 1; paso <= maxPasos; paso++) {
      if (cancelada()) return salidaCancelada();
      // El tope de gasto de la ronda se mira antes de cada llamada: el costo de una llamada se conoce recién después, así que una sola puede pasarse.
      const gastado = intencion.medicion?.gastoUsd ?? null;
      if (ronda && gastado !== null && gastado >= ronda.topeUsd) return error(CODIGO_RONDA_TOPE_GASTO, 'La ronda alcanzó su tope de gasto.', undefined, false);
      let respuesta;
      const inicioLlm = ahoraMs();
      try {
        const r = await hastaCancelar(llm.generate({ system: sistema, messages: hist, tools, toolMode: 'any', etiqueta: `agente:${agente.nombre}`, ...(intencion.senal ? { senal: intencion.senal } : {}) }));
        if (r === CANCELADA) return salidaCancelada();
        respuesta = r;
      } catch (e) {
        // Un aborto de la persona hace fallar la llamada: no es una falla del modelo.
        if (cancelada()) return salidaCancelada();
        intencion.medicion?.llamadaModelo();
        t('llm_error', { duracion_ms: duracionMs(inicioLlm, ahoraMs()), ...(e instanceof LlmError && e.codigo ? { codigo: e.codigo } : {}), mensaje: e instanceof Error ? e.message : String(e) });
        if (e instanceof LlmError && e.codigo === 'PRESUPUESTO_AGOTADO') return error('PRESUPUESTO_AGOTADO', 'Se agotó el presupuesto del asistente.', 'Avisar a quien administra el sistema.', false);
        return error('LLM_NO_DISPONIBLE', 'No pude consultar al asistente en este momento. Probá de nuevo en unos segundos.', 'Reintentar el pedido.', true);
      }
      if (cancelada()) return salidaCancelada();
      intencion.medicion?.llamadaModelo(respuesta.uso);
      t('llm_respuesta', { paso, llamadas: respuesta.toolCalls.map((c) => c.name), texto: respuesta.text ? true : false, duracion_ms: duracionMs(inicioLlm, ahoraMs()), ...camposDeUso(respuesta.uso) });
      hist.push({ role: 'assistant', toolCalls: respuesta.toolCalls, ...(respuesta.text ? { text: respuesta.text } : {}), ...(respuesta.raw !== undefined ? { raw: respuesta.raw } : {}) });

      if (respuesta.toolCalls.length === 0) {
        hist.push({ role: 'user', text: 'Tenés que terminar llamando a render_ui, clarify o report_error. No contestes con texto suelto.' });
        continue;
      }

      const resultados: LlmToolResult[] = [];
      let salida: SalidaAgente | undefined;
      for (const call of respuesta.toolCalls) {
        if (salida) {
          resultados.push({ callId: call.id, name: call.name, result: { ignorada: true } });
          continue;
        }
        if (esFinal(call.name)) {
          const parsed = parsearDirectiva(call.name, call.args);
          let errores: string[];
          if (ronda && (call.name === 'clarify' || (parsed.ok && parsed.directiva.tipo === 'clarify'))) {
            errores = [CLARIFY_EN_RONDA];
          } else if (!parsed.ok) {
            errores = [parsed.error];
          } else {
            const directiva = this.conAccionDelServidor(this.sanearCodigo(parsed.directiva, intencion.codigos, t, ronda ? CODIGOS_DE_RONDA : undefined), intencion);
            const comp = compositor.componer(directiva, ctxComp);
            // En una ronda con situaciones permitidas, una recomendación de otra situación (por ejemplo una silenciada por la memoria) no se muestra.
            const situacion = comp.ok && comp.sobre['component'] === 'Recommendation' && esObjeto(comp.sobre['data']) ? comp.sobre['data']['situacion'] : undefined;
            const permitidas = ronda?.situacionesPermitidas;
            const vetada = permitidas !== undefined && typeof situacion === 'string' && !permitidas.includes(situacion);
            if (comp.ok && vetada) {
              t('recomendacion_situacion_no_permitida', { situacion });
              for (const d of comp.descartes) t('campo_descartado', { campo: d.campo, motivo: d.motivo });
              errores = [`La situación ${String(situacion)} no se puede recomendar en esta ronda. Elegí con recomendacion_id una recomendación de las situaciones permitidas (${(permitidas ?? []).join(', ')}) o terminá con report_error SIN_NOVEDADES.`];
            } else if (comp.ok) {
              for (const d of comp.descartes) t('campo_descartado', { campo: d.campo, motivo: d.motivo });
              t('directiva_final', { directiva: directiva.tipo, componente: comp.sobre['component'], fuente: comp.fuenteId, valida: true });
              const esError = directiva.tipo === 'report_error';
              salida = {
                sobre: comp.sobre,
                esError,
                ...(esError ? { codigoError: directiva.codigo } : {}),
                componente: String(comp.sobre['component']),
                ...(comp.fuenteId ? { fuenteId: comp.fuenteId } : {}),
                acciones: comp.acciones,
                ...(comp.opciones ? { opciones: comp.opciones } : {}),
              };
              if (salida.componente === 'Recommendation') await this.deps.alRecomendacion?.({ sobre: salida.sobre, fuenteId: comp.fuenteId, agente: agente.nombre, intencion });
              resultados.push({ callId: call.id, name: call.name, result: { ok: true, mostrado: true } });
              continue;
            } else {
              for (const d of comp.descartes ?? []) t('campo_descartado', { campo: d.campo, motivo: d.motivo });
              errores = comp.errores;
            }
          }
          t('validacion_fallida', { errores, reintento: reintentosValidacion });
          if (reintentosValidacion >= 1) return error('UI_INVALIDA', 'No pude armar la pantalla para esto. Probá reformulando el pedido.', undefined, true);
          reintentosValidacion++;
          resultados.push({
            callId: call.id,
            name: call.name,
            result: { ok: false, errores, instruccion: 'Corregí y volvé a llamar a una función final (render_ui, clarify o report_error). Es el único reintento.' },
          });
          continue;
        }
        if (cancelada()) return salidaCancelada();
        resultados.push(await this.llamarTool(agente, disponibles, call, intencion, contexto, store, t));
      }
      hist.push({ role: 'tool', results: resultados });
      if (salida) return salida;
    }
    if (ronda && ronda.topePasos <= maxPasosAgente) return error(CODIGO_RONDA_TOPE_PASOS, 'La ronda alcanzó su tope de pasos.', undefined, false);
    return error('TOPE_DE_PASOS', 'No logré resolverlo en los pasos permitidos. Reformulalo más concreto.', 'Volver a pedirlo.', true);
  }

  /** El modelo suele reescribir el error con sus palabras y perder lo concreto: la acción sugerida del servidor para la persona gana. */
  private conAccionDelServidor(d: Directiva, intencion: ContextoIntencion): Directiva {
    const accion = d.tipo === 'report_error' ? intencion.accionesServidor?.get(d.codigo) : undefined;
    return accion && d.tipo === 'report_error' ? { ...d, accion_sugerida: accion } : d;
  }

  /** report_error solo puede usar códigos que devolvió un tool en esta intención, o AGENTE_SIN_RESOLUCION. Un código inventado se reemplaza y queda en la traza. */
  private sanearCodigo(d: Directiva, vistos: ReadonlySet<string>, t: (evento: string, datos?: Record<string, unknown>) => void, extra?: ReadonlySet<string>): Directiva {
    const valido = (c: string): boolean => CODIGOS_PROPIOS.has(c) || vistos.has(c) || (extra?.has(c) ?? false);
    if (d.tipo === 'report_error' && !valido(d.codigo)) {
      t('codigo_error_inventado', { original: d.codigo, usado: 'AGENTE_SIN_RESOLUCION' });
      return { ...d, codigo: 'AGENTE_SIN_RESOLUCION' };
    }
    return d;
  }

  private async llamarTool(
    agente: AgentConfig,
    disponibles: readonly string[],
    call: LlmToolCall,
    intencion: ContextoIntencion,
    contexto: ContextoSesion,
    store: ProposalStore,
    t: (evento: string, datos?: Record<string, unknown>) => void,
  ): Promise<LlmToolResult> {
    const { herramientas } = this.deps;
    const bloqueada = (motivo: string, mensaje: string, codigo = 'TOOL_NO_PERMITIDA'): LlmToolResult => {
      t('tool_bloqueada', { tool: call.name, motivo });
      return { callId: call.id, name: call.name, result: { codigo, mensaje, accion_sugerida: 'Usá solo los tools de tu lista y terminá con render_ui, clarify o report_error.' } };
    };
    // Los confirmar_* no existen para el modelo: los llama solo el orquestador tras un toque humano.
    if (esConfirmar(call.name)) return bloqueada('confirmar_no_expuesto', 'Ese tool no está disponible: las confirmaciones las hace la persona tocando el botón en pantalla.');
    // En una ronda los preparar_* no existen: el modelo no recibió su declaración y, si igual los llama, no se ejecutan.
    if (intencion.ronda && esPreparar(call.name)) return bloqueada('ronda_solo_lectura', 'Ese tool no está disponible en esta ronda: solo se puede leer.');
    if (!agente.tools.includes(call.name)) return bloqueada('fuera_del_dominio', `El tool ${call.name} no pertenece a tu dominio.`);
    if (!disponibles.includes(call.name)) return bloqueada('sin_permiso_o_inexistente', `No tenés permiso para usar ${call.name}.`, 'PERMISO_DENEGADO');

    t('tool_llamada', { tool: call.name, args: clonar(call.args) });
    if (intencion.medicion) intencion.medicion.tools++;
    const ahoraMs = this.deps.ahoraMs ?? relojMsPorDefecto;
    const inicioTool = ahoraMs();
    const { resultado, argsLimpios, reservadosDescartados, argsInvalidos, excepcion, validacionOmitida, intentos } = await herramientas.invocar(call.name, call.args, contexto, { intentId: intencion.intentId, callId: call.id });
    const duracion_ms = duracionMs(inicioTool, ahoraMs());
    if (reservadosDescartados.length) t('campos_reservados_descartados', { tool: call.name, campos: reservadosDescartados });
    if (validacionOmitida) t('validacion_args_omitida', { tool: call.name, motivo: validacionOmitida });
    if (intentos !== undefined && intentos > 1) t('tool_reintento', { tool: call.name, intentos });
    if (excepcion !== undefined) t('tool_excepcion', { tool: call.name, mensaje: excepcion });

    if (!resultado.ok) {
      const codigo = resultado.datos['codigo'];
      if (typeof codigo === 'string') {
        intencion.codigos.add(codigo);
        const accion = resultado.datos['accion_sugerida'];
        // "Probá con otro período." es para la persona; "Verificá con listar_x." es para el modelo y no se muestra.
        // La de PARAMETRO_INVALIDO local también es para el modelo (le dice cómo corregir sus argumentos).
        if (!argsInvalidos && typeof accion === 'string' && accion.trim() && !/\b[a-z]+_[a-z_]+\b/.test(accion)) (intencion.accionesServidor ??= new Map()).set(codigo, accion.trim());
      }
      t('tool_error', { tool: call.name, resultado: resumenResultado(resultado.datos), duracion_ms });
      // Un error del servidor puede traer campos con nombre de secreto: se limpian igual que un resultado ok.
      return { callId: call.id, name: call.name, result: quitarSecretos(resultado.datos) };
    }

    const salida: Obj = resultado.datos;
    intencion.memoria.absorber(salida);
    if (esPreparar(call.name) && typeof salida['proposal_id'] === 'string' && typeof salida['confirmation_token'] === 'string') {
      const fuente = store.guardarPropuesta(call.name, argsLimpios, salida, intencion.intentId, agente.nombre);
      t('propuesta_guardada', { tool: call.name, proposal_id: fuente.id, duracion_ms });
      return { callId: call.id, name: call.name, result: ProposalStore.paraLlm(salida) };
    }
    const fuente = store.guardarLectura(call.name, argsLimpios, salida, intencion.intentId, agente.nombre);
    t('tool_ok', { tool: call.name, resultado: resumenResultado(salida), source_id: fuente.id, duracion_ms });
    return { callId: call.id, name: call.name, result: ProposalStore.paraLlm(salida, fuente) };
  }
}
