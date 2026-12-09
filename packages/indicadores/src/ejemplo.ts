import { ClienteMcp } from '@agentic-erp/mcp-client';
import { crearServidorIndicadores, enVivoDesdeEntorno } from './servidor.js';

/** Consulta los dos indicadores por MCP en memoria e imprime la respuesta. Sin red salvo INDICADORES_EN_VIVO=1. */
const enVivo = enVivoDesdeEntorno();
const { servidor } = crearServidorIndicadores({ enVivo });
const cliente = await ClienteMcp.enMemoria(servidor);
console.log(`Modo: ${enVivo ? 'en vivo (API del Banco Central)' : 'valor fijo guardado (sin red)'}\n`);
for (const indicador of ['inflacion_mensual', 'inflacion_interanual']) {
  const r = await cliente.llamar('consultar_indicador', { indicador }, { tenant: 'demo', usuario: 'ejemplo', rol: 'lectura' });
  console.log(`${indicador}: ${r.ok ? '' : 'ERROR '}`);
  console.log(JSON.stringify(r.datos, null, 2), '\n');
}
await cliente.cerrar();
await servidor.close();
