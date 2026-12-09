import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { crearServidorIndicadores, enVivoDesdeEntorno } from './servidor.js';

/**
 * Servidor MCP de indicadores por stdio. Por defecto responde con el valor fijo guardado y no usa la red;
 * con INDICADORES_EN_VIVO=1 consulta la API del Banco Central.
 */
const enVivo = enVivoDesdeEntorno();
const { servidor } = crearServidorIndicadores({ enVivo });
await servidor.connect(new StdioServerTransport());
console.error(`[indicadores] modo ${enVivo ? 'en vivo (API del Banco Central)' : 'valor fijo (sin red)'}`);
