import { HOY } from '@ejemplo/erp-sintetico';
import { INICIADA_POR_SERVIDOR, type EventoTraza } from '@agentic-erp/core';
import type { SesionWeb } from './sesiones';
import type { AccionAviso, AvisoParte, ParteDelDia, PrioridadAviso } from './tipos';

type Obj = Record<string, unknown>;

const esObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const texto = (v: unknown): string => (typeof v === 'string' ? v : '');
const PRIORIDADES: readonly string[] = ['alta', 'media', 'baja'];

/** Rol con el que corre la revision: `alertas_del_dia` es de lectura, abierta a todos los roles, asi que va con el de menos permisos. */
export const ROL_REVISION = 'lectura';
/** Valor de `iniciada_por` en cada evento de traza de la corrida que arranca el servidor sin persona: la marca la pone el nucleo (`@agentic-erp/core`). */
export { INICIADA_POR_SERVIDOR };
export const TEXTO_REVISION = 'Revisión automática del día (sin persona)';

/** `2026-03-31` -> `31/03/2026`. */
export const fechaLegible = (iso: string): string => iso.split('-').reverse().join('/');

/**
 * Corre `alertas_del_dia` como una corrida iniciada por el servidor, por el camino normal del orquestador (modo directo `comando`:
 * mismas herramientas y permisos, sin modelo). No cuenta como turno de la persona. Sus eventos de traza llevan `iniciada_por: 'servidor'` (la marca viene del nucleo, por corrida)
 * y quedan en la misma traza que se audita; no incluye ningun token ni credencial (no hay propuestas en una lectura).
 * Devuelve `estado: 'error'` si el orquestador no devolvio una tabla; nunca lanza.
 */
export async function revisionAutomatica(sw: SesionWeb): Promise<ParteDelDia> {
  const eventos: EventoTraza[] = [];
  const retirar = sw.traza.suscribir((e) => eventos.push(e));
  try {
    const sobres = (await sw.sesionDe(ROL_REVISION).manejar({ v: '1.1', type: 'user.input', message_id: `m_rev_${Date.now().toString(36)}`, text: TEXTO_REVISION, comando: { tool: 'alertas_del_dia', args: {} } }, { iniciadaPor: INICIADA_POR_SERVIDOR })) as Obj[];
    for (const e of eventos) sw.trazaEmitida += `${JSON.stringify(e)}\n`;
    const tabla = sobres.find((s) => s['component'] === 'DataTable' && (s['type'] === 'ui.render' || s['type'] === 'ui.update'));
    const datos = tabla && esObj(tabla['data']) ? tabla['data'] : undefined;
    if (!datos || !Array.isArray(datos['filas'])) {
      const error = sobres.find((s) => s['component'] === 'ErrorNotice');
      const detalle = error && esObj(error['data']) ? texto(error['data']['mensaje']) : '';
      return { estado: 'error', mensaje: detalle || 'El servidor no devolvió la lista de avisos.' };
    }
    const acciones = sw.despliegue.erp.accionesRecomendadasDelDia();
    const avisos: AvisoParte[] = [];
    for (const fila of datos['filas']) {
      if (!esObj(fila)) continue;
      const id = texto(fila['alerta_id']);
      const prioridad = texto(fila['prioridad']);
      if (!id || !PRIORIDADES.includes(prioridad)) continue;
      avisos.push({
        id,
        prioridad: prioridad as PrioridadAviso,
        titulo: texto(fila['alerta']),
        porQue: texto(fila['por_que']),
        area: texto(fila['area']),
        referencia: texto(fila['referencia']),
        acciones: (acciones[id] ?? []).map<AccionAviso>((a, n) => ({ id: `${id}#${n}`, tipo: a.tipo, etiqueta: a.etiqueta, tool: a.tool, args: a.args, rol: a.rol, ...(a.detalle ? { detalle: a.detalle } : {}) })),
      });
    }
    return { estado: 'listo', fecha: fechaLegible(HOY), avisos, traza: eventos };
  } catch (e) {
    console.error('[web] fallo la revision automatica:', e instanceof Error ? e.message : 'error desconocido');
    return { estado: 'error', mensaje: 'No se pudo completar la revisión automática.' };
  } finally {
    retirar();
  }
}
