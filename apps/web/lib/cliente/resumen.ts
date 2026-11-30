import type { EventoTraza } from '@agentic-erp/core';

/** Lo que paso en un turno, sacado SOLO de los eventos de la traza que mando el servidor. */
export interface ResumenTurno {
  agentes: string[];
  /** Herramientas que pidio el modelo (sin la directiva final de dibujar). */
  herramientas: string[];
  /** Componente que eligio el modelo para mostrar. */
  componente?: string;
  /** Hechos que la persona tiene que saber, en una linea cada uno. */
  hechos: string[];
}

const unicos = (xs: string[]): string[] => [...new Set(xs)];
const texto = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

const CODIGOS_RECHAZO: Record<string, string> = {
  AUTORIZACION_INVALIDA: 'usuario o credencial del supervisor incorrectos',
  STEP_UP_REQUERIDO: 'faltaba la autorización pedida',
  PROPUESTA_EXPIRADA: 'la propuesta venció',
  TOKEN_INVALIDO: 'el token de confirmación no es válido',
  PROPUESTA_YA_CONFIRMADA: 'la propuesta ya estaba confirmada',
  PROPUESTA_NO_ENCONTRADA: 'la propuesta no existe',
  PROPUESTA_NO_VIGENTE: 'la propuesta ya no está vigente',
};

export function resumirTraza(eventos: readonly EventoTraza[]): ResumenTurno {
  const agentes: string[] = [];
  const herramientas: string[] = [];
  const hechos: string[] = [];
  let componente: string | undefined;
  for (const e of eventos) {
    const agente = texto(e['agente']);
    if (agente) agentes.push(agente);
    switch (e.evento) {
      case 'llm_respuesta': {
        const llamadas = Array.isArray(e['llamadas']) ? (e['llamadas'] as unknown[]).filter((x): x is string => typeof x === 'string') : [];
        herramientas.push(...llamadas.filter((n) => n !== 'render_ui'));
        break;
      }
      case 'comando_directo':
        herramientas.push(...[texto(e['tool'])].filter((x): x is string => x !== undefined));
        break;
      case 'directiva_final':
        componente = texto(e['componente']) ?? componente;
        break;
      case 'propuesta_guardada':
        hechos.push('El servidor guardó una propuesta: todavía no se escribió nada.');
        break;
      case 'tool_bloqueada':
        hechos.push(`Herramienta bloqueada por permisos: ${texto(e['tool']) ?? 'desconocida'}.`);
        break;
      case 'llm_error':
        hechos.push('El modelo no pudo responder.');
        break;
      case 'confirmacion_rechazada': {
        const codigo = texto(e['codigo']) ?? 'sin código';
        hechos.push(`El servidor rechazó la confirmación: ${CODIGOS_RECHAZO[codigo] ?? codigo}.`);
        break;
      }
      case 'confirmacion_aplicada':
        hechos.push(e['idempotente'] === true ? 'Confirmación repetida: el servidor devolvió el mismo resultado y no escribió de nuevo.' : 'El servidor aplicó la escritura confirmada.');
        break;
      case 'cancelada_por_persona':
        hechos.push('La propuesta se canceló: no se escribió nada.');
        break;
      default:
    }
  }
  return { agentes: unicos(agentes), herramientas: unicos(herramientas), ...(componente ? { componente } : {}), hechos };
}
