import type { EventoTraza } from '@agentic-erp/core';
import type { EntradaCatalogo, Recorrido } from '@/lib/servidor/catalogo';
import type { ErrorApi, LineaNdjson, RespuestaCrearSesion, RespuestaGarantias } from '@/lib/servidor/tipos';
import type { MensajeCliente } from '@/generado/tipos';
import { mensajeHello } from '@/lib/genui/mensajes';
import { MESA_VACIA, reducirTurno, type EstadoMesa, type Origen } from './mesa';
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
  resumen?: ResumenTurno;
  avisos: AvisoServidor[];
  /** Frases parecidas, cuando el servidor contesto SIN_GUION. */
  sugerencias: EntradaCatalogo[];
  error?: string;
}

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
}

export interface Dependencias {
  fetch: typeof fetch;
  ahora: () => number;
}

class SesionReiniciada extends Error {}

const INICIAL: EstadoApp = { fase: 'iniciando', turnos: [], mesa: MESA_VACIA, traza: [], avisosMesa: [], ocupado: false, puedeReenviar: false, generacion: 0 };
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
    this.poner({ ...INICIAL, generacion: this.estado.generacion, ...(aviso ? { avisoSesion: aviso } : {}) });
    await this.iniciar();
  }

  private async crearSesion(): Promise<void> {
    try {
      const res = await this.deps.fetch('/api/sesion', { method: 'POST' });
      if (!res.ok) throw new Error((await errorDe(res)).mensaje);
      const sesion = (await res.json()) as RespuestaCrearSesion;
      this.ajustarDesfase(sesion.horaServidor);
      this.poner({ fase: 'lista', sesion, generacion: this.estado.generacion + 1 });
      await this.enviarCrudo(ROL_HELLO, mensajeHello());
    } catch (e) {
      this.iniciando = undefined;
      this.poner({ fase: 'error', error: e instanceof Error && e.message ? e.message : 'No se pudo crear la sesión de demo. Probá de nuevo.' });
    }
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

  private async correrTurno(p: { tipo: Turno['tipo']; texto: string; rol: string; mensaje: MensajeCliente; origen: Origen }, reintento = false): Promise<void> {
    const id = ++this.contadorTurnos;
    const turno: Turno = { id, tipo: p.tipo, rol: p.rol, texto: p.texto, estado: 'en-curso', avisos: [], sugerencias: [] };
    const sobres: Obj[] = [];
    const eventos: EventoTraza[] = [];
    const avisos: AvisoServidor[] = [];
    this.poner({ ocupado: true, rol: p.rol, avisoSesion: reintento ? this.estado.avisoSesion : undefined, turnos: [...this.estado.turnos, turno], avisosMesa: [] });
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
      const sugerencias = avisos.some((a) => a.codigo === 'SIN_GUION') && this.estado.sesion ? sugerirFrases(p.texto, this.estado.sesion.guiones) : [];
      this.poner({ mesa, avisosMesa: avisos.filter((a) => a.codigo === 'CONFIRMACION_REPETIDA'), puedeReenviar: this.ultimaConfirmacion !== undefined && mesa.items.some((i) => i.resultado?.tipo === 'confirmada') });
      actualizarTurno({ estado: 'listo', resumen: resumirTraza(eventos), avisos: avisos.filter((a) => a.codigo !== 'CONFIRMACION_REPETIDA'), sugerencias });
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
      this.poner({ ocupado: false });
    }
  }

  /** El servidor contesto 410: se avisa, se crea otra sesion sola y, si era una frase, se reintenta una vez. */
  private async recuperarDeReinicio(p: { tipo: Turno['tipo']; texto: string; rol: string; mensaje: MensajeCliente; origen: Origen }, reintento: boolean): Promise<void> {
    const turnos = this.estado.turnos.map((t) => (t.estado === 'en-curso' ? { ...t, estado: 'error' as const, error: 'La sesión de demo se reinició antes de responder.' } : t));
    this.iniciando = undefined;
    this.ultimaConfirmacion = undefined;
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
