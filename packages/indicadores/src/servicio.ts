import { DEFINICIONES, ORIGEN_BCRA, ErrorFuente, type FuenteIndicador, type IndicadorId, type LecturaIndicador, type Procedencia, type SalidaIndicador } from './tipos.js';
import { periodoDe } from './validar.js';

export interface OpcionesServicio {
  /** Cuánto se reutiliza un valor en vivo antes de consultar de nuevo (por defecto 6 horas). */
  ttlMs?: number;
  ahora?: () => Date;
}

/** Error de la tool con la forma ErrorTool del contrato. */
export class ErrorIndicador extends Error {
  constructor(
    readonly codigo: string,
    mensaje: string,
    readonly accion_sugerida?: string,
  ) {
    super(mensaje);
    this.name = 'ErrorIndicador';
  }
}

/**
 * Pone caché y último valor bueno delante de una fuente. Con una fuente `valor_fijo` responde siempre `valor_fijo`.
 * Con una en vivo: dentro del TTL responde `cache`; vencido, consulta; si la consulta falla responde el último valor
 * bueno marcado como `viejo`; si nunca hubo uno, error del contrato (no inventa un valor).
 */
export class ServicioIndicadores {
  private readonly ultimo = new Map<IndicadorId, LecturaIndicador>();
  private readonly ttlMs: number;
  private readonly ahora: () => Date;

  constructor(
    private readonly fuente: FuenteIndicador,
    opciones: OpcionesServicio = {},
  ) {
    this.ttlMs = opciones.ttlMs ?? 6 * 3_600_000;
    this.ahora = opciones.ahora ?? (() => new Date());
  }

  async consultar(indicador: IndicadorId): Promise<SalidaIndicador> {
    if (this.fuente.tipo === 'valor_fijo') return armar(await this.fuente.consultar(indicador), 'valor_fijo', false);
    const guardado = this.ultimo.get(indicador);
    if (guardado && this.ahora().getTime() - Date.parse(guardado.obtenido_en) < this.ttlMs) return armar(guardado, 'cache', false);
    try {
      const lectura = await this.fuente.consultar(indicador);
      this.ultimo.set(indicador, lectura);
      return armar(lectura, 'en_vivo', false);
    } catch (e) {
      if (!(e instanceof ErrorFuente)) throw e;
      if (guardado) return armar(guardado, 'cache', true);
      throw new ErrorIndicador('FUENTE_NO_DISPONIBLE', 'La fuente del indicador no contestó y no hay un valor guardado para responder.', 'Reintentar más tarde o trabajar sin este indicador.');
    }
  }
}

function armar(l: LecturaIndicador, procedencia: Procedencia, viejo: boolean): SalidaIndicador {
  const def = DEFINICIONES[l.indicador];
  return {
    periodo: periodoDe(l.fecha),
    kpis: [{ id: l.indicador, etiqueta: def.etiqueta, valor: { tipo: 'porcentaje', valor: l.valor }, sentido_favorable: 'menor_es_mejor' }],
    fuente: { origen: ORIGEN_BCRA, actualizado_en: l.obtenido_en },
    indicador: l.indicador,
    serie_id: l.serie_id,
    unidad: '%',
    fuente_url: l.url,
    fecha_consulta: l.obtenido_en,
    procedencia,
    viejo,
  };
}
