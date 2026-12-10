import type { EventoTraza } from '@agentic-erp/core';
import type { EntradaCatalogo, Recorrido } from './catalogo';
import type { EstadoModoReal } from './modoReal';

/** Cuerpo de error de toda la API. Nunca lleva stack traces. */
export interface ErrorApi {
  codigo: string;
  mensaje: string;
}

/** Una linea del NDJSON de `POST /api/sesion/[id]/mensaje`. */
export type LineaNdjson =
  | { tipo: 'traza'; evento: EventoTraza }
  | { tipo: 'sobre'; sobre: Record<string, unknown> }
  | { tipo: 'aviso'; codigo: string; mensaje: string }
  /** Cierra el turno e informa la hora del ERP sintetico de la sesion (ISO) para que la pantalla calcule su desfase. */
  | { tipo: 'fin'; horaServidor: string };

export type PrioridadAviso = 'alta' | 'media' | 'baja';

/** Lo que el servidor recomienda hacer con un aviso. El cliente lo manda de vuelta tal cual: no arma tool ni args. */
export interface AccionAviso {
  /** `${avisoId}#${n}`: identifica la accion para marcarla ocupada o hecha. */
  id: string;
  tipo: 'preparar' | 'ver';
  etiqueta: string;
  tool: string;
  args: Record<string, unknown>;
  rol: string;
  detalle?: string;
}

/** Un aviso del parte: una fila de `alertas_del_dia` (calculada por el servidor con reglas fijas) mas lo que se recomienda hacer. */
export interface AvisoParte {
  id: string;
  prioridad: PrioridadAviso;
  titulo: string;
  porQue: string;
  area: string;
  referencia: string;
  acciones: AccionAviso[];
}

/** La revision automatica que el servidor corre al abrir la sesion, sin que nadie escriba. */
export type ParteDelDia =
  | {
      estado: 'listo';
      /** Fecha del ERP sintetico, DD/MM/YYYY. */
      fecha: string;
      avisos: AvisoParte[];
      /** Eventos de traza de la corrida, ya redactados y marcados con `iniciada_por: 'servidor'`. */
      traza: EventoTraza[];
    }
  | { estado: 'error'; mensaje: string };

/** Una recomendacion que recuerda el especialista, tal como sale de la foto exportada de su memoria (identificadores y fechas: nada de texto libre). */
export interface RecuerdoVista {
  /** Codigo de la situacion (`deposito_con_diferencia`). */
  situacion: string;
  /** Nombre legible de la situacion; si no se conoce, el mismo codigo. */
  etiqueta: string;
  /** DD/MM/YYYY. */
  fecha: string;
  desenlace: 'pendiente' | 'aceptada' | 'rechazada' | 'ignorada' | 'vencida';
  /** Tool a la que llevaba la accion, si tenia una. */
  tool?: string;
}

export interface PreferenciaVista {
  clave: string;
  etiqueta: string;
  valor: string;
  /** El valor no esta guardado: es el que se usa por defecto. */
  porDefecto: boolean;
}

/** Lo que recuerda el especialista de tesoreria en esta sesion de demo: la foto de su memoria, lista para mostrar. */
export interface MemoriaVista {
  recuerdos: RecuerdoVista[];
  preferencias: PreferenciaVista[];
}

/**
 * Como termino la ultima ronda del especialista:
 * - `sin_revisar`: todavia no corrio ninguna ronda en esta sesion (los especialistas, salvo tesoreria, corren a pedido).
 * - `revisando`: la ronda todavia corre (solo con modelo real).
 * - `recomendacion`: hay una recomendacion pendiente (`recomendacion`).
 * - `resuelta`: la recomendacion de la ronda ya se acepto o se descarto (`desenlace`).
 * - `sin_situaciones`: el calculo del servidor no encontro nada. `silenciadas`: todo lo que encontro lo descarto la persona hace poco.
 * - `sin_novedades`: el modelo dijo que no habia nada para avisar. `memoria_borrada`: la persona borro la memoria. `error`: la ronda no pudo completarse.
 */
export type EstadoEspecialista = 'sin_revisar' | 'revisando' | 'recomendacion' | 'resuelta' | 'sin_situaciones' | 'silenciadas' | 'sin_novedades' | 'memoria_borrada' | 'error';

/** Un especialista del catalogo, tal como lo lista la API: el nombre (clave de las rutas y de la memoria) y el titulo para mostrar. */
export interface EspecialistaListado {
  nombre: string;
  titulo: string;
}

export interface VistaEspecialista {
  /** Nombre del especialista en el catalogo (`tesoreria`, `compras`...). */
  nombre: string;
  /** Titulo para mostrar (`Tesorería`). */
  titulo: string;
  estado: EstadoEspecialista;
  /** Solo en `recomendacion`: prioridad de la recomendacion pendiente. */
  prioridad?: PrioridadAviso;
  /** Cuantas veces corrio la ronda en esta sesion. */
  rondas: number;
  /** Con que modelo corre: el guion de la demo o un modelo real (solo en local). */
  modelo: 'guionado' | 'real';
  /** Solo en `recomendacion`: el sobre `Recommendation` tal como salio del nucleo. */
  recomendacion?: { sobre: Record<string, unknown>; intentId: string; id: string };
  /** Solo en `resuelta`. */
  desenlace?: 'aceptada' | 'descartada';
  /** Situaciones que el servidor detecto y la memoria silencio por un rechazo reciente. */
  silenciadas: { situacion: string; etiqueta: string }[];
  silencioDias: number;
  memoria: MemoriaVista;
  /** Solo en `error`. */
  mensaje?: string;
  /** Eventos de traza de la ronda, redactados y marcados con `iniciada_por: 'servidor'`. Solo en las respuestas que corren una ronda. */
  traza?: EventoTraza[];
}

/** Respuesta de `GET /api/sesion/[id]/especialista/[nombre]`, de `POST .../[nombre]/ronda` y de `DELETE .../[nombre]/memoria`. */
export interface RespuestaEspecialista {
  especialista: VistaEspecialista;
}

/** Respuesta de `POST /api/sesion`. */
export interface RespuestaCrearSesion {
  sesionId: string;
  roles: string[];
  /** Con que usuario del ERP sintetico se actua en cada rol (dato de demostracion). */
  usuarios: { rol: string; usuario: string }[];
  /** Hora actual del reloj del ERP sintetico de la sesion (ISO). */
  horaServidor: string;
  guiones: EntradaCatalogo[];
  recorridos: Recorrido[];
  /** Datos del ERP sintetico, pensados para mostrarse como pista. */
  credencialesDemo: { rol: string; usuario: string; pin: string };
  modoReal: EstadoModoReal & { activo: boolean };
  /** Cuanto tiempo de inactividad aguanta la sesion antes de vencer. */
  vencimientoMs: number;
  limiteDeMensajes: number;
  /** Revision automatica del dia (`alertas_del_dia`), corrida al crear la sesion. */
  parte: ParteDelDia;
  /** Los especialistas del catalogo, en orden. Salen del catalogo del ejemplo, no de una lista de la web. */
  especialistas: EspecialistaListado[];
  /** Ronda del especialista de tesoreria, corrida por el servidor al abrir la sesion (sin persona, sin contar como mensaje). Los demas corren a pedido. */
  especialista: VistaEspecialista;
}

/** Respuesta de `POST /api/sesion/[id]/revision`. */
export interface RespuestaRevision {
  parte: ParteDelDia;
}

export interface GarantiaVerificada {
  id: string;
  texto: string;
  ok: boolean;
}

/** Respuesta de `GET /api/sesion/[id]/garantias`: solo booleanos, textos y contadores. */
export interface RespuestaGarantias {
  garantias: GarantiaVerificada[];
  todasOk: boolean;
  escriturasConfirmadas: number;
  llamadasAlModelo: number;
  turnos: number;
}
