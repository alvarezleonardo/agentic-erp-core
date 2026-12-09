import * as validadores from '@/generado/validadores';
import type { Validador } from '@/generado/validadores';
import type { SobreGenUi, MensajeCliente } from '@/generado/tipos';
import type * as T from '@/generado/tipos';
import { camposOcultos, componentesSoportados } from './procedencia';

/** Datos de cada componente (version 1), tal como los valida el schema. */
export interface DatosPorComponente {
  ConfirmationCard: T.ConfirmationCardV1Data;
  KpiTiles: T.KpiTilesV1Data;
  TrendChart: T.TrendChartV1Data;
  DataTable: T.DataTableV1Data;
  DetailCard: T.DetailCardV1Data;
  FormCard: T.FormCardV1Data;
  Clarification: T.ClarificationV1Data;
  ErrorNotice: T.ErrorNoticeV1Data;
  StatusToast: T.StatusToastV1Data;
  Recommendation: T.RecommendationV1Data;
}
export type NombreComponente = keyof DatosPorComponente;

export const COMPONENTES_SOPORTADOS: Readonly<Record<string, number[]>> = componentesSoportados();

const todos = validadores as unknown as Record<string, Validador | undefined>;

const errores = (v: Validador): string[] =>
  (v.errors ?? []).map((e) => {
    const extra = e.params && 'additionalProperty' in e.params ? ` (${String(e.params['additionalProperty'])})` : '';
    return `${e.instancePath || '(raiz)'} ${e.message ?? 'invalido'}${extra}`;
  });

export interface ResultadoValidacion {
  ok: boolean;
  errores: string[];
}

function correr(v: Validador | undefined, dato: unknown, que: string): ResultadoValidacion {
  if (!v) return { ok: false, errores: [`No hay validador para ${que}`] };
  const ok = v(dato) as boolean;
  return { ok, errores: ok ? [] : errores(v) };
}

export const validarSobre = (dato: unknown): ResultadoValidacion => correr(todos['sobre'], dato, 'el sobre');
export const validarMensajeCliente = (dato: unknown): ResultadoValidacion => correr(todos['mensajeCliente'], dato, 'el mensaje de la pantalla');
export const validarDatos = (nombre: string, version: number, data: unknown): ResultadoValidacion => correr(todos[`${nombre}_v${version}`], data, `${nombre} v${version}`);

const esObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Saca de `data` los campos `x-hidden` (en cualquier nivel) y los devuelve aparte: la pantalla no los dibuja ni los pone en el DOM. */
export function separarOcultos(nombre: string, version: number, data: Record<string, unknown>): { visible: Record<string, unknown>; ocultos: Record<string, unknown> } {
  const visible: Record<string, unknown> = JSON.parse(JSON.stringify(data)) as Record<string, unknown>;
  const ocultos: Record<string, unknown> = {};
  for (const ruta of camposOcultos(nombre, version)) {
    const partes = ruta.split('.');
    const ultimo = partes.pop() as string;
    let cursor: unknown = visible;
    for (const p of partes) cursor = esObj(cursor) ? cursor[p.replace(/\[\]$/, '')] : undefined;
    if (esObj(cursor) && ultimo in cursor) {
      ocultos[ruta] = cursor[ultimo];
      delete cursor[ultimo];
    }
  }
  return { visible, ocultos };
}

export type ResultadoAnalisis =
  | { ok: true; contenido: false; sobre: SobreGenUi }
  | { ok: true; contenido: true; sobre: SobreGenUi; nombre: NombreComponente; version: number; data: unknown; ocultos: Record<string, unknown> }
  | { ok: false; motivo: 'sobre_invalido' | 'componente_desconocido' | 'version_desconocida' | 'datos_invalidos'; detalle: string[] };

/**
 * Valida un sobre (dato no confiable) contra el schema del sobre y de su componente, y lo deja listo para dibujar.
 * `ui.dismiss` y `agent.status` son validos pero no llevan nada que dibujar (`contenido: false`).
 */
export function analizarSobre(entrada: unknown): ResultadoAnalisis {
  const s = validarSobre(entrada);
  if (!s.ok) return { ok: false, motivo: 'sobre_invalido', detalle: s.errores };
  const sobre = entrada as SobreGenUi;
  if (sobre.type !== 'ui.render' && sobre.type !== 'ui.update' && sobre.type !== 'ui.toast') return { ok: true, contenido: false, sobre };
  const nombre = sobre.component as string;
  const version = sobre.component_version as number;
  const versiones = COMPONENTES_SOPORTADOS[nombre];
  if (!versiones) return { ok: false, motivo: 'componente_desconocido', detalle: [`El componente ${nombre} no existe en este catalogo`] };
  if (!versiones.includes(version)) return { ok: false, motivo: 'version_desconocida', detalle: [`${nombre} v${version} no esta soportado (soportadas: ${versiones.join(', ')})`] };
  const d = validarDatos(nombre, version, sobre.data);
  if (!d.ok) return { ok: false, motivo: 'datos_invalidos', detalle: d.errores };
  const { visible, ocultos } = separarOcultos(nombre, version, sobre.data as Record<string, unknown>);
  return { ok: true, contenido: true, sobre, nombre: nombre as NombreComponente, version, data: visible, ocultos };
}

export type { MensajeCliente, SobreGenUi };
