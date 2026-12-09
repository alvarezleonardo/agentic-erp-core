import { stepUpDe, type StepUp } from '@agentic-erp/mcp-contract';
import type { Fuente } from './ProposalStore.js';
import { esObjeto, type Obj } from './util.js';

export interface AccionCatalogo {
  id: string;
  label: string;
  kind: 'primary' | 'secondary' | 'ghost' | 'danger';
  confirms?: boolean;
  /**
   * Qué pide la superficie al confirmar, dentro del componente: `motivo` (texto obligatorio), `supervisor` (usuario y credencial de
   * otra persona) o `supervisor_y_motivo`. `autorizacion` es el nombre anterior de `supervisor`.
   */
  step_up?: StepUp | 'autorizacion';
}

export interface ContextoHidratacion {
  ahora: () => Date;
  /** Lo que el modelo mandó en `data` (dato no confiable). Solo sirve para ELEGIR entre registros de la fuente, nunca para completar campos. */
  data?: Obj;
}

export interface Hidratado {
  /** Lo que el servidor puso en `data` (pisa cualquier cosa que escriba el modelo). */
  fuente: Obj;
  acciones?: AccionCatalogo[];
  error?: string;
}

/**
 * Un hidratador arma la `data` de un componente a partir de la salida literal de un tool. Es lo que garantiza que
 * los montos y los datos los ponga el servidor: el modelo solo elige el componente y la fuente.
 */
export interface Hidratador {
  /** Qué fuente espera, para el mensaje de error que ve el modelo. */
  esperada: string;
  acepta(f: Fuente): boolean;
  hidratar(f: Fuente, ctx: ContextoHidratacion): Hidratado;
  /**
   * Campo de `data` con el que el modelo elige un registro de la fuente (p. ej. `recomendacion_id`). Si lo que mandó
   * coincide con lo que hidrató el servidor no se anota como descarte; si no coincide, sí.
   */
  campoSeleccion?: string;
}

const copiar = (salida: Obj, campos: readonly string[]): Obj => {
  const out: Obj = {};
  for (const c of campos) if (salida[c] !== undefined) out[c] = salida[c];
  return out;
};

export const MAX_FILAS_TABLA = 200;

const ConfirmationCard: Hidratador = {
  esperada: 'un preparar_* (una propuesta)',
  acepta: (f) => f.kind === 'proposal',
  hidratar(f, ctx) {
    const s = f.salida;
    const expira = typeof s['expira_en'] === 'string' ? Date.parse(s['expira_en']) : NaN;
    if (Number.isFinite(expira) && expira <= ctx.ahora().getTime()) return { fuente: {}, error: `La propuesta ${f.id} venció; volvé a preparar la operación` };
    const stepUp = stepUpDe(s);
    return {
      fuente: { ...copiar(s, ['proposal_id', 'titulo', 'resumen', 'lineas', 'total', 'advertencias', 'requiere_step_up', 'expira_en', 'confirmation_token']), ...(stepUp !== 'none' ? { step_up: stepUp } : {}) },
      acciones: [
        { id: 'confirmar', label: 'Confirmar', kind: 'primary', confirms: true, ...(stepUp !== 'none' ? { step_up: stepUp } : {}) },
        { id: 'cancelar', label: 'Cancelar', kind: 'ghost' },
      ],
    };
  },
};

const DataTable: Hidratador = {
  esperada: 'una lectura tabular (columnas y filas)',
  acepta: (f) => f.kind === 'tool' && Array.isArray(f.salida['columnas']) && Array.isArray(f.salida['filas']),
  hidratar(f) {
    const filas = f.salida['filas'] as unknown[];
    const out = copiar(f.salida, ['titulo', 'columnas', 'total_filas']);
    out['filas'] = filas.slice(0, MAX_FILAS_TABLA);
    if (filas.length > MAX_FILAS_TABLA) out['truncada'] = true;
    return { fuente: out };
  },
};

const KpiTiles: Hidratador = {
  esperada: 'una lectura de métricas (kpis)',
  acepta: (f) => f.kind === 'tool' && Array.isArray(f.salida['kpis']),
  hidratar: (f) => ({ fuente: copiar(f.salida, ['periodo', 'kpis', 'fuente']) }),
};

const DetailCard: Hidratador = {
  esperada: 'una lectura de detalle (titulo y campos)',
  acepta: (f) => f.kind === 'tool' && typeof f.salida['titulo'] === 'string' && Array.isArray(f.salida['campos']),
  hidratar: (f) => ({ fuente: copiar(f.salida, ['titulo', 'campos']) }),
};

const TrendChart: Hidratador = {
  esperada: 'una lectura de serie (x y series)',
  acepta: (f) => f.kind === 'tool' && Array.isArray(f.salida['x']) && Array.isArray(f.salida['series']),
  hidratar: (f) => ({ fuente: copiar(f.salida, ['unidad', 'x', 'series']) }),
};

/** Etiqueta de la acción de aceptar: la de catálogo, igual para toda recomendación. La etiqueta de lo que se ofrece va en `accion` de la data. */
const ACEPTAR_RECOMENDACION: AccionCatalogo = { id: 'aceptar', label: 'Aceptar', kind: 'primary' };
const DESCARTAR_RECOMENDACION: AccionCatalogo = { id: 'descartar', label: 'Descartar', kind: 'ghost' };

const Recommendation: Hidratador = {
  esperada: 'una lectura de recomendaciones ({ recomendaciones: [...] })',
  acepta: (f) => f.kind === 'tool' && Array.isArray(f.salida['recomendaciones']) && f.salida['recomendaciones'].some(esObjeto),
  campoSeleccion: 'recomendacion_id',
  hidratar(f, ctx) {
    const lista = (f.salida['recomendaciones'] as unknown[]).filter(esObjeto);
    const pedida = ctx.data?.['recomendacion_id'];
    // El modelo elige cuál mostrar; si el id no existe en la fuente o falta, se muestra la primera.
    const elegida = (typeof pedida === 'string' ? lista.find((r) => r['recomendacion_id'] === pedida) : undefined) ?? lista[0];
    if (!elegida) return { fuente: {}, error: `La fuente ${f.id} no trae ninguna recomendación` };
    const fuente = copiar(elegida, ['recomendacion_id', 'especialista', 'prioridad', 'situacion', 'titulo', 'evidencia']);
    // La pantalla no recibe tool ni args: de la acción solo viaja lo que se le dice a la persona.
    const etiqueta = esObjeto(elegida['accion']) ? elegida['accion']['etiqueta'] : undefined;
    if (typeof etiqueta === 'string') fuente['accion'] = { etiqueta };
    return { fuente, acciones: typeof etiqueta === 'string' ? [{ ...ACEPTAR_RECOMENDACION }, { ...DESCARTAR_RECOMENDACION }] : [{ ...DESCARTAR_RECOMENDACION }] };
  },
};

/** Hidratadores de los componentes genéricos. Un despliegue puede sumar los suyos: `{ ...HIDRATADORES_BASE, MiTarjeta }`. */
export const HIDRATADORES_BASE: Readonly<Record<string, Hidratador>> = { ConfirmationCard, DataTable, KpiTiles, DetailCard, TrendChart, Recommendation };

/** Busca el objeto de un resultado de tool que tiene un id (`id`, `*_id`) igual a `id`. */
export function buscarPorId(valor: unknown, id: string): Obj | undefined {
  if (Array.isArray(valor)) {
    for (const x of valor) {
      const r = buscarPorId(x, id);
      if (r) return r;
    }
    return undefined;
  }
  if (!esObjeto(valor)) return undefined;
  for (const [k, v] of Object.entries(valor)) if ((k === 'id' || k.endsWith('_id')) && v === id) return valor;
  for (const v of Object.values(valor)) {
    const r = buscarPorId(v, id);
    if (r) return r;
  }
  return undefined;
}
