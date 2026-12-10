import { dineroDeCentavos, type RecomendacionServidor } from '@agentic-erp/mcp-contract';

/** Largo máximo del `recomendacion_id` (límite del esquema del componente `Recommendation`). */
export const MAX_ID_RECOMENDACION = 64;

type Evidencia = RecomendacionServidor['evidencia'][number];

/**
 * Ayudantes de evidencia para las tools `sugerir_recomendaciones_<area>`: cada uno arma un ítem con valor tipado y la fuente (origen y fecha de
 * actualización) que el servidor declara. El importe sale siempre de centavos que calculó el servidor, nunca de texto libre.
 */
export function ayudantesEvidencia(actualizadoEn: string) {
  return (origen: string) => ({
    moneda: (etiqueta: string, centavos: number, moneda: string): Evidencia => ({ etiqueta, valor: { tipo: 'moneda', valor: dineroDeCentavos(centavos, moneda).monto, moneda }, fuente: { origen, actualizado_en: actualizadoEn } }),
    cantidad: (etiqueta: string, n: number): Evidencia => ({ etiqueta, valor: { tipo: 'cantidad', valor: String(n) }, fuente: { origen, actualizado_en: actualizadoEn } }),
    fecha: (etiqueta: string, f: string): Evidencia => ({ etiqueta, valor: { tipo: 'fecha', valor: f }, fuente: { origen, actualizado_en: actualizadoEn } }),
  });
}

/**
 * Arma el id de una recomendación, `rec_AAAAMMDD_<situacion>_<ref>`: lleva la fecha de la consulta, así cada día emite ids nuevos.
 * Falla si el id pasa de `MAX_ID_RECOMENDACION` caracteres, para que el error aparezca al detectar y no cuando se muestra la recomendación.
 */
export function idRecomendacion(fechaConsulta: Date, situacion: string, referencia: string): string {
  const id = `rec_${fechaConsulta.toISOString().slice(0, 10).replaceAll('-', '')}_${situacion}_${referencia}`;
  if (id.length > MAX_ID_RECOMENDACION) throw new Error(`El id de recomendación ${id} tiene ${id.length} caracteres; el máximo es ${MAX_ID_RECOMENDACION}`);
  return id;
}
