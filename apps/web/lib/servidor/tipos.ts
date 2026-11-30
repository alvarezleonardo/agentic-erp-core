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
