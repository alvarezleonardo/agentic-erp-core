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
