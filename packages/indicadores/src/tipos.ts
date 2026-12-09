import type { SalidaMetricas } from '@agentic-erp/mcp-contract';

/** Versión de la API del Banco Central. Se fija porque el organismo dio de baja las anteriores. */
export const VERSION_API_BCRA = 'v4.0';
export const URL_BASE_BCRA = `https://api.bcra.gob.ar/estadisticas/${VERSION_API_BCRA}/monetarias`;
export const ORIGEN_BCRA = `Banco Central de la República Argentina, API de Estadísticas Monetarias ${VERSION_API_BCRA}`;

/** Lista cerrada de indicadores que acepta la tool. */
export const INDICADORES = ['inflacion_mensual', 'inflacion_interanual'] as const;
export type IndicadorId = (typeof INDICADORES)[number];

export interface DefIndicador {
  id: IndicadorId;
  /** Id de la variable en la API del Banco Central. */
  serie_id: number;
  etiqueta: string;
  /** Rango razonable en porcentaje: un valor fuera de él se rechaza como respuesta inválida. */
  min: number;
  max: number;
}

export const DEFINICIONES: Record<IndicadorId, DefIndicador> = {
  inflacion_mensual: { id: 'inflacion_mensual', serie_id: 27, etiqueta: 'Inflación mensual', min: -20, max: 200 },
  inflacion_interanual: { id: 'inflacion_interanual', serie_id: 28, etiqueta: 'Inflación interanual', min: -50, max: 10_000 },
};

export type Procedencia = 'en_vivo' | 'cache' | 'valor_fijo';

/** Lo que una fuente devuelve: solo números, fechas y valores de listas cerradas. Nunca texto de la fuente. */
export interface LecturaIndicador {
  indicador: IndicadorId;
  serie_id: number;
  /** Porcentaje como string decimal, por ejemplo "2.2". */
  valor: string;
  /** Fecha del dato tal como la informa la fuente (AAAA-MM-DD). No es la fecha de publicación. */
  fecha: string;
  /** Cuándo se obtuvo el dato de la fuente (ISO 8601 UTC). */
  obtenido_en: string;
  url: string;
}

/** Punto de extensión: cualquier fuente (el Banco Central, el archivo del INDEC, un valor fijo) cumple esta interfaz. */
export interface FuenteIndicador {
  /** `valor_fijo` no usa la red y no se cachea; `en_vivo` la usa y su último valor bueno se guarda. */
  readonly tipo: 'en_vivo' | 'valor_fijo';
  consultar(indicador: IndicadorId): Promise<LecturaIndicador>;
}

/** Falla de una fuente. El mensaje es nuestro, nunca texto de la respuesta remota. */
export class ErrorFuente extends Error {
  constructor(
    readonly motivo: 'red' | 'timeout' | 'http' | 'invalida',
    mensaje: string,
  ) {
    super(mensaje);
    this.name = 'ErrorFuente';
  }
}

/** Salida de `consultar_indicador`: la forma de métricas del contrato (la hidrata `KpiTiles`) más la procedencia del dato. */
export interface SalidaIndicador extends SalidaMetricas {
  indicador: IndicadorId;
  serie_id: number;
  unidad: '%';
  fuente_url: string;
  /** Cuándo se obtuvo el dato de la fuente (igual a `fuente.actualizado_en`). La fuente no informa la fecha de publicación. */
  fecha_consulta: string;
  procedencia: Procedencia;
  /** true si la fuente no contestó y se responde con el último valor bueno guardado. */
  viejo: boolean;
}
