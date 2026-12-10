import { definirAgente } from '@agentic-erp/core';
import { COMUNES, leerPlaybook } from '../comunes.js';

export const AGENTE_GESTION = definirAgente({
  nombre: 'gestion',
  dominio: 'gestion',
  descripcion: 'Gestión del día: cierre, resumen del período y alertas de todas las áreas',
  tools: ['cierre_del_dia', 'resumen_gestion', 'alertas_del_dia', 'sugerir_recomendaciones_gestion'],
  componentes: ['KpiTiles', 'DataTable', 'DetailCard', 'Recommendation', ...COMUNES],
  prompt: leerPlaybook(import.meta.url),
});
