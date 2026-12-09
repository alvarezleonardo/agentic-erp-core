import type { LlmProvider } from '@agentic-erp/llm';
import { esConfirmar, esPreparar, type Autorizacion, type ContextoSesion } from '@agentic-erp/mcp-contract';
import { comandoDeMensaje, vistaPorDefecto, type Comando } from './comando.js';
import { AgentRunner, type ContextoIntencion, type RecomendacionComposicion, type SalidaAgente } from './AgentRunner.js';
import type { RegistroAgentes } from './agentes.js';
import { Compositor, type ContextoComposicion, type Sobre } from './Compositor.js';
import { Confirmador, type ResultadoConfirmacion } from './Confirmador.js';
import { ContractValidator } from './ContractValidator.js';
import type { Herramientas } from './Herramientas.js';
import { HIDRATADORES_BASE, type Hidratador } from './hidratacion.js';
import { MemoriaIntencion, MemoriaSesion, type DesenlacePropuesta } from './memoria.js';
import { VERSION_ESTADO_SESION, type AlmacenSesiones, type EstadoSesion } from './persistencia.js';
import type { Permisos } from './permisos.js';
import { ProposalStore, type Fuente } from './ProposalStore.js';
import { RegistroRecomendacionesMemoria, VIGENCIA_RECOMENDACION_MS, type DestinoRecomendacion, type EventoRecomendacion, type RecomendacionRegistrada, type RegistroRecomendaciones } from './recomendaciones.js';
import type { PlanRouter, Router } from './Router.js';
import { CODIGO_RONDA_DOMINIO_DESCONOCIDO, CODIGO_RONDA_FALLIDA, CODIGO_SIN_NOVEDADES, INICIADA_POR_SERVIDOR, marcaDe, resolverOpcionesRonda, type OpcionesCorrida, type OpcionesRonda, type RondaResuelta, type ResultadoRonda } from './ronda.js';
import { MedicionIntencion, Trace, camposDeUso, duracionMs, relojMsPorDefecto, type RelojMs } from './trace.js';
import { clonar, esObjeto, nuevoIntentId, nuevoSessionId, nuevoTraceId, type Obj } from './util.js';

export interface OpcionesOrquestador {
  router: Router;
  agentes: RegistroAgentes;
  llm: LlmProvider;
  herramientas: Herramientas;
  validador?: ContractValidator;
  permisos?: Permisos;
  trace?: Trace;
  maxPasos?: number;
  reloj?: () => Date;
  /**
   * Reloj monótono en milisegundos para las duraciones de las trazas (`duracion_ms`), por defecto `performance.now`.
   * Con uno fijo o con paso constante las duraciones son deterministas (pruebas, documentación).
   */
  ahoraMs?: RelojMs;
  /** Política de step-up del despliegue, además de `requiere_step_up` que declara cada propuesta. */
  requiereStepUp?: (fuente: Fuente) => boolean;
  /** Hidratadores propios, además de los genéricos. */
  hidratadores?: Record<string, Hidratador>;
  /** Texto que se agrega al prompt de todos los agentes (por ejemplo la fecha de referencia del negocio). */
  contextoDelNegocio?: (contexto: ContextoSesion) => string;
  /**
   * Claves de entidad que NO cuentan como foco al recordar de qué se estaba hablando
   * (identificadores genéricos que aparecen en cualquier resultado). Por defecto `['id', 'tenant_id']`;
   * si la pasás, reemplaza la lista completa.
   */
  clavesIgnoradasEnMemoria?: string[];
  /**
   * Modo directo: componente con el que se muestra el resultado de una tool pedida por `comando` (tool -> componente).
   * El componente tiene que tener hidratador (los genéricos o los de `hidratadores`) y aceptar la salida de la tool.
   * Sin entrada para la tool, o si el componente no acepta su salida: `DetailCard` para un objeto y `DataTable` para
   * una lista. Los `preparar_*` siempre se muestran con `ConfirmationCard`.
   */
  componentesPorTool?: Readonly<Record<string, string>>;
  /**
   * Si está, cada `Sesion` guarda su foto (`EstadoSesion`) al terminar de procesar un mensaje, y `Orquestador.retomar` la
   * recupera en otro proceso o instancia. Un fallo al guardar no rompe la respuesta: queda el evento de traza `sesion_no_guardada`.
   */
  almacenSesiones?: AlmacenSesiones;
  /**
   * Dónde se guarda el destino (tool y args) de cada `Recommendation` que se muestra, para resolver "Aceptar" por `recomendacion_id`.
   * Es del orquestador y no de la sesión: la recomendación la puede emitir una ronda en una sesión y aceptarla una persona en otra
   * del mismo tenant. Por defecto, en memoria del proceso y con la vigencia de `vigenciaRecomendacionesMs`.
   */
  registroRecomendaciones?: RegistroRecomendaciones;
  /** Cuánto vive una recomendación en el registro por defecto (por defecto un día). Se ignora si se pasa `registroRecomendaciones`. */
  vigenciaRecomendacionesMs?: number;
  /**
   * Gancho para que el despliegue se entere de una recomendación emitida, aceptada o descartada (por ejemplo para actualizar la memoria
   * de un especialista). El núcleo no sabe a dónde va: recibe un evento sin tool args, sin texto del modelo y sin importes. Una excepción
   * del gancho no rompe nada: queda el evento de traza `gancho_recomendacion_fallido`.
   */
  alRecomendacion?: (evento: EventoRecomendacion) => void | Promise<void>;
}

export const CLAVES_IGNORADAS_EN_MEMORIA: readonly string[] = ['id', 'tenant_id'];

/** Qué pasó en la última corrida de una intención (para evals, pruebas y depuración). */
export interface CorridaIntencion {
  intentId: string;
  traceId: string;
  texto: string;
  plan: PlanRouter;
  salidas: { dominio: string; salida: SalidaAgente }[];
}

/** Cómo terminó una intención (o un tramo): `aclaracion` quiere decir que quedó esperando una elección de la persona. */
export type ResultadoIntencion = 'ok' | 'error' | 'cancelada' | 'aclaracion';

type Pendiente =
  | { tipo: 'dominio'; texto: string; ctx: ContextoIntencion }
  | { tipo: 'aclaracion'; ctx: ContextoIntencion; dominio: string; resto: string[]; texto: string; opciones: { id: string; etiqueta: string }[] };

/**
 * Un orquestador con agentes de dominio adentro (ADR-002): router -> agente(s) -> compositor. Los agentes no se
 * hablan entre sí; comparten la memoria de la intención. La persona decide: nada se escribe sin `ui.action` de confirmación.
 */
export class Orquestador {
  readonly trace: Trace;
  readonly validador: ContractValidator;
  /** Destino de las recomendaciones emitidas, compartido por todas las sesiones de este orquestador (ver `registroRecomendaciones`). */
  readonly recomendaciones: RegistroRecomendaciones;

  constructor(readonly opciones: OpcionesOrquestador) {
    this.trace = opciones.trace ?? new Trace();
    this.validador = opciones.validador ?? new ContractValidator();
    const reloj = opciones.reloj ?? (() => new Date());
    this.recomendaciones = opciones.registroRecomendaciones ?? new RegistroRecomendacionesMemoria(() => reloj().getTime(), opciones.vigenciaRecomendacionesMs ?? VIGENCIA_RECOMENDACION_MS);
    const problemas = opciones.agentes.validarContraCatalogo(opciones.herramientas.nombres());
    if (problemas.length) throw new Error(`Los agentes no calzan con el servidor MCP:\n- ${problemas.join('\n- ')}`);
  }

  crearSesion(contexto: ContextoSesion): Sesion {
    return new Sesion(this, contexto);
  }

  /**
   * Retoma una sesión desde su foto. Se rechaza si la versión es desconocida o si `tenant`/`usuario` no son los de la foto
   * (el rol sí puede cambiar: lo decide quien autentica). Una aclaración en curso (`pendiente`) no se retoma: la persona vuelve a pedir.
   */
  retomarSesion(estado: EstadoSesion, contexto: ContextoSesion): Sesion {
    if (!esObjeto(estado) || estado.version !== VERSION_ESTADO_SESION) throw new Error(`Versión de foto de sesión desconocida: ${esObjeto(estado) ? String(estado.version) : typeof estado}`);
    if (estado.tenant !== contexto.tenant || estado.usuario !== contexto.usuario) throw new Error('La foto de la sesión es de otra identidad (tenant o usuario): no se puede retomar');
    return new Sesion(this, contexto, estado);
  }

  /** Carga la foto del almacén (`almacenSesiones`) y la retoma; `undefined` si no hay foto de ese `sessionId`. */
  async retomar(sessionId: string, contexto: ContextoSesion): Promise<Sesion | undefined> {
    const almacen = this.opciones.almacenSesiones;
    if (!almacen) throw new Error('retomar necesita la opción almacenSesiones');
    const estado = await almacen.cargar(sessionId);
    return estado ? this.retomarSesion(estado, contexto) : undefined;
  }
}

export class Sesion {
  readonly sessionId: string;
  readonly store: ProposalStore;
  readonly compositor: Compositor;
  readonly memoria: MemoriaSesion;
  /** Última corrida, para evals y pruebas. */
  ultimaCorrida: CorridaIntencion | undefined;

  private readonly runner: AgentRunner;
  private readonly confirmador: Confirmador;
  private readonly hidratadores: Readonly<Record<string, Hidratador>>;
  private readonly ahoraMs: RelojMs;
  private pendiente: Pendiente | undefined;
  /** Cola de la sesión: lo que escribe o corre un agente (`manejar`, `texto`, `comando`, `correrRonda`) se procesa de a uno, en orden de llegada. */
  private cola: Promise<unknown> = Promise.resolve();
  private intencionActual: { intentId: string; control: AbortController } | undefined;

  constructor(
    private readonly orq: Orquestador,
    readonly contexto: ContextoSesion,
    estado?: EstadoSesion,
  ) {
    const o = orq.opciones;
    const reloj = o.reloj ?? (() => new Date());
    this.ahoraMs = o.ahoraMs ?? relojMsPorDefecto;
    this.sessionId = estado?.sessionId ?? nuevoSessionId();
    this.store = estado ? ProposalStore.restaurar(estado.store, () => reloj().getTime()) : new ProposalStore(() => reloj().getTime());
    this.memoria = estado ? MemoriaSesion.restaurar(estado.memoria) : new MemoriaSesion();
    this.hidratadores = o.hidratadores ? { ...HIDRATADORES_BASE, ...o.hidratadores } : HIDRATADORES_BASE;
    this.compositor = new Compositor(this.sessionId, orq.validador, this.store, reloj, this.hidratadores);
    this.runner = new AgentRunner({ llm: o.llm, herramientas: o.herramientas, trace: orq.trace, ahoraMs: this.ahoraMs, alRecomendacion: (r) => this.registrarRecomendacion(r), ...(o.permisos ? { permisos: o.permisos } : {}), ...(o.maxPasos ? { maxPasos: o.maxPasos } : {}) });
    this.confirmador = new Confirmador(this.store, o.herramientas, orq.trace, { reloj, ahoraMs: this.ahoraMs, ...(o.requiereStepUp ? { requiereStepUp: o.requiereStepUp } : {}), ...(o.permisos ? { permisos: o.permisos } : {}) });
    if (!estado) return;
    if (estado.soportados) this.compositor.soportados = clonar(estado.soportados);
    if (estado.ultimaCorrida) this.ultimaCorrida = { ...estado.ultimaCorrida, texto: '', plan: { plan: [], origen: 'sin_clasificar', entidades: {} }, salidas: [] };
    if (estado.intencionActual) this.intencionActual = { intentId: estado.intencionActual.intentId, control: new AbortController() };
  }

  /** Foto serializable de la sesión (ver `EstadoSesion`): sin tokens en claro, sin la aclaración en curso. */
  exportar(): EstadoSesion {
    return {
      version: VERSION_ESTADO_SESION,
      sessionId: this.sessionId,
      tenant: this.contexto.tenant,
      usuario: this.contexto.usuario,
      guardadoEn: (this.orq.opciones.reloj ?? (() => new Date()))().toISOString(),
      store: this.store.exportar(),
      memoria: this.memoria.exportar(),
      ...(this.compositor.soportados ? { soportados: clonar(this.compositor.soportados) } : {}),
      ...(this.ultimaCorrida ? { ultimaCorrida: { intentId: this.ultimaCorrida.intentId, traceId: this.ultimaCorrida.traceId } } : {}),
      ...(this.intencionActual ? { intencionActual: { intentId: this.intencionActual.intentId } } : {}),
    };
  }

  /** Guarda la foto en `almacenSesiones`. Nunca lanza: un fallo del almacén no puede tapar la respuesta ni el error original. */
  private async guardar(): Promise<void> {
    const almacen = this.orq.opciones.almacenSesiones;
    if (!almacen) return;
    try {
      await almacen.guardar(this.sessionId, this.exportar());
    } catch (e) {
      this.orq.trace.registrar(this.ultimaCorrida?.traceId ?? 'tr_sesion', this.ultimaCorrida?.intentId ?? 'int_sesion', 'sesion_no_guardada', { session_id: this.sessionId, mensaje: e instanceof Error ? e.message : String(e) });
    }
  }

  /** Encola `fn` detrás de lo que ya esté corriendo en esta sesión. Un fallo no frena a los que vienen después. */
  private enCola<T>(fn: () => Promise<T>): Promise<T> {
    const corrida = this.cola.then(fn);
    this.cola = corrida.then(
      () => undefined,
      () => undefined,
    );
    return corrida;
  }

  /**
   * Punto de entrada único: recibe un mensaje de la superficie (validado contra client-message.schema.json) y devuelve los sobres que emite.
   * Los mensajes de una misma sesión se procesan de a uno (ADR-003); la excepción es `ui.dismissed`, que tiene que poder cortar una corrida en curso.
   * `opciones.iniciadaPor` marca todos los eventos de traza de la corrida que arranque un `user.input` (el modo comando, por ejemplo); en otros mensajes no tiene efecto.
   */
  async manejar(msg: unknown, opciones?: OpcionesCorrida): Promise<Sobre[]> {
    const marca = marcaDe(opciones);
    const cuerpo = async (): Promise<Sobre[]> => {
      try {
        return await this.despachar(msg, marca);
      } finally {
        await this.guardar();
      }
    };
    return esObjeto(msg) && msg['type'] === 'ui.dismissed' ? cuerpo() : this.enCola(cuerpo);
  }

  private async despachar(msg: unknown, marca?: Readonly<Record<string, unknown>>): Promise<Sobre[]> {
    const v = this.orq.validador.validarMensajeCliente(msg);
    if (!v.ok) {
      const ctx = this.ctxOrquestador('int_invalido', 'tr_invalido');
      this.orq.trace.registrar('tr_invalido', 'int_invalido', 'mensaje_invalido', { errores: v.errores });
      return [this.compositor.sobreError(ctx, 'MENSAJE_INVALIDO', 'No pude interpretar el mensaje de la pantalla.', undefined, false)];
    }
    const m = msg as Obj;
    switch (m['type']) {
      case 'client.hello':
        this.compositor.soportados = esObjeto(m['supported_components']) ? (m['supported_components'] as Record<string, number[]>) : undefined;
        return [];
      case 'user.input': {
        const comando = comandoDeMensaje(m);
        return comando ? this.ejecutarComando(comando, typeof m['text'] === 'string' ? m['text'] : `[directo] ${comando.tool}`, marca) : this.ejecutarTexto(String(m['text']), marca);
      }
      case 'ui.dismissed':
        return this.alDescartar(String(m['intent_id']), m['reason'] === 'user');
      default:
        return this.alAccionar(m);
    }
  }

  /** Atajo de `user.input`. Guarda la foto al terminar, igual que `manejar`, y va en la misma cola. */
  async texto(texto: string, opciones?: OpcionesCorrida): Promise<Sobre[]> {
    const marca = marcaDe(opciones);
    return this.enCola(async () => {
      try {
        return await this.ejecutarTexto(texto, marca);
      } finally {
        await this.guardar();
      }
    });
  }

  private async ejecutarTexto(texto: string, marca?: Readonly<Record<string, unknown>>): Promise<Sobre[]> {
    // Una intención nueva retira lo anterior: las propuestas abiertas quedan abandonadas.
    if (this.intencionActual) this.anotarCierre(this.store.abandonarIntencion(this.intencionActual.intentId), 'abandonada');
    this.pendiente = undefined;
    const intentId = nuevoIntentId();
    const traceId = nuevoTraceId();
    const control = new AbortController();
    this.intencionActual = { intentId, control };
    const medicion = new MedicionIntencion(this.ahoraMs());
    const ctx: ContextoIntencion = { intentId, traceId, memoria: new MemoriaIntencion(), historiales: new Map(), codigos: new Set(), senal: control.signal, medicion, ...(marca ? { marca } : {}) };
    const emitidos: Sobre[] = [];
    const t = (evento: string, datos: Record<string, unknown> = {}): void => this.orq.trace.registrar(traceId, intentId, evento, { ...datos, ...marca });

    t('intencion_inicio', { texto, rol: this.contexto.rol });
    const inicioRouter = this.ahoraMs();
    const plan = await this.orq.opciones.router.enrutar(texto);
    const duracionRouter = duracionMs(inicioRouter, this.ahoraMs());
    if (plan.consultoModelo) medicion.llamadaModelo(plan.uso);
    t('router', { plan: plan.plan, origen: plan.origen, ...(plan.motivo ? { motivo: plan.motivo } : {}), duracion_ms: duracionRouter, ...camposDeUso(plan.uso) });
    this.ultimaCorrida = { intentId, traceId, texto, plan, salidas: [] };

    if (plan.plan.length === 0) {
      // Sin clasificar: se le pregunta a la persona en vez de adivinar.
      const dominios = this.orq.opciones.agentes.todos().map((a) => ({ id: a.dominio, etiqueta: a.descripcion }));
      this.pendiente = { tipo: 'dominio', texto, ctx };
      emitidos.push(this.compositor.sobreClarificacionFija(this.ctxOrquestador(intentId, traceId), '¿Con qué área querés trabajar?', dominios));
      this.cerrarIntencion(ctx, 'aclaracion');
      return emitidos;
    }
    await this.ejecutarPlan(ctx, plan.plan, texto, texto, emitidos);
    return emitidos;
  }

  /**
   * Modo directo (protocolo 1.1): ejecuta una tool pedida por la superficie sin pasar por el modelo. Mismos permisos, misma
   * inyección de contexto e idempotencia que una corrida normal. Solo las tools que el modelo también podría usar (las de los agentes): un `confirmar_*` se rechaza
   * siempre (confirmar es el `ui.action` de la persona, que resuelve el Confirmador). Un `preparar_*` no ejecuta nada:
   * guarda la propuesta y muestra su ConfirmationCard como en una corrida normal.
   */
  async comando(cmd: Comando, descripcion: string, opciones?: OpcionesCorrida): Promise<Sobre[]> {
    const marca = marcaDe(opciones);
    return this.enCola(async () => {
      try {
        return await this.ejecutarComando(cmd, descripcion, marca);
      } finally {
        await this.guardar();
      }
    });
  }

  private async ejecutarComando(cmd: Comando, descripcion: string, marca?: Readonly<Record<string, unknown>>): Promise<Sobre[]> {
    return (await this.ejecutarComandoConResultado(cmd, descripcion, marca)).sobres;
  }

  /** Igual que `ejecutarComando`, pero dice además cómo terminó (`ok` o `error`) para quien necesita saber si la operación se pudo armar. */
  private async ejecutarComandoConResultado(cmd: Comando, descripcion: string, marca?: Readonly<Record<string, unknown>>): Promise<{ sobres: Sobre[]; resultado: ResultadoIntencion; codigo?: string }> {
    if (this.intencionActual) this.anotarCierre(this.store.abandonarIntencion(this.intencionActual.intentId), 'abandonada');
    this.pendiente = undefined;
    const intentId = nuevoIntentId();
    const traceId = nuevoTraceId();
    const control = new AbortController();
    this.intencionActual = { intentId, control };
    const ctxFin: ContextoIntencion = { intentId, traceId, memoria: new MemoriaIntencion(), historiales: new Map(), codigos: new Set(), medicion: new MedicionIntencion(this.ahoraMs()), ...(marca ? { marca } : {}) };
    // Cualquier salida que no marque otra cosa (incluida una excepción) cuenta como error.
    const desenlace: { resultado: ResultadoIntencion; codigo?: string } = { resultado: 'error', codigo: 'INTERNO' };
    try {
      const sobres = await this.cuerpoComando(cmd, descripcion, ctxFin, desenlace);
      return { sobres, resultado: desenlace.resultado, ...(desenlace.codigo ? { codigo: desenlace.codigo } : {}) };
    } finally {
      this.cerrarIntencion(ctxFin, desenlace.resultado, desenlace.codigo);
    }
  }

  private async cuerpoComando(cmd: Comando, descripcion: string, ctxFin: ContextoIntencion, desenlace: { resultado: ResultadoIntencion; codigo?: string }): Promise<Sobre[]> {
    const { intentId, traceId } = ctxFin;
    const med = ctxFin.medicion;
    const { herramientas, permisos, agentes } = this.orq.opciones;
    const t = (evento: string, datos: Record<string, unknown> = {}): void => this.orq.trace.registrar(traceId, intentId, evento, { ...datos, ...ctxFin.marca });
    const dueno = agentes.todos().find((a) => a.tools.includes(cmd.tool));
    this.ultimaCorrida = { intentId, traceId, texto: descripcion, plan: { plan: dueno ? [dueno.dominio] : [], origen: 'comando', entidades: {} }, salidas: [] };
    t('intencion_inicio', { texto: descripcion, rol: this.contexto.rol, modo: 'directo' });
    t('comando_directo', { tool: cmd.tool, args: cmd.args });

    const ctxError = this.ctxOrquestador(intentId, traceId, dueno?.nombre ?? 'orquestador');
    const rechazar = (codigo: string, mensaje: string, accion?: string): Sobre[] => {
      t('comando_rechazado', { tool: cmd.tool, codigo });
      desenlace.codigo = codigo;
      return [this.compositor.sobreError(ctxError, codigo, mensaje, accion, false)];
    };
    if (esConfirmar(cmd.tool)) return rechazar('COMANDO_NO_PERMITIDO', 'Confirmar no se puede pedir como comando: lo hace la persona desde la tarjeta de confirmación.');
    if (!herramientas.existe(cmd.tool) || !dueno) return rechazar('COMANDO_DESCONOCIDO', 'Esa operación no existe.');
    if (permisos && !permisos.puede(cmd.tool, this.contexto.rol)) return rechazar('PERMISO_DENEGADO', 'No tenés permiso para esa operación.', 'Pedile el permiso a quien administra el sistema.');

    if (med) med.tools++;
    const inicioTool = this.ahoraMs();
    const { resultado, argsLimpios, reservadosDescartados, excepcion, validacionOmitida, intentos } = await herramientas.invocar(cmd.tool, cmd.args, this.contexto, { intentId, callId: `cmd_${intentId}` });
    const duracion_ms = duracionMs(inicioTool, this.ahoraMs());
    if (reservadosDescartados.length) t('campos_reservados_descartados', { tool: cmd.tool, campos: reservadosDescartados });
    if (validacionOmitida) t('validacion_args_omitida', { tool: cmd.tool, motivo: validacionOmitida });
    if (intentos !== undefined && intentos > 1) t('tool_reintento', { tool: cmd.tool, intentos });
    if (excepcion !== undefined) t('tool_excepcion', { tool: cmd.tool, mensaje: excepcion });
    const ctxComp: ContextoComposicion = { intentId, traceId, agente: dueno.nombre, componentesPermitidos: [] };
    const cerrar = (sobre: Sobre, esError: boolean, componente: string, fuenteId?: string, codigo?: string): Sobre[] => {
      if (esError) desenlace.codigo = codigo ?? 'COMANDO_FALLIDO';
      else {
        desenlace.resultado = 'ok';
        delete desenlace.codigo;
      }
      this.ultimaCorrida?.salidas.push({ dominio: dueno.dominio, salida: { sobre, esError, componente, ...(fuenteId ? { fuenteId } : {}), acciones: [] } });
      return [sobre];
    };

    if (!resultado.ok) {
      const codigo = typeof resultado.datos['codigo'] === 'string' ? resultado.datos['codigo'] : 'COMANDO_FALLIDO';
      const accion = typeof resultado.datos['accion_sugerida'] === 'string' ? resultado.datos['accion_sugerida'] : undefined;
      t('tool_error', { tool: cmd.tool, codigo, duracion_ms });
      const sobre = this.compositor.sobreError(ctxError, codigo, typeof resultado.datos['mensaje'] === 'string' ? resultado.datos['mensaje'] : 'No se pudo completar la operación.', accion, excepcion !== undefined);
      return cerrar(sobre, true, 'ErrorNotice', undefined, codigo);
    }

    const salida: Obj = resultado.datos;
    const memoria = new MemoriaIntencion();
    memoria.absorber(salida);
    let directiva: { componente: string; fuente: string; salida: Obj } | undefined;
    if (esPreparar(cmd.tool) && typeof salida['proposal_id'] === 'string' && typeof salida['confirmation_token'] === 'string') {
      const f = this.store.guardarPropuesta(cmd.tool, argsLimpios, salida, intentId, dueno.nombre);
      t('propuesta_guardada', { tool: cmd.tool, proposal_id: f.id, duracion_ms });
      directiva = { componente: 'ConfirmationCard', fuente: f.id, salida };
    } else if (esPreparar(cmd.tool)) {
      return cerrar(this.compositor.sobreError(ctxError, 'RESPUESTA_INVALIDA', 'El servidor no devolvió una propuesta válida.', undefined, false), true, 'ErrorNotice', undefined, 'RESPUESTA_INVALIDA');
    } else {
      const pedido = this.orq.opciones.componentesPorTool?.[cmd.tool];
      let fuente = this.store.guardarLectura(cmd.tool, argsLimpios, salida, intentId, dueno.nombre);
      let componente = pedido;
      if (!componente || !(this.hidratadores[componente]?.acepta(fuente) ?? false)) {
        if (componente) t('comando_componente_incompatible', { tool: cmd.tool, componente });
        const vista = vistaPorDefecto(cmd.tool, salida);
        fuente = this.store.guardarLectura(cmd.tool, argsLimpios, vista.salida, intentId, dueno.nombre);
        componente = vista.componente;
      }
      t('tool_ok', { tool: cmd.tool, source_id: fuente.id, componente, duracion_ms });
      directiva = { componente, fuente: fuente.id, salida };
    }

    const comp = this.compositor.componer({ tipo: 'render_ui', component: directiva.componente, proposal_id: directiva.fuente }, { ...ctxComp, componentesPermitidos: [directiva.componente] });
    if (!comp.ok) {
      t('validacion_fallida', { errores: comp.errores });
      return cerrar(this.compositor.sobreError(ctxError, 'UI_INVALIDA', 'No pude armar la pantalla para esto.', undefined, true), true, 'ErrorNotice', undefined, 'UI_INVALIDA');
    }
    t('directiva_final', { directiva: 'comando', componente: directiva.componente, fuente: comp.fuenteId, valida: true });
    this.ultimaCorrida?.salidas.push({ dominio: dueno.dominio, salida: { sobre: comp.sobre, esError: false, componente: directiva.componente, ...(comp.fuenteId ? { fuenteId: comp.fuenteId } : {}), acciones: comp.acciones } });
    const f = foco(memoria, this.orq.opciones.clavesIgnoradasEnMemoria);
    this.memoria.recordar({ texto: descripcion, dominios: [dueno.dominio], ...(f ? { foco: f } : {}) });
    desenlace.resultado = 'ok';
    delete desenlace.codigo;
    return [comp.sobre];
  }

  private async ejecutarPlan(ctx: ContextoIntencion, dominios: string[], texto: string, entradaPrimera: string, emitidos: Sobre[]): Promise<void> {
    const { agentes, contextoDelNegocio } = this.orq.opciones;
    const extra = contextoDelNegocio?.(this.contexto);
    let ultima: SalidaAgente | undefined;
    for (const [i, dominio] of dominios.entries()) {
      const agente = agentes.get(dominio);
      if (!agente) continue;
      const entrada =
        i === 0
          ? `${entradaPrimera}\n\n[Contexto de la sesión: ${this.memoria.texto()}]`
          : `Pedido completo de la persona: "${texto}". Tu parte es el área ${dominio}. Ya resuelto: ${ctx.memoria.completados.join(', ') || 'nada'}. Datos de la intención: ${ctx.memoria.texto()}.`;
      emitidos.push(this.compositor.sobreStatus(ctx.intentId, ctx.traceId, agente.nombre, 'pensando'));
      const salida = await this.runner.ejecutar(agente, ctx, this.contexto, this.store, this.compositor, entrada, extra);
      this.ultimaCorrida?.salidas.push({ dominio, salida });
      ultima = salida;
      emitidos.push(this.compositor.sobreStatus(ctx.intentId, ctx.traceId, agente.nombre, salida.esError ? 'error' : 'listo'));
      emitidos.push(salida.sobre);
      if (salida.cancelado || salida.esError) break;
      if (salida.opciones) {
        this.pendiente = { tipo: 'aclaracion', ctx, dominio, resto: dominios.slice(i + 1), texto, opciones: salida.opciones };
        break;
      }
      ctx.memoria.completados.push(dominio);
    }
    this.memoria.recordar({ texto, dominios: ctx.memoria.completados, ...(foco(ctx.memoria, this.orq.opciones.clavesIgnoradasEnMemoria) ? { foco: foco(ctx.memoria, this.orq.opciones.clavesIgnoradasEnMemoria)! } : {}) });
    if (ultima?.cancelado) this.cerrarIntencion(ctx, 'cancelada');
    else if (ultima?.esError) this.cerrarIntencion(ctx, 'error', ultima.codigoError);
    else this.cerrarIntencion(ctx, this.pendiente?.tipo === 'aclaracion' ? 'aclaracion' : 'ok');
  }

  /**
   * Ronda autónoma (ADR-005): corre el agente de `dominio` sin pasar por el router y sin nadie del otro lado. Cuándo correr una ronda
   * lo decide el despliegue; el núcleo no trae planificador.
   *
   * - Solo lectura, impuesta acá y no por el prompt: el modelo no recibe ningún `preparar_*` y, si igual lo llama, queda bloqueado (`tool_bloqueada`,
   *   motivo `ronda_solo_lectura`). Una ronda nunca produce `propuesta_guardada`.
   * - Todos sus eventos de traza llevan `iniciada_por: 'servidor'`, por corrida.
   * - No es un turno de la persona: no escribe en `memoria`, no toca `ultimaCorrida`, la intención en curso, las propuestas abiertas ni una aclaración
   *   pendiente, y no guarda la foto de la sesión.
   * - Va en la misma cola que `manejar`, `texto` y `comando`: no corre a la vez que un turno de la persona de esta sesión.
   * - Termina siempre en una directiva final. El resultado distingue `resultado` (hay algo para mostrar), `sin_novedades` (el agente cerró con el
   *   código `SIN_NOVEDADES`) y `error` (incluidos los topes `RONDA_TOPE_GASTO` y `RONDA_TOPE_PASOS`, sin resultado parcial).
   * - Corre con el rol de esta `Sesion`: el despliegue elige qué rol (y por lo tanto qué tools) puede usar una ronda.
   *
   * Acepta consigna y contexto crudos, o una `PlantillaRonda` con los valores de sus variables (excluyentes). Con plantilla, la traza lleva
   * `plantilla_id`, `plantilla_version` y los nombres de las variables provistas, nunca sus valores.
   *
   * Lanza si las opciones son inválidas (consigna vacía, topes que no son números positivos, las dos formas a la vez, una variable que falta).
   */
  async correrRonda(dominio: string, opciones: OpcionesRonda): Promise<ResultadoRonda> {
    const resuelta = resolverOpcionesRonda(opciones);
    return this.enCola(() => this.ejecutarRonda(dominio, opciones, resuelta));
  }

  private async ejecutarRonda(dominio: string, o: OpcionesRonda, r: RondaResuelta): Promise<ResultadoRonda> {
    const { agentes, contextoDelNegocio } = this.orq.opciones;
    const intentId = nuevoIntentId();
    const traceId = nuevoTraceId();
    const marca = { iniciada_por: INICIADA_POR_SERVIDOR };
    const medicion = new MedicionIntencion(this.ahoraMs());
    const ctx: ContextoIntencion = { intentId, traceId, memoria: new MemoriaIntencion(), historiales: new Map(), codigos: new Set(), medicion, marca, ronda: { topeUsd: o.topeUsd, topePasos: o.topePasos, ...(o.situacionesPermitidas ? { situacionesPermitidas: o.situacionesPermitidas } : {}) } };
    const t = (evento: string, datos: Record<string, unknown> = {}): void => this.orq.trace.registrar(traceId, intentId, evento, { ...datos, ...marca });
    t('intencion_inicio', { texto: r.consignaTraza, rol: this.contexto.rol, modo: 'ronda' });
    t('ronda_inicio', { dominio, tope_usd: o.topeUsd, tope_pasos: o.topePasos, ...r.camposPlantilla });

    const agente = agentes.get(dominio);
    const errorPropio = (codigo: string, mensaje: string): SalidaAgente => ({ sobre: this.compositor.sobreError(this.ctxOrquestador(intentId, traceId, agente?.nombre ?? 'orquestador'), codigo, mensaje, undefined, false), esError: true, codigoError: codigo, componente: 'ErrorNotice', acciones: [] });
    let salida: SalidaAgente;
    if (!agente) {
      salida = errorPropio(CODIGO_RONDA_DOMINIO_DESCONOCIDO, 'Esa área no existe.');
    } else {
      const extra = contextoDelNegocio?.(this.contexto);
      const entrada = `Consigna de la ronda: ${r.consigna}${r.contexto ? `\n\n[Contexto de la ronda: ${r.contexto}]` : ''}`;
      try {
        salida = await this.runner.ejecutar(agente, ctx, this.contexto, this.store, this.compositor, entrada, extra);
      } catch (e) {
        t('ronda_excepcion', { mensaje: e instanceof Error ? e.message : String(e) });
        salida = errorPropio(CODIGO_RONDA_FALLIDA, 'La ronda no se pudo completar.');
      }
    }

    const sinNovedades = salida.esError && salida.codigoError === CODIGO_SIN_NOVEDADES;
    const estado = sinNovedades ? 'sin_novedades' : salida.esError ? 'error' : 'resultado';
    const codigo = salida.codigoError;
    const resultado: ResultadoRonda = {
      estado,
      dominio,
      intentId,
      traceId,
      sobres: sinNovedades ? [] : [salida.sobre],
      ...(codigo ? { codigo } : {}),
      gastoUsd: medicion.gastoUsd,
      pasos: medicion.llamadasModelo,
    };
    t('ronda_fin', { estado, ...(codigo ? { codigo } : {}), gasto_usd: resultado.gastoUsd, pasos: resultado.pasos });
    this.cerrarIntencion(ctx, estado === 'error' ? 'error' : 'ok', estado === 'error' ? codigo : undefined);
    return resultado;
  }

  /**
   * Cierra la corrida (o el tramo, si la intención se retoma tras una aclaración) con sus totales. La medición se marca como cerrada:
   * un segundo cierre del mismo tramo no emite nada.
   */
  private cerrarIntencion(ctx: ContextoIntencion, resultado: ResultadoIntencion, codigo?: string): void {
    const m = ctx.medicion;
    if (!m || m.cerrada) return;
    m.cerrada = true;
    this.orq.trace.registrar(ctx.traceId, ctx.intentId, 'intencion_fin', { resultado, ...(codigo ? { codigo } : {}), duracion_ms: duracionMs(m.inicioMs, this.ahoraMs()), ...m.campos(), ...ctx.marca });
  }

  private async alAccionar(m: Obj): Promise<Sobre[]> {
    const intentId = String(m['intent_id']);
    const accion = String(m['action_id']);
    const traceId = this.ultimaCorrida?.intentId === intentId ? this.ultimaCorrida.traceId : nuevoTraceId();
    const proposalId = typeof m['proposal_id'] === 'string' ? m['proposal_id'] : undefined;
    const fuente = proposalId ? this.store.get(proposalId) : undefined;
    const agente = fuente?.agente ?? 'orquestador';

    if (accion === 'confirmar') {
      if (!proposalId) return [this.compositor.sobreToast(this.ctxOrquestador(intentId, traceId), 'error', 'Falta indicar qué confirmar.')];
      const conf = esObjeto(m['confirmation']) ? m['confirmation'] : {};
      const step = esObjeto(conf['step_up']) ? conf['step_up'] : undefined;
      const estadoAntes = fuente?.estado;
      const r = await this.confirmador.confirmar(
        {
          proposalId,
          tokenSuperficie: typeof conf['confirmation_token'] === 'string' ? conf['confirmation_token'] : undefined,
          idempotencyKey: typeof conf['idempotency_key'] === 'string' ? conf['idempotency_key'] : undefined,
          autorizacion: step ? autorizacionDe(step) : undefined,
        },
        this.contexto,
        traceId,
      );
      this.anotarConfirmacion(r, fuente, estadoAntes);
      return this.respuestaDeConfirmacion(r, { intentId, traceId, agente });
    }
    if (accion === 'cancelar') {
      const abandonadas = this.store.abandonarIntencion(intentId);
      this.anotarCierre(abandonadas, 'cancelada');
      this.orq.trace.registrar(traceId, intentId, 'cancelada_por_persona', { propuestas: abandonadas });
      this.pendiente = undefined;
      return [this.compositor.sobreDismiss(intentId, traceId, agente)];
    }
    if (accion === 'cerrar') return [this.compositor.sobreDismiss(intentId, traceId, agente)];
    if (accion === 'aceptar' || accion === 'descartar') return await this.alAccionarRecomendacion(accion, m, intentId, traceId);
    if (accion === 'elegir' && typeof m['option_id'] === 'string') return this.alElegir(m['option_id'], intentId);
    this.orq.trace.registrar(traceId, intentId, 'accion_desconocida', { accion });
    return [];
  }

  /**
   * Ve el destino de una recomendación que se va a mostrar y la deja en el registro del orquestador. Sale de la lectura de la que se
   * hidrató (datos del servidor), nunca de lo que escribió el modelo ni de lo que mande la pantalla. Un destino que no sirve (un
   * `confirmar_*`, una tool que no existe o que ningún agente tiene) se descarta: la recomendación queda registrada, sin acción.
   */
  private async registrarRecomendacion(r: RecomendacionComposicion): Promise<void> {
    const traceId = r.intencion.traceId;
    const intentId = r.intencion.intentId;
    const marca = r.intencion.marca;
    const t = (evento: string, datos: Record<string, unknown> = {}): void => this.orq.trace.registrar(traceId, intentId, evento, { ...datos, ...marca });
    try {
      const data = esObjeto(r.sobre['data']) ? r.sobre['data'] : {};
      const id = data['recomendacion_id'];
      const situacion = data['situacion'];
      const especialista = data['especialista'];
      const prioridad = data['prioridad'];
      if (typeof id !== 'string' || typeof situacion !== 'string' || typeof especialista !== 'string' || typeof prioridad !== 'string') return;
      const fuente = r.fuenteId ? this.store.get(r.fuenteId) : undefined;
      const lista = fuente && Array.isArray(fuente.salida['recomendaciones']) ? fuente.salida['recomendaciones'] : [];
      const elegida = lista.find((x): x is Obj => esObjeto(x) && x['recomendacion_id'] === id);
      const destino = elegida && esObjeto(elegida['accion']) ? this.destinoValido(elegida['accion'], id, t) : undefined;
      const registro: RecomendacionRegistrada = {
        id,
        tenant: this.contexto.tenant,
        especialista,
        situacion,
        prioridad,
        intentId,
        traceId,
        emitidaEn: (this.orq.opciones.reloj ?? (() => new Date()))().getTime(),
        estado: 'pendiente',
        ...(destino ? { destino } : {}),
      };
      if (!(await this.orq.recomendaciones.registrar(registro))) {
        t('recomendacion_ya_registrada', { recomendacion_id: id });
        return;
      }
      t('recomendacion_emitida', { recomendacion_id: id, situacion, ...(destino ? { destino: destino.tool } : {}) });
      await this.avisarRecomendacion('emitida', registro, intentId, traceId, marca);
    } catch (e) {
      t('recomendacion_no_registrada', { mensaje: e instanceof Error ? e.message : String(e) });
    }
  }

  /** El destino de una `accion` de la lectura si se puede usar; si no, `undefined` y un evento de traza (sin los args). */
  private destinoValido(accion: Obj, id: string, t: (evento: string, datos?: Record<string, unknown>) => void): DestinoRecomendacion | undefined {
    const tool = accion['tool'];
    const args = accion['args'];
    const { herramientas, agentes } = this.orq.opciones;
    const nombre = typeof tool === 'string' && /^[a-z][a-z0-9_]{1,63}$/.test(tool) ? tool : '(invalido)';
    const falla = (motivo: string): undefined => {
      t('recomendacion_destino_invalido', { recomendacion_id: id, tool: nombre, motivo });
      return undefined;
    };
    if (typeof tool !== 'string' || !esObjeto(args)) return falla('forma');
    if (esConfirmar(tool)) return falla('confirmar_no_permitido');
    if (!herramientas.existe(tool)) return falla('tool_inexistente');
    if (!agentes.todos().some((a) => a.tools.includes(tool))) return falla('sin_agente');
    return { tool, args: clonar(args) };
  }

  /** Avisa al despliegue (`alRecomendacion`). Nunca lanza. */
  private async avisarRecomendacion(tipo: EventoRecomendacion['tipo'], r: RecomendacionRegistrada, intentId: string, traceId: string, marca?: Readonly<Record<string, unknown>>): Promise<void> {
    const gancho = this.orq.opciones.alRecomendacion;
    if (!gancho) return;
    try {
      await gancho({ tipo, recomendacionId: r.id, tenant: r.tenant, especialista: r.especialista, situacion: r.situacion, prioridad: r.prioridad, ...(r.destino ? { tool: r.destino.tool } : {}), intentId: r.intentId, ocurridaEn: (this.orq.opciones.reloj ?? (() => new Date()))().toISOString() });
    } catch (e) {
      this.orq.trace.registrar(traceId, intentId, 'gancho_recomendacion_fallido', { tipo, recomendacion_id: r.id, mensaje: e instanceof Error ? e.message : String(e), ...marca });
    }
  }

  /**
   * Acciones de una `Recommendation` (ADR-005). La pantalla manda solo el `recomendacion_id`: el servidor lo busca en el registro del
   * orquestador, acotado al tenant de esta sesión, y de ahí sale el destino. Ni el modelo ni la pantalla eligen tool ni args.
   * - `descartar`: retira la tarjeta y deja la recomendación como descartada (no se puede accionar de nuevo).
   * - `aceptar`: se verifica el permiso del rol de ESTA persona para el destino; si lo tiene, se ejecuta por el mismo camino que un comando
   *   de la persona (`preparar_*` deja una propuesta con su `ConfirmationCard`, una lectura muestra su vista) y sin la marca del servidor.
   *   Confirmar sigue siendo un toque aparte en la tarjeta. Si la operación no se pudo armar, la recomendación queda como estaba.
   * Un id desconocido, vencido o de otro tenant, o una recomendación ya aceptada o descartada, no hace nada y avisa.
   */
  private async alAccionarRecomendacion(accion: 'aceptar' | 'descartar', m: Obj, intentId: string, traceId: string): Promise<Sobre[]> {
    const id = typeof m['recomendacion_id'] === 'string' ? m['recomendacion_id'] : undefined;
    const ctx = this.ctxOrquestador(intentId, traceId);
    const registro = this.orq.recomendaciones;
    const tenant = this.contexto.tenant;
    const reg = id ? await registro.obtener(tenant, id) : undefined;
    if (!id || !reg) {
      this.orq.trace.registrar(traceId, intentId, 'recomendacion_desconocida', { accion, ...(id ? { recomendacion_id: id } : {}) });
      return [this.compositor.sobreToast(ctx, 'aviso', 'No encuentro esa recomendación; puede haber vencido.')];
    }
    const yaResuelta = (estado: string): Sobre[] => {
      this.orq.trace.registrar(traceId, intentId, 'recomendacion_ya_resuelta', { accion, recomendacion_id: id, estado });
      return [this.compositor.sobreToast(ctx, 'aviso', estado === 'en_curso' ? 'Esa recomendación se está resolviendo. No se hizo ningún cambio.' : 'Esa recomendación ya se resolvió. No se hizo ningún cambio.')];
    };

    if (accion === 'descartar') {
      const t = await registro.transicionar(tenant, id, ['pendiente'], 'descartada');
      if (!t.ok) return t.motivo === 'estado' ? yaResuelta(t.estado) : [this.compositor.sobreToast(ctx, 'aviso', 'No encuentro esa recomendación; puede haber vencido.')];
      this.orq.trace.registrar(traceId, intentId, 'recomendacion_descartada', { recomendacion_id: id });
      await this.avisarRecomendacion('descartada', t.recomendacion, intentId, traceId);
      return [this.compositor.sobreDismiss(intentId, traceId, reg.especialista, 'Recommendation')];
    }

    const destino = reg.destino;
    if (!destino) {
      this.orq.trace.registrar(traceId, intentId, 'recomendacion_sin_destino', { recomendacion_id: id });
      return [this.compositor.sobreToast(ctx, 'aviso', 'Esta recomendación no tiene una acción para ejecutar. No se hizo ningún cambio.')];
    }
    // Defensa en profundidad: aunque el registro ya filtra los destinos, un confirmar_* no se ejecuta nunca desde una recomendación.
    if (esConfirmar(destino.tool)) {
      this.orq.trace.registrar(traceId, intentId, 'recomendacion_destino_invalido', { recomendacion_id: id, tool: destino.tool, motivo: 'confirmar_no_permitido' });
      return [this.compositor.sobreToast(ctx, 'error', 'Esa acción no se puede ejecutar desde una recomendación.')];
    }
    // El rol que cuenta es el de quien acepta, no el de la sesión que emitió la recomendación. Sin permiso no se consume: otra persona puede aceptarla.
    const permisos = this.orq.opciones.permisos;
    if (permisos && !permisos.puede(destino.tool, this.contexto.rol)) {
      this.orq.trace.registrar(traceId, intentId, 'recomendacion_permiso_denegado', { recomendacion_id: id, tool: destino.tool, rol: this.contexto.rol });
      return [this.compositor.sobreToast(ctx, 'aviso', 'No tenés permiso para esa operación. No se hizo ningún cambio.')];
    }
    const reservada = await registro.transicionar(tenant, id, ['pendiente'], 'en_curso');
    if (!reservada.ok) return reservada.motivo === 'estado' ? yaResuelta(reservada.estado) : [this.compositor.sobreToast(ctx, 'aviso', 'No encuentro esa recomendación; puede haber vencido.')];

    let hecho: { sobres: Sobre[]; resultado: ResultadoIntencion; codigo?: string };
    try {
      // Sin marca: es una operación de la persona, no del servidor. Mismo camino que un `user.input` con `comando`.
      hecho = await this.ejecutarComandoConResultado({ tool: destino.tool, args: clonar(destino.args) }, `[recomendación aceptada] ${destino.tool}`);
    } catch (e) {
      await registro.transicionar(tenant, id, ['en_curso'], 'pendiente');
      throw e;
    }
    if (hecho.resultado !== 'ok') {
      await registro.transicionar(tenant, id, ['en_curso'], 'pendiente');
      this.orq.trace.registrar(traceId, intentId, 'recomendacion_accion_fallida', { recomendacion_id: id, ...(hecho.codigo ? { codigo: hecho.codigo } : {}) });
      return hecho.sobres;
    }
    const hechaOk = await registro.transicionar(tenant, id, ['en_curso'], 'aceptada');
    this.orq.trace.registrar(traceId, intentId, 'recomendacion_aceptada', { recomendacion_id: id, tool: destino.tool });
    if (hechaOk.ok) await this.avisarRecomendacion('aceptada', hechaOk.recomendacion, intentId, traceId);
    return [this.compositor.sobreDismiss(intentId, traceId, reg.especialista, 'Recommendation'), ...hecho.sobres];
  }

  /** Anota en la memoria de la sesión el desenlace de propuestas que se acaban de cerrar (solo tool, id y desenlace). */
  private anotarCierre(ids: readonly string[], desenlace: DesenlacePropuesta): void {
    for (const id of ids) {
      const f = this.store.get(id);
      if (f) this.memoria.anotarDesenlace({ proposalId: id, tool: f.tool, desenlace });
    }
  }

  /**
   * Qué le cuenta la confirmación a la memoria. Un rechazo corregible (credencial incorrecta, falta step-up, sin respuesta,
   * token inválido) no anota nada: la propuesta sigue abierta. Los cierres definitivos son los que el `Confirmador` ya
   * resolvió: vencida, ya confirmada (se aplicó antes) y el resto de lo que dejó la propuesta abandonada.
   */
  private anotarConfirmacion(r: ResultadoConfirmacion, antes: Fuente | undefined, estadoAntes: Fuente['estado'] | undefined): void {
    if (antes?.kind !== 'proposal') return;
    const anotar = (desenlace: DesenlacePropuesta): void => this.memoria.anotarDesenlace({ proposalId: antes.id, tool: antes.tool, desenlace });
    if (r.ok) return anotar('confirmada');
    if (r.codigo === 'PROPUESTA_YA_CONFIRMADA') return anotar('confirmada');
    if (r.codigo === 'PROPUESTA_EXPIRADA') return anotar('vencida');
    // Estaba abierta y ahora no: el rechazo la cerró de forma definitiva.
    if (estadoAntes === 'abierta' && this.store.get(antes.id)?.estado === 'abandonada') anotar('rechazada');
  }

  private respuestaDeConfirmacion(r: ResultadoConfirmacion, c: { intentId: string; traceId: string; agente: string }): Sobre[] {
    const ctx = this.ctxOrquestador(c.intentId, c.traceId, c.agente);
    if (r.ok) {
      const total = esObjeto(r.datos['resultado']) ? r.datos['resultado']['total'] : undefined;
      return [this.compositor.sobreDismiss(c.intentId, c.traceId, c.agente, 'ConfirmationCard'), this.compositor.sobreToast(ctx, 'exito', r.mensaje, total)];
    }
    // Sin autorización o con credencial incorrecta la propuesta sigue abierta: es un aviso, no un cierre.
    return [this.compositor.sobreToast(ctx, r.codigo === 'TOKEN_INVALIDO' ? 'error' : 'aviso', r.mensaje)];
  }

  private async alElegir(opcionId: string, intentId: string): Promise<Sobre[]> {
    const p = this.pendiente;
    if (!p) return [];
    const emitidos: Sobre[] = [];
    if (p.tipo === 'dominio') {
      if (!this.orq.opciones.agentes.get(opcionId)) return [];
      this.pendiente = undefined;
      p.ctx.medicion = new MedicionIntencion(this.ahoraMs());
      this.ultimaCorrida = { intentId: p.ctx.intentId, traceId: p.ctx.traceId, texto: p.texto, plan: { plan: [opcionId], origen: 'sin_clasificar', entidades: {} }, salidas: [] };
      await this.ejecutarPlan(p.ctx, [opcionId], p.texto, p.texto, emitidos);
      return emitidos;
    }
    const opcion = p.opciones.find((o) => o.id === opcionId);
    if (!opcion || p.ctx.intentId !== intentId) return [];
    this.pendiente = undefined;
    p.ctx.medicion = new MedicionIntencion(this.ahoraMs());
    this.orq.trace.registrar(p.ctx.traceId, p.ctx.intentId, 'aclaracion_resuelta', { opcion: opcionId, ...p.ctx.marca });
    await this.ejecutarPlan(p.ctx, [p.dominio, ...p.resto], p.texto, `La persona eligió la opción ${opcion.id} (${opcion.etiqueta}). Seguí con el pedido original.`, emitidos);
    return emitidos;
  }

  private alDescartar(intentId: string, porPersona: boolean): Sobre[] {
    if (porPersona && this.intencionActual?.intentId === intentId) this.intencionActual.control.abort();
    const abandonadas = this.store.abandonarIntencion(intentId);
    this.anotarCierre(abandonadas, porPersona ? 'cancelada' : 'abandonada');
    this.orq.trace.registrar('tr_descarte', intentId, 'ui_descartada', { por_persona: porPersona, propuestas: abandonadas });
    return [];
  }

  private ctxOrquestador(intentId: string, traceId: string, agente = 'orquestador'): ContextoComposicion {
    return { intentId, traceId, agente, componentesPermitidos: [] };
  }
}

/** Lo que mandó la pantalla en `confirmation.step_up`: usuario y credencial de quien autoriza y/o el motivo. */
const autorizacionDe = (step: Obj): Autorizacion => ({
  ...(typeof step['usuario'] === 'string' ? { usuario: step['usuario'] } : {}),
  ...(typeof step['pin'] === 'string' ? { pin: step['pin'] } : {}),
  ...(typeof step['motivo'] === 'string' ? { motivo: step['motivo'] } : {}),
});

/** Primera entidad de la memoria que no sea una clave ignorada (ver `clavesIgnoradasEnMemoria`). */
export const foco = (m: MemoriaIntencion, ignoradas: readonly string[] = CLAVES_IGNORADAS_EN_MEMORIA): { tipo: string; id: string } | undefined => {
  const e = [...m.entidades].filter(([k]) => !ignoradas.includes(k))[0];
  return e ? { tipo: e[0].replace(/_id$/, ''), id: e[1] } : undefined;
};
