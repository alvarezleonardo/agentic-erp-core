import { esConfirmar, stepUpDe, type StepUp } from '@agentic-erp/mcp-contract';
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
  /**
   * Busca una lectura por `source_id` entre las de la MISMA corrida (misma intención): devuelve `undefined` si el id no existe o es de otra
   * corrida. Lo arma el Compositor; así un hidratador puede combinar varias lecturas sin salir de la corrida.
   */
  fuenteDeLaCorrida?: (id: string) => Fuente | undefined;
}

/** Un dato de `data` que el hidratador no usó (el Compositor lo deja en `descartes` y el runner en la traza). */
export interface DescarteHidratacion {
  campo: string;
  motivo: 'fuente_adicional_invalida' | 'evidencia_completa';
}

export interface Hidratado {
  /** Lo que el servidor puso en `data` (pisa cualquier cosa que escriba el modelo). */
  fuente: Obj;
  acciones?: AccionCatalogo[];
  error?: string;
  /** Lo que el modelo pidió y el hidratador no pudo usar. */
  descartes?: DescarteHidratacion[];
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

/** Máximo de valores de evidencia que admite el schema de `Recommendation`. */
export const MAX_EVIDENCIA = 8;
/** Cuántas lecturas adicionales puede nombrar el modelo y cuántos valores aporta cada una. */
export const MAX_FUENTES_ADICIONALES = 4;
export const MAX_EVIDENCIA_POR_FUENTE_ADICIONAL = 3;

const ID_FUENTE = /^[A-Za-z0-9_-]{1,64}$/;
const VALOR_EVIDENCIA = /^(-?[0-9]+(\.[0-9]+)?|[0-9]{4}-[0-9]{2}-[0-9]{2})$/;
const FECHA_HORA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
const TIPOS_EVIDENCIA = new Set(['moneda', 'cantidad', 'porcentaje']);
const recortarTexto = (s: string, max: number): string => (s.length <= max ? s : `${s.slice(0, max - 1)}…`);

/**
 * Valores de evidencia que se pueden armar con una lectura de la corrida que tiene forma de métricas (`kpis` y `fuente` con
 * `origen` y `actualizado_en`). Todo sale de la lectura: el modelo solo la nombró. Devuelve `undefined` si la lectura no tiene esa forma.
 * Un KPI que no calza con el schema de la evidencia (por ejemplo `minutos`) se saltea; el resto se conserva.
 */
export function evidenciaDeMetricas(f: Fuente): Obj[] | undefined {
  const s = f.salida;
  if (f.kind !== 'tool' || !Array.isArray(s['kpis']) || !esObjeto(s['fuente'])) return undefined;
  const origen = s['fuente']['origen'];
  const actualizado = s['fuente']['actualizado_en'];
  if (typeof origen !== 'string' || !origen.trim() || typeof actualizado !== 'string' || !FECHA_HORA.test(actualizado) || !Number.isFinite(Date.parse(actualizado))) return undefined;
  const periodo = esObjeto(s['periodo']) && typeof s['periodo']['etiqueta'] === 'string' ? s['periodo']['etiqueta'] : undefined;
  // Un dato que la fuente marca como viejo (último valor bueno guardado) se rotula así: no se presenta como actual.
  const marca = s['viejo'] === true ? ' (dato viejo)' : '';
  const items: Obj[] = [];
  for (const k of s['kpis']) {
    if (!esObjeto(k) || !esObjeto(k['valor']) || typeof k['etiqueta'] !== 'string' || !k['etiqueta'].trim()) continue;
    const v = k['valor'];
    const tipo = v['tipo'];
    if (typeof tipo !== 'string' || !TIPOS_EVIDENCIA.has(tipo) || typeof v['valor'] !== 'string' || !VALOR_EVIDENCIA.test(v['valor'])) continue;
    if (tipo === 'moneda' && !(typeof v['moneda'] === 'string' && /^[A-Z]{3}$/.test(v['moneda']))) continue;
    const sufijo = `${periodo ? ` (${periodo})` : ''}${marca}`;
    const etiqueta = sufijo && k['etiqueta'].length + sufijo.length <= 60 ? `${k['etiqueta']}${sufijo}` : recortarTexto(`${k['etiqueta']}${marca}`, 60);
    items.push({ etiqueta, valor: { tipo, valor: v['valor'], ...(tipo === 'moneda' ? { moneda: v['moneda'] } : {}) }, fuente: { origen: recortarTexto(origen.trim(), 120), actualizado_en: actualizado } });
    if (items.length >= MAX_EVIDENCIA_POR_FUENTE_ADICIONAL) break;
  }
  return items.length ? items : undefined;
}

/** Texto seguro para dejar en la traza: un id de lectura con su forma, o una marca si el modelo mandó cualquier otra cosa. */
const idParaTraza = (v: unknown): string => (typeof v === 'string' && ID_FUENTE.test(v) ? v : '(invalido)');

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
    const descartes: DescarteHidratacion[] = [];
    // Evidencia de otras lecturas de la corrida: el modelo nombra el `source_id`; los valores, el origen y la fecha salen de la lectura.
    const nombradas = ctx.data?.['fuentes_adicionales'];
    if (nombradas !== undefined) {
      const base = Array.isArray(fuente['evidencia']) ? (fuente['evidencia'] as unknown[]) : [];
      const evidencia: unknown[] = [...base];
      const vistos = new Set<string>([f.id]);
      const ids = Array.isArray(nombradas) ? nombradas : [nombradas];
      for (const [i, id] of ids.entries()) {
        const campo = `fuentes_adicionales.${idParaTraza(id)}`;
        if (typeof id !== 'string' || !ID_FUENTE.test(id) || vistos.has(id)) {
          descartes.push({ campo, motivo: 'fuente_adicional_invalida' });
          continue;
        }
        vistos.add(id);
        if (i >= MAX_FUENTES_ADICIONALES) {
          descartes.push({ campo, motivo: 'evidencia_completa' });
          continue;
        }
        const otra = ctx.fuenteDeLaCorrida?.(id);
        const items = otra ? evidenciaDeMetricas(otra) : undefined;
        if (!items) {
          descartes.push({ campo, motivo: 'fuente_adicional_invalida' });
          continue;
        }
        const lugar = MAX_EVIDENCIA - evidencia.length;
        if (lugar <= 0) {
          descartes.push({ campo, motivo: 'evidencia_completa' });
          continue;
        }
        evidencia.push(...items.slice(0, lugar));
        if (items.length > lugar) descartes.push({ campo, motivo: 'evidencia_completa' });
      }
      fuente['evidencia'] = evidencia;
    }
    // La pantalla no recibe tool ni args: de la acción solo viaja lo que se le dice a la persona. Un destino confirmar_* nunca se ofrece.
    const accion = esObjeto(elegida['accion']) ? elegida['accion'] : undefined;
    const etiqueta = accion?.['etiqueta'];
    const ofrece = typeof etiqueta === 'string' && !(typeof accion?.['tool'] === 'string' && esConfirmar(accion['tool']));
    if (ofrece) fuente['accion'] = { etiqueta };
    return { fuente, acciones: ofrece ? [{ ...ACEPTAR_RECOMENDACION }, { ...DESCARTAR_RECOMENDACION }] : [{ ...DESCARTAR_RECOMENDACION }], ...(descartes.length ? { descartes } : {}) };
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
