import fijos from './valores-fijos.json' with { type: 'json' };
import { DEFINICIONES, INDICADORES, URL_BASE_BCRA, ErrorFuente, type FuenteIndicador, type IndicadorId, type LecturaIndicador } from './tipos.js';
import { fechaValida, porcentajeValido } from './validar.js';

/**
 * Valor guardado en el repo (`valores-fijos.json`), capturado de la API del Banco Central el 09/12/2026. No usa la red:
 * es lo que responde el servidor por defecto, y lo que usan las pruebas, los evals y la demo.
 */
export class FuenteFija implements FuenteIndicador {
  readonly tipo = 'valor_fijo' as const;

  consultar(indicador: IndicadorId): Promise<LecturaIndicador> {
    if (!INDICADORES.includes(indicador)) return Promise.reject(new ErrorFuente('invalida', 'Indicador desconocido.'));
    const def = DEFINICIONES[indicador];
    const f = fijos.indicadores[indicador];
    const captura = new Date(fijos.capturado_en);
    if (!fechaValida(f.fecha, captura)) return Promise.reject(new ErrorFuente('invalida', 'El valor fijo tiene una fecha inválida.'));
    return Promise.resolve({
      indicador,
      serie_id: def.serie_id,
      valor: porcentajeValido(f.valor, indicador),
      fecha: f.fecha,
      obtenido_en: captura.toISOString(),
      url: `${URL_BASE_BCRA}/${def.serie_id}`,
    });
  }
}
