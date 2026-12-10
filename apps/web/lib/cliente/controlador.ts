import type { EventoTraza } from '@agentic-erp/core';
import type { EntradaCatalogo, Recorrido } from '@/lib/servidor/catalogo';
import type { AccionAviso, AvisoParte, ErrorApi, LineaNdjson, RespuestaCrearSesion, RespuestaEspecialista, RespuestaGarantias, RespuestaRevision, VistaEspecialista } from '@/lib/servidor/tipos';
import type { MensajeCliente } from '@/generado/tipos';
import { mensajeHello } from '@/lib/genui/mensajes';
import { MESA_VACIA, mensajeDeToast, reducirTurno, type EstadoMesa, type Origen } from './mesa';
import { leerNdjson } from './ndjson';
import { buscarEnCatalogo, textoDeAccion } from './turnos';
import { resumirTraza, type ResumenTurno } from './resumen';
import { sugerirFrases } from './frases';

type Obj = Record<string, unknown>;

export interface AvisoServidor {
  codigo: string;
  mensaje: string;
}

export interface Turno {
  id: number;
  tipo: 'frase' | 'accion';
  rol: string;
  /** Lo que dijo o hizo la persona. Nunca lleva credenciales ni tokens. */
  texto: string;
  estado: 'en-curso' | 'listo' | 'error';
  /** El turno lo pidio la persona tocando una recomendacion del parte del dia (no escribio nada). */
  desdeParte?: boolean;
  /** El turno lo pidio la persona tocando Aceptar o Descartar en la recomendacion de este especialista (no escribio nada). Lleva su nombre. */
  desdeEspecialista?: string;
  resumen?: ResumenTurno;
  avisos: AvisoServidor[];
  /** Frases parecidas, cuando el servidor contesto SIN_GUION. */
  sugerencias: EntradaCatalogo[];
  error?: string;
}

/** Parte del dia en la pantalla: lo que informo el servidor al abrir la sesion o al reintentar la revision. */
export type EstadoParte = { estado: 'cargando' } | { estado: 'listo'; fecha: string; avisos: AvisoParte[] } | { estado: 'error'; mensaje: string };

export interface RecorridoActivo {
  id: string;
  /** Turnos y eventos que ya existian cuando arranco: los pasos se miden desde ahi. */
  turnosAlInicio: number;
  trazaAlInicio: number;
}

export interface EstadoApp {
  fase: 'iniciando' | 'lista' | 'error';
  error?: string;
  sesion?: RespuestaCrearSesion;
  /** Rol con el que se actuo por ultima vez (lo define el guion de la frase). */
  rol?: string;
  turnos: Turno[];
  mesa: EstadoMesa;
  traza: EventoTraza[];
  garantias?: RespuestaGarantias;
  /** Escrituras confirmadas que informo el servidor ANTES del ultimo turno (para mostrar que no cambio). */
  escriturasAntes?: number;
  /** Aviso de servidor para la zona de avisos de la mesa (p. ej. CONFIRMACION_REPETIDA). */
  avisosMesa: AvisoServidor[];
  recorrido?: RecorridoActivo;
  ocupado: boolean;
  /** Aviso de que la sesion se reinicio. */
  avisoSesion?: string;
  /** Hay una confirmacion sin credenciales que se puede reenviar tal cual (recorrido idempotente). */
  puedeReenviar: boolean;
  /** Cuantas veces se creo una sesion (cambia al reiniciar). */
  generacion: number;
  /** Revision automatica del dia (avisos y recomendaciones, todo armado por el servidor). */
  parte: EstadoParte;
  /** Id de la accion del parte que se esta ejecutando ahora. */
  accionEnCurso?: string;
  /** Ids de las acciones del parte cuya propuesta ya se confirmo: salen de resultados reales de confirmacion, no de un clic. */
  accionesHechas: string[];
  /**
   * Los especialistas: lo que informo el servidor de cada uno (ultima ronda, recomendacion pendiente, memoria), por nombre. Al abrir la sesion
   * solo viene resuelto el de tesoreria; el resto figura `sin_revisar` hasta que la persona lo abre o toca Revisar. Vacio hasta abrir la sesion.
   */
  especialistas: Record<string, VistaEspecialista>;
  /** Nombre del especialista que la persona tiene abierto en el selector. */
  especialistaActivo: string;
  /** Rol con el que se acepta o descarta la recomendacion de un especialista. Lo elige la persona; el servidor verifica el permiso de ESE rol. */
  rolEspecialista?: string;
  /** Especialistas con un pedido en curso desde esta pantalla (revisar, borrar la memoria). */
  especialistasOcupados: string[];
  /** "Revisar todos" esta corriendo. */
  revisandoTodos: boolean;
  /** Aviso del servidor sobre la ultima accion de cada especialista (por ejemplo, que el rol no tiene permiso), por nombre. */
  avisosEspecialista: Record<string, string>;
}

export interface Dependencias {
  fetch: typeof fetch;
  ahora: () => number;
  /** Espera entre consultas mientras el especialista revisa en segundo plano. Por defecto, un temporizador. */
  esperar?: (ms: number) => Promise<void>;
}

class SesionReiniciada extends Error {}

/** Rol con el que arranca el selector de la recomendacion del especialista. */
export const ROL_ESPECIALISTA_INICIAL = 'operador';
/** El especialista que se muestra al abrir la sesion: el unico cuya ronda corre sola. */
export const ESPECIALISTA_INICIAL = 'tesoreria';
/** Cada cuanto se consulta al especialista mientras revisa en segundo plano, y cuantas veces como maximo. */
const ESPERA_RONDA_MS = 1_500;
const MAX_CONSULTAS_RONDA = 40;

const INICIAL: EstadoApp = { fase: 'iniciando', turnos: [], mesa: MESA_VACIA, traza: [], avisosMesa: [], ocupado: false, puedeReenviar: false, generacion: 0, parte: { estado: 'cargando' }, accionesHechas: [], rolEspecialista: ROL_ESPECIALISTA_INICIAL, especialistas: {}, especialistaActivo: ESPECIALISTA_INICIAL, especialistasOcupados: [], revisandoTodos: false, avisosEspecialista: {} };
const ROL_HELLO = 'lectura';

/** Mensaje de error de la API (cuerpo `{codigo, mensaje}`) o uno generico. */
async function errorDe(res: Response): Promise<ErrorApi> {
  try {
    const c = (await res.json()) as Partial<ErrorApi>;
    if (typeof c.codigo === 'string' && typeof c.mensaje === 'string') return { codigo: c.codigo, mensaje: c.mensaje };
  } catch {
    // Cuerpo ilegible: se usa el generico.
  }
  return { codigo: 'ERROR', mensaje: 'El servidor no pudo atender el pedido. Probá de nuevo.' };
}

/**
 * Estado y acciones de la pantalla, sin React: habla con la API, lee el NDJSON y mantiene la conversacion, la mesa,
 * la traza y las garantias. La pantalla se suscribe y dibuja. Asi la logica se prueba sin navegador.
 */
export class Controlador {
  private estado: EstadoApp = INICIAL;
  private readonly oyentes = new Set<() => void>();
  private desfaseMs = 0;
  private iniciando: Promise<void> | undefined;
  private contadorTurnos = 0;
  /** Ultima confirmacion SIN credenciales, para reenviarla igual (misma clave de idempotencia). Nunca guarda un step_up. */
  private ultimaConfirmacion: { rol: string; mensaje: MensajeCliente } | undefined;
  /** Comprobantes que salieron de una accion del parte: intent_id del comprobante -> id de la accion. */
  private vinculos = new Map<string, string>();

  constructor(private readonly deps: Dependencias = { fetch: (...a) => globalThis.fetch(...a), ahora: Date.now }) {}

  readonly suscribir = (oyente: () => void): (() => void) => {
    this.oyentes.add(oyente);
    return () => this.oyentes.delete(oyente);
  };

  readonly obtener = (): EstadoApp => this.estado;

  /** Reloj de la pantalla alineado con el del ERP sintetico de la sesion: la cuenta regresiva de la tarjeta es la del servidor. */
  readonly reloj = (): number => this.deps.ahora() + this.desfaseMs;

  private poner(cambios: Partial<EstadoApp>): void {
    this.estado = { ...this.estado, ...cambios };
    for (const o of this.oyentes) o();
  }

  private ajustarDesfase(horaServidor: string | undefined): void {
    const t = horaServidor ? Date.parse(horaServidor) : NaN;
    if (Number.isFinite(t)) this.desfaseMs = t - this.deps.ahora();
  }

  /** Crea la sesion y se presenta con `client.hello`. Llamarla de nuevo mientras corre devuelve la misma promesa. */
  iniciar(): Promise<void> {
    this.iniciando ??= this.crearSesion();
    return this.iniciando;
  }

  /** "Empezar de nuevo": descarta la sesion y arma otra. */
  async reiniciar(aviso?: string): Promise<void> {
    this.iniciando = undefined;
    this.ultimaConfirmacion = undefined;
    this.vinculos = new Map();
    this.poner({ ...INICIAL, generacion: this.estado.generacion, ...(aviso ? { avisoSesion: aviso } : {}) });
    await this.iniciar();
  }

  private async crearSesion(): Promise<void> {
    try {
      const res = await this.deps.fetch('/api/sesion', { method: 'POST' });
      if (!res.ok) throw new Error((await errorDe(res)).mensaje);
      const sesion = (await res.json()) as RespuestaCrearSesion;
      this.ajustarDesfase(sesion.horaServidor);
      this.poner({ fase: 'lista', sesion, generacion: this.estado.generacion + 1, ...this.conParte(sesion.parte) });
      this.poner({ especialistas: this.estadoInicialDeEspecialistas(sesion), especialistaActivo: ESPECIALISTA_INICIAL });
      this.poner(this.conEspecialista(sesion.especialista));
      void this.esperarRonda(sesion.especialista.nombre);
      await this.enviarCrudo(ROL_HELLO, mensajeHello());
    } catch (e) {
      this.iniciando = undefined;
      this.poner({ fase: 'error', error: e instanceof Error && e.message ? e.message : 'No se pudo crear la sesión de demo. Probá de nuevo.' });
    }
  }

  /** Al abrir la sesion: tesoreria viene con su ronda; los demas, `sin_revisar` y sin memoria (todavia no se corrio nada de ellos). */
  private estadoInicialDeEspecialistas(sesion: RespuestaCrearSesion): Record<string, VistaEspecialista> {
    return Object.fromEntries(sesion.especialistas.map((e) => [e.nombre, { nombre: e.nombre, titulo: e.titulo, estado: 'sin_revisar' as const, rondas: 0, modelo: sesion.modoReal.activo ? ('real' as const) : ('guionado' as const), silenciadas: [], silencioDias: 0, memoria: { recuerdos: [], preferencias: [] } }]));
  }

  /** Pasa el parte que informo el servidor al estado y suma a la traza los eventos de la corrida automatica (ya redactados). */
  private conParte(parte: RespuestaRevision['parte']): Pick<EstadoApp, 'parte' | 'traza'> {
    if (parte.estado === 'error') return { parte: { estado: 'error', mensaje: parte.mensaje }, traza: this.estado.traza };
    return { parte: { estado: 'listo', fecha: parte.fecha, avisos: parte.avisos }, traza: [...this.estado.traza, ...parte.traza] };
  }

  /** Pasa la vista de un especialista al estado y suma a la traza los eventos de su ronda (ya redactados, con `iniciada_por: servidor`). */
  private conEspecialista(v: VistaEspecialista): Pick<EstadoApp, 'especialistas' | 'traza'> {
    const { traza, ...vista } = v;
    return { especialistas: { ...this.estado.especialistas, [v.nombre]: vista }, traza: traza?.length ? [...this.estado.traza, ...traza] : this.estado.traza };
  }

  /** Mientras el servidor dice `revisando` (modelo real), consulta ese especialista cada tanto hasta que termina. Con el modelo guionado ya viene resuelta. */
  private async esperarRonda(nombre: string): Promise<void> {
    const generacion = this.estado.generacion;
    for (let i = 0; i < MAX_CONSULTAS_RONDA && this.estado.especialistas[nombre]?.estado === 'revisando' && this.estado.generacion === generacion; i++) {
      await (this.deps.esperar ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms))))(ESPERA_RONDA_MS);
      if (this.estado.generacion !== generacion) return;
      await this.consultarEspecialista(nombre);
    }
  }

  private conAviso(nombre: string, aviso: string | undefined): Pick<EstadoApp, 'avisosEspecialista'> {
    const { [nombre]: _viejo, ...resto } = this.estado.avisosEspecialista;
    return { avisosEspecialista: aviso ? { ...resto, [nombre]: aviso } : resto };
  }

  private async pedirEspecialista(nombre: string, metodo: 'GET' | 'POST' | 'DELETE', ruta: string, conservarAviso = false): Promise<boolean> {
    const sesion = this.estado.sesion;
    if (!sesion) return false;
    const generacion = this.estado.generacion;
    try {
      const res = await this.deps.fetch(`/api/sesion/${encodeURIComponent(sesion.sesionId)}/especialista/${encodeURIComponent(nombre)}${ruta}`, { method: metodo, ...(metodo === 'GET' ? { cache: 'no-store' as const } : {}) });
      if (res.status === 410) throw new SesionReiniciada();
      if (!res.ok) throw new Error((await errorDe(res)).mensaje);
      const vista = ((await res.json()) as RespuestaEspecialista).especialista;
      // Si mientras tanto se reinicio la sesion, la respuesta es de la anterior: se descarta.
      if (this.estado.generacion !== generacion) return false;
      this.poner({ ...this.conEspecialista(vista), ...(conservarAviso ? {} : this.conAviso(nombre, undefined)) });
      return true;
    } catch (e) {
      if (e instanceof SesionReiniciada) {
        await this.reiniciar('La sesión de demo se reinició; empezamos una nueva.');
        return false;
      }
      const sinRed = e instanceof TypeError;
      this.poner(this.conAviso(nombre, sinRed ? 'No se pudo conectar con el servidor. Revisá la conexión y probá de nuevo.' : e instanceof Error && e.message ? e.message : 'No se pudo hablar con el especialista.'));
      return false;
    }
  }

  /** Vuelve a leer del servidor el estado de un especialista, sin correr nada. */
  /** `conservarAviso`: la relectura que sigue a Aceptar o Descartar no borra el aviso que dejo esa accion (por ejemplo, falta de permiso). */
  async consultarEspecialista(nombre: string = this.estado.especialistaActivo, conservarAviso = false): Promise<void> {
    await this.pedirEspecialista(nombre, 'GET', '', conservarAviso);
  }

  private marcarOcupado(nombre: string, ocupado: boolean): void {
    const otros = this.estado.especialistasOcupados.filter((n) => n !== nombre);
    this.poner({ especialistasOcupados: ocupado ? [...otros, nombre] : otros });
  }

  /** Un pedido propio de un especialista (revisar, borrar la memoria): marca ocupado mientras dura. */
  private async conOcupado(nombre: string, pedido: () => Promise<boolean>): Promise<void> {
    if (this.estado.especialistasOcupados.includes(nombre) || this.estado.ocupado || !this.estado.sesion || this.estado.fase !== 'lista') return;
    this.marcarOcupado(nombre, true);
    try {
      await pedido();
    } finally {
      this.marcarOcupado(nombre, false);
    }
  }

  /** "Revisar": el servidor corre la ronda de ese especialista con la memoria de la sesion. No es un mensaje de la persona. */
  async revisarEspecialista(nombre: string = this.estado.especialistaActivo): Promise<void> {
    await this.conOcupado(nombre, () => this.pedirEspecialista(nombre, 'POST', '/ronda'));
  }

  /** "Revisar todos": corre en serie los especialistas que todavia no se revisaron. Los que esperan figuran como `revisando`. */
  async revisarTodos(): Promise<void> {
    if (this.estado.revisandoTodos || this.estado.ocupado || !this.estado.sesion) return;
    const generacion = this.estado.generacion;
    const pendientes = this.estado.sesion.especialistas.map((e) => e.nombre).filter((n) => this.estado.especialistas[n]?.estado === 'sin_revisar');
    if (pendientes.length === 0) return;
    this.poner({ revisandoTodos: true, especialistas: { ...this.estado.especialistas, ...Object.fromEntries(pendientes.map((n) => [n, { ...this.estado.especialistas[n]!, estado: 'revisando' as const }])) } });
    try {
      for (const n of pendientes) {
        if (this.estado.generacion !== generacion) return;
        await this.revisarEspecialista(n);
      }
    } finally {
      if (this.estado.generacion === generacion) {
        // Si algun pedido no corrio (por ejemplo, un turno en curso), no se deja un "revisando" inventado: se relee el estado real.
        for (const n of pendientes) if (this.estado.especialistas[n]?.estado === 'revisando') await this.consultarEspecialista(n);
        this.poner({ revisandoTodos: false });
      }
    }
  }

  /** La persona abre un especialista en el selector. Si todavia no corrio, se lo revisa (corren a pedido). */
  async elegirEspecialista(nombre: string): Promise<void> {
    if (!this.estado.especialistas[nombre]) return;
    this.poner({ especialistaActivo: nombre });
    if (this.estado.especialistas[nombre]?.estado === 'sin_revisar') await this.revisarEspecialista(nombre);
  }

  /** "Borrar lo que recuerda": el servidor borra la memoria de ESE especialista en esta sesion (la de los otros no se toca). */
  async borrarMemoriaEspecialista(nombre: string = this.estado.especialistaActivo): Promise<void> {
    await this.conOcupado(nombre, () => this.pedirEspecialista(nombre, 'DELETE', '/memoria'));
  }

  elegirRolEspecialista(rol: string): void {
    this.poner({ rolEspecialista: rol });
  }

  /**
   * La persona toco Aceptar o Descartar en la recomendacion del especialista abierto. Sale solo el `recomendacion_id` (ya viene en el mensaje, no hay
   * tool ni args) con el rol elegido; el servidor busca la recomendacion, verifica el permiso de ESE rol y, si lo tiene, prepara lo que
   * corresponda por el camino de siempre. Despues se vuelve a leer el estado de ese especialista: el servidor dice si la tarjeta sigue ahi.
   */
  async accionarRecomendacion(mensaje: MensajeCliente): Promise<void> {
    if (this.estado.ocupado || !this.estado.sesion) return;
    const nombre = this.estado.especialistaActivo;
    const area = (this.estado.especialistas[nombre]?.titulo ?? nombre).toLowerCase();
    const m = mensaje as Obj;
    const accion = String(m['action_id']);
    const texto = accion === 'aceptar' ? `Aceptar la recomendación del especialista de ${area}` : accion === 'descartar' ? `Descartar la recomendación del especialista de ${area}` : `Apreté «${accion}» en la recomendación del especialista`;
    await this.correrTurno({ tipo: 'accion', texto, rol: this.estado.rolEspecialista ?? ROL_ESPECIALISTA_INICIAL, mensaje, origen: { tipo: 'entrada' }, desdeEspecialista: nombre });
    if (this.estado.fase === 'lista') await this.consultarEspecialista(nombre, true);
  }

  /** "Reintentar la revision": el servidor vuelve a correr `alertas_del_dia`. La aplicacion sigue usable mientras tanto. */
  async reintentarRevision(): Promise<void> {
    const sesion = this.estado.sesion;
    if (!sesion || this.estado.parte.estado === 'cargando') return;
    this.poner({ parte: { estado: 'cargando' } });
    try {
      const res = await this.deps.fetch(`/api/sesion/${encodeURIComponent(sesion.sesionId)}/revision`, { method: 'POST' });
      if (res.status === 410) throw new SesionReiniciada();
      if (!res.ok) throw new Error((await errorDe(res)).mensaje);
      this.poner(this.conParte(((await res.json()) as RespuestaRevision).parte));
    } catch (e) {
      if (e instanceof SesionReiniciada) {
        await this.reiniciar('La sesión de demo se reinició; empezamos una nueva.');
        return;
      }
      const sinRed = e instanceof TypeError;
      this.poner({ parte: { estado: 'error', mensaje: sinRed ? 'No se pudo conectar con el servidor. Revisá la conexión y probá de nuevo.' : e instanceof Error && e.message ? e.message : 'No se pudo hacer la revisión.' } });
    }
  }

  /**
   * La persona toco una recomendacion del parte. Se manda al servidor la tool y los args TAL CUAL los dio el servidor (modo directo,
   * sin modelo); lo que vuelve (comprobante, tabla o detalle) se dibuja en la mesa por el camino de siempre.
   */
  async accionarDesdeParte(accion: AccionAviso, titulo: string): Promise<void> {
    if (this.estado.ocupado || !this.estado.sesion) return;
    const texto = `${accion.etiqueta}: ${titulo}`.slice(0, 2000);
    const mensaje = { v: '1.1', type: 'user.input', message_id: nuevoId(), text: texto, comando: { tool: accion.tool, args: accion.args } } as MensajeCliente;
    await this.correrTurno({ tipo: 'accion', texto, rol: accion.rol, mensaje, origen: { tipo: 'entrada' }, accionId: accion.id });
  }

  /** Manda un mensaje y consume su NDJSON. Los hooks reciben cada linea apenas llega. */
  private async enviarCrudo(rol: string, mensaje: MensajeCliente, alLinea?: (l: LineaNdjson) => void): Promise<void> {
    const sesion = this.estado.sesion;
    if (!sesion) throw new Error('No hay sesión.');
    const res = await this.deps.fetch(`/api/sesion/${encodeURIComponent(sesion.sesionId)}/mensaje`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rol, mensaje }) });
    if (res.status === 410) throw new SesionReiniciada();
    if (!res.ok) throw new Error((await errorDe(res)).mensaje);
    await leerNdjson(res.body, (l) => {
      if (l.tipo === 'fin') this.ajustarDesfase(l.horaServidor);
      alLinea?.(l);
    });
  }

  private async consultarGarantias(): Promise<void> {
    const sesion = this.estado.sesion;
    if (!sesion) return;
    const res = await this.deps.fetch(`/api/sesion/${encodeURIComponent(sesion.sesionId)}/garantias`, { cache: 'no-store' });
    if (res.status === 410) throw new SesionReiniciada();
    if (!res.ok) return;
    const garantias = (await res.json()) as RespuestaGarantias;
    this.poner({ garantias, escriturasAntes: this.estado.garantias?.escriturasConfirmadas });
  }

  private rolDeLaSesion(): string {
    return this.estado.rol ?? this.estado.sesion?.roles[0] ?? ROL_HELLO;
  }

  /** La persona escribio o eligio una frase. Con el texto exacto de una frase del catalogo se usa SU rol. */
  async enviarFrase(texto: string, rol?: string): Promise<void> {
    const limpio = texto.trim();
    if (!limpio || this.estado.ocupado || !this.estado.sesion) return;
    const entrada = buscarEnCatalogo(limpio, this.estado.sesion.guiones);
    const rolUsado = rol ?? entrada?.rol ?? this.rolDeLaSesion();
    const mensaje = { v: '1.1', type: 'user.input', message_id: nuevoId(), text: limpio.slice(0, 2000) } as MensajeCliente;
    await this.correrTurno({ tipo: 'frase', texto: limpio, rol: rolUsado, mensaje, origen: { tipo: 'entrada' } });
  }

  /** Un mensaje que salio de un componente de la mesa (ui.action, ui.dismissed, respuesta de un formulario). */
  async enviarDesdeComponente(mensaje: MensajeCliente): Promise<void> {
    if (this.estado.ocupado || !this.estado.sesion) return;
    const intentId = typeof (mensaje as Obj)['intent_id'] === 'string' ? ((mensaje as Obj)['intent_id'] as string) : undefined;
    const item = intentId ? this.estado.mesa.items.find((i) => i.intentId === intentId) : undefined;
    const rol = item?.rol ?? this.rolDeLaSesion();
    const m = mensaje as Obj;
    if (mensaje.type === 'ui.action') {
      const confirma = m['confirmation'] !== undefined;
      // Solo se recuerda una confirmacion que no lleva credenciales: nunca se guarda un step_up en memoria.
      const conf = m['confirmation'] as Obj | undefined;
      this.ultimaConfirmacion = confirma && conf && conf['step_up'] === undefined ? { rol, mensaje } : confirma ? undefined : this.ultimaConfirmacion;
      await this.correrTurno({
        tipo: 'accion',
        texto: textoDeAccion(mensaje, item?.sobre),
        rol,
        mensaje,
        origen: { tipo: 'accion', accionId: String(m['action_id']), intentId: intentId ?? '', confirma },
      });
      return;
    }
    const texto = mensaje.type === 'user.input' ? String((m['text'] as string | undefined) ?? '') : 'La persona cerró un componente.';
    await this.correrTurno({ tipo: 'accion', texto, rol, mensaje, origen: { tipo: 'accion', accionId: mensaje.type, intentId: intentId ?? '', confirma: false } });
  }

  /** Reenvia la ultima confirmacion tal cual (mismo mensaje, misma `idempotency_key`). */
  async reenviarConfirmacion(): Promise<void> {
    const u = this.ultimaConfirmacion;
    if (!u || this.estado.ocupado) return;
    const m = u.mensaje as Obj;
    await this.correrTurno({
      tipo: 'accion',
      texto: 'Reenvié la misma confirmación (misma clave de idempotencia)',
      rol: u.rol,
      mensaje: u.mensaje,
      origen: { tipo: 'accion', accionId: String(m['action_id']), intentId: String(m['intent_id']), confirma: true },
    });
  }

  /** Arranca un recorrido guiado y manda su frase. */
  async iniciarRecorrido(recorrido: Recorrido): Promise<void> {
    if (this.estado.ocupado || !this.estado.sesion) return;
    const entrada = this.estado.sesion.guiones.find((g) => g.id === recorrido.guionId);
    if (!entrada) return;
    this.poner({ recorrido: { id: recorrido.id, turnosAlInicio: this.estado.turnos.length, trazaAlInicio: this.estado.traza.length } });
    await this.enviarFrase(entrada.texto, recorrido.rol);
  }

  salirDelRecorrido(): void {
    this.poner({ recorrido: undefined });
  }

  private async correrTurno(p: { tipo: Turno['tipo']; texto: string; rol: string; mensaje: MensajeCliente; origen: Origen; accionId?: string; desdeEspecialista?: string }, reintento = false): Promise<void> {
    const id = ++this.contadorTurnos;
    const turno: Turno = { id, tipo: p.tipo, rol: p.rol, texto: p.texto, estado: 'en-curso', avisos: [], sugerencias: [], ...(p.accionId ? { desdeParte: true } : {}), ...(p.desdeEspecialista ? { desdeEspecialista: p.desdeEspecialista } : {}) };
    const sobres: Obj[] = [];
    const eventos: EventoTraza[] = [];
    const avisos: AvisoServidor[] = [];
    this.poner({ ocupado: true, accionEnCurso: p.accionId, rol: p.rol, avisoSesion: reintento ? this.estado.avisoSesion : undefined, turnos: [...this.estado.turnos, turno], avisosMesa: [] });
    const actualizarTurno = (cambios: Partial<Turno>): void => this.poner({ turnos: this.estado.turnos.map((t) => (t.id === id ? { ...t, ...cambios } : t)) });
    try {
      await this.enviarCrudo(p.rol, p.mensaje, (l) => {
        if (l.tipo === 'traza') {
          eventos.push(l.evento);
          this.poner({ traza: [...this.estado.traza, l.evento] });
        } else if (l.tipo === 'sobre') sobres.push(l.sobre);
        else if (l.tipo === 'aviso') avisos.push({ codigo: l.codigo, mensaje: l.mensaje });
      });
      const mesa = reducirTurno(this.estado.mesa, sobres, p.origen, p.rol);
      if (p.accionId) for (const s of sobres) if (s['component'] === 'ConfirmationCard' && s['type'] === 'ui.render' && typeof s['intent_id'] === 'string') this.vinculos.set(s['intent_id'], p.accionId);
      const sugerencias = avisos.some((a) => a.codigo === 'SIN_GUION') && this.estado.sesion ? sugerirFrases(p.texto, this.estado.sesion.guiones) : [];
      const avisoEspecialista = p.desdeEspecialista ? (mesa.avisos.map(mensajeDeToast).find(Boolean) ?? avisos.find((a) => a.codigo !== 'CONFIRMACION_REPETIDA')?.mensaje) : undefined;
      this.poner({ ...(p.desdeEspecialista ? this.conAviso(p.desdeEspecialista, avisoEspecialista) : {}), mesa, accionesHechas: this.hechasSegun(mesa), avisosMesa: avisos.filter((a) => a.codigo === 'CONFIRMACION_REPETIDA'), puedeReenviar: this.ultimaConfirmacion !== undefined && mesa.items.some((i) => i.resultado?.tipo === 'confirmada') });
      actualizarTurno({ estado: 'listo', resumen: resumirTraza(eventos), avisos: avisos.filter((a) => a.codigo !== 'CONFIRMACION_REPETIDA'), sugerencias });
      // El turno ya termino: lo que sigue (releer las garantias) no tiene que dejar la pantalla "ocupada". Si se esperara, un toque en una opcion
      // que ya se ve (una aclaracion, una accion) caeria en esa ventana y se descartaria sin avisar.
      this.poner({ ocupado: false, accionEnCurso: undefined });
      try {
        await this.consultarGarantias();
      } catch (e) {
        // Si la sesion murio justo despues del turno, se recupera sin repetir la frase (el turno ya se mostro).
        if (e instanceof SesionReiniciada) {
          await this.recuperarDeReinicio(p, true);
          return;
        }
      }
    } catch (e) {
      if (e instanceof SesionReiniciada) {
        await this.recuperarDeReinicio(p, reintento);
        return;
      }
      const sinRed = e instanceof TypeError;
      actualizarTurno({ estado: 'error', error: sinRed ? 'No se pudo conectar con el servidor. Revisá la conexión y probá de nuevo.' : e instanceof Error && e.message ? e.message : 'Algo falló. Probá de nuevo.' });
    } finally {
      this.poner({ ocupado: false, accionEnCurso: undefined });
    }
  }

  /** Acciones del parte cuyo comprobante el servidor confirmo de verdad (resultado `confirmada` de una confirmacion aplicada). Una vez hecha, queda hecha. */
  private hechasSegun(mesa: EstadoMesa): string[] {
    const hechas = new Set(this.estado.accionesHechas);
    for (const item of mesa.items) {
      const accion = this.vinculos.get(item.intentId);
      if (accion && item.resultado?.tipo === 'confirmada') hechas.add(accion);
    }
    return [...hechas];
  }

  /** El servidor contesto 410: se avisa, se crea otra sesion sola y, si era una frase, se reintenta una vez. */
  private async recuperarDeReinicio(p: { tipo: Turno['tipo']; texto: string; rol: string; mensaje: MensajeCliente; origen: Origen; desdeEspecialista?: string }, reintento: boolean): Promise<void> {
    const turnos = this.estado.turnos.map((t) => (t.estado === 'en-curso' ? { ...t, estado: 'error' as const, error: 'La sesión de demo se reinició antes de responder.' } : t));
    this.iniciando = undefined;
    this.ultimaConfirmacion = undefined;
    this.vinculos = new Map();
    this.poner({ ...INICIAL, turnos, generacion: this.estado.generacion, avisoSesion: 'La sesión de demo se reinició; empezamos una nueva.', ocupado: true });
    await this.iniciar();
    if (this.estado.fase !== 'lista') return;
    this.poner({ ocupado: false });
    // Una frase se puede repetir sin riesgo; una accion sobre una propuesta que ya no existe, no.
    if (p.tipo === 'frase' && !reintento) await this.correrTurno({ ...p, rol: p.rol }, true);
  }
}

let n = 0;
function nuevoId(): string {
  const b = new Uint8Array(8);
  globalThis.crypto.getRandomValues(b);
  n++;
  return `m_${Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')}${n.toString(16)}`.slice(0, 40);
}
