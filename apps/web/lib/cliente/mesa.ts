import type { ResultadoConfirmacion } from '@/components/genui/tipos';

type Obj = Record<string, unknown>;

/** Un componente dibujado en la mesa: el sobre tal como llego (dato no confiable, lo valida el renderer). */
export interface ItemMesa {
  id: string;
  sobre: Obj;
  intentId: string;
  /** Rol con el que se pidio: las acciones de este componente salen con el mismo rol (la propuesta vive en su sesion). */
  rol: string;
  /** Solo para la ConfirmationCard: lo que el servidor contesto a su confirmacion. */
  resultado?: ResultadoConfirmacion;
}

export interface EstadoMesa {
  items: ItemMesa[];
  /** Sobres `ui.toast` del ultimo turno. */
  avisos: Obj[];
  /** Sube en cada cambio: sirve para detectar novedades en una pestana que no se esta viendo. */
  version: number;
}

export const MESA_VACIA: EstadoMesa = { items: [], avisos: [], version: 0 };

/** Que provoco los sobres: una frase nueva o una accion sobre un componente de la mesa. */
export type Origen = { tipo: 'entrada' } | { tipo: 'accion'; accionId: string; intentId: string; /** El mensaje llevaba una confirmacion (token + clave). */ confirma: boolean };

const texto = (v: unknown): string => (typeof v === 'string' ? v : '');
const datosDe = (s: Obj): Obj => (typeof s['data'] === 'object' && s['data'] !== null ? (s['data'] as Obj) : {});
const esRender = (s: Obj): boolean => (s['type'] === 'ui.render' || s['type'] === 'ui.update') && s['slot'] !== 'toast';

/** Mensaje del toast del servidor (el texto que explica el rechazo o el exito). */
export const mensajeDeToast = (toast: Obj): string => texto(datosDe(toast)['mensaje']);

/**
 * Deduce el resultado de una ConfirmationCard a partir de los sobres que volvieron a una accion suya.
 *   confirmar + ui.dismiss de la tarjeta     -> confirmada (con el mensaje del toast de exito)
 *   confirmar + solo un toast                -> rechazada (el servidor no consumio la propuesta; el mensaje es el del toast)
 *   cancelar  + ui.dismiss                   -> cancelada
 * Devuelve `undefined` si los sobres no dicen nada sobre esa tarjeta.
 */
export function deducirResultado(sobres: readonly Obj[], origen: Origen, intentId: string): ResultadoConfirmacion | undefined {
  if (origen.tipo !== 'accion' || origen.intentId !== intentId) return undefined;
  const cierra = sobres.some((s) => s['type'] === 'ui.dismiss' && s['intent_id'] === intentId && (s['component'] === undefined || s['component'] === 'ConfirmationCard'));
  const toast = sobres.find((s) => s['type'] === 'ui.toast' && s['intent_id'] === intentId);
  if (origen.confirma) {
    if (cierra) {
      const m = toast && datosDe(toast)['nivel'] === 'exito' ? mensajeDeToast(toast) : '';
      return m ? { tipo: 'confirmada', mensaje: m } : { tipo: 'confirmada' };
    }
    if (toast) return { tipo: 'rechazada', mensaje: mensajeDeToast(toast) };
    return undefined;
  }
  if (origen.accionId === 'cancelar' && cierra) return { tipo: 'cancelada' };
  return undefined;
}

/**
 * Aplica a la mesa los sobres de UN turno. Solo mira el slot principal para dibujar componentes; los toasts van a
 * `avisos`. Una frase nueva que produce algo para dibujar reemplaza lo anterior; una que no (p. ej. un aviso) lo deja.
 */
export function reducirTurno(mesa: EstadoMesa, sobres: readonly Obj[], origen: Origen, rol: string): EstadoMesa {
  const renders = sobres.filter(esRender);
  const reemplaza = origen.tipo === 'entrada' && renders.length > 0;
  let items: ItemMesa[] = reemplaza ? [] : mesa.items.map((i) => ({ ...i }));

  for (const s of renders) {
    const intentId = texto(s['intent_id']);
    const nuevo: ItemMesa = { id: texto(s['message_id']), sobre: s, intentId, rol };
    if (s['type'] === 'ui.update') {
      const i = items.findIndex((x) => x.intentId === intentId && x.sobre['component'] === s['component']);
      if (i >= 0) {
        items[i] = nuevo;
        continue;
      }
    }
    items.push(nuevo);
  }

  for (const s of sobres) {
    if (s['type'] !== 'ui.dismiss') continue;
    const intentId = texto(s['intent_id']);
    const componente = s['component'];
    const afectados = items.filter((x) => x.intentId === intentId && (componente === undefined || x.sobre['component'] === componente));
    for (const a of afectados) {
      const r = a.sobre['component'] === 'ConfirmationCard' ? deducirResultado(sobres, origen, intentId) : undefined;
      // La tarjeta confirmada o cancelada queda en la mesa (con su sello o su leyenda); cualquier otro cierre la saca.
      if (r && (r.tipo === 'confirmada' || r.tipo === 'cancelada')) a.resultado = r;
      else items = items.filter((x) => x !== a);
    }
  }

  // Un toast sin cierre en respuesta a una confirmacion es un rechazo corregible: la tarjeta sigue abierta.
  for (const it of items) {
    if (it.sobre['component'] !== 'ConfirmationCard' || it.resultado?.tipo === 'confirmada' || it.resultado?.tipo === 'cancelada') continue;
    const r = deducirResultado(sobres, origen, it.intentId);
    if (r?.tipo === 'rechazada') it.resultado = r;
    else if (origen.tipo === 'accion' && origen.confirma && origen.intentId === it.intentId) delete it.resultado;
  }

  const avisos = sobres.filter((s) => s['type'] === 'ui.toast');
  return { items, avisos, version: mesa.version + 1 };
}
