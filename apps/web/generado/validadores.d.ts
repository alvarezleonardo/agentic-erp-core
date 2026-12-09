// Generado por scripts/generar.ts. No editar.
import type { ErrorObject } from 'ajv';

export interface Validador {
  (dato: unknown): boolean;
  errors?: ErrorObject[] | null;
}

export const sobre: Validador;
export const mensajeCliente: Validador;
export const Clarification_v1: Validador;
export const ConfirmationCard_v1: Validador;
export const DataTable_v1: Validador;
export const DetailCard_v1: Validador;
export const ErrorNotice_v1: Validador;
export const FormCard_v1: Validador;
export const KpiTiles_v1: Validador;
export const Recommendation_v1: Validador;
export const StatusToast_v1: Validador;
export const TrendChart_v1: Validador;
