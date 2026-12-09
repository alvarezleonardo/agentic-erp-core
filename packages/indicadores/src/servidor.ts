import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { Ajv2020 } from 'ajv/dist/2020.js';
import type { Obj, ToolMcp } from '@agentic-erp/mcp-contract';
import { FuenteBcra, type FetchLike } from './fuenteBcra.js';
import { FuenteFija } from './fuenteFija.js';
import { ErrorIndicador, ServicioIndicadores } from './servicio.js';
import { INDICADORES, type FuenteIndicador, type IndicadorId } from './tipos.js';

const CONTEXTO = {
  type: 'object',
  required: ['tenant', 'usuario', 'rol'],
  additionalProperties: false,
  properties: {
    tenant: { type: 'string', minLength: 1 },
    usuario: { type: 'string', minLength: 1 },
    rol: { type: 'string', minLength: 1 },
    sucursal: { type: 'string' },
    origen: { enum: ['humano', 'agente'] },
  },
} as const;

export const TOOL_CONSULTAR_INDICADOR: ToolMcp = {
  nombre: 'consultar_indicador',
  descripcion:
    'Consulta un indicador económico externo: inflación mensual o interanual de Argentina (Banco Central), en porcentaje, con su período, la fuente y si el dato es en vivo, de caché o el valor fijo guardado. Solo lectura. Si la fuente no contesta puede devolver el último valor guardado marcado como viejo.',
  esquema: {
    type: 'object',
    properties: { contexto: CONTEXTO, indicador: { enum: [...INDICADORES], description: 'inflacion_mensual o inflacion_interanual.' } },
    required: ['contexto', 'indicador'],
    additionalProperties: false,
  },
};

export const toolsIndicadores = (): ToolMcp[] => [TOOL_CONSULTAR_INDICADOR];

export interface OpcionesIndicadores {
  /** Consulta la API del Banco Central. Por defecto false: se responde con el valor fijo guardado y no se usa la red. */
  enVivo?: boolean;
  /** Fuente propia (punto de extensión); si se pasa, `enVivo` y `fetch` se ignoran. */
  fuente?: FuenteIndicador;
  fetch?: FetchLike;
  timeoutMs?: number;
  ttlMs?: number;
  ahora?: () => Date;
}

/** Variable de entorno que activa la consulta en vivo: `INDICADORES_EN_VIVO=1` (o `true`). Cualquier otro valor la deja apagada. */
export const enVivoDesdeEntorno = (env: Record<string, string | undefined> = process.env): boolean => ['1', 'true'].includes((env['INDICADORES_EN_VIVO'] ?? '').toLowerCase());

/** Crea el servidor MCP de indicadores. Solo expone `consultar_indicador`, de lectura. `servicio` queda expuesto para pruebas. */
export function crearServidorIndicadores(opciones: OpcionesIndicadores = {}): { servidor: Server; servicio: ServicioIndicadores } {
  const fuente =
    opciones.fuente ??
    (opciones.enVivo
      ? new FuenteBcra({ ...(opciones.fetch ? { fetch: opciones.fetch } : {}), ...(opciones.timeoutMs !== undefined ? { timeoutMs: opciones.timeoutMs } : {}), ...(opciones.ahora ? { ahora: opciones.ahora } : {}) })
      : new FuenteFija());
  const servicio = new ServicioIndicadores(fuente, { ...(opciones.ttlMs !== undefined ? { ttlMs: opciones.ttlMs } : {}), ...(opciones.ahora ? { ahora: opciones.ahora } : {}) });
  const validar = new Ajv2020({ allErrors: true, strict: false }).compile(TOOL_CONSULTAR_INDICADOR.esquema);
  const servidor = new Server({ name: 'indicadores', version: '0.1.0' }, { capabilities: { tools: {} } });

  servidor.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [{ name: TOOL_CONSULTAR_INDICADOR.nombre, description: TOOL_CONSULTAR_INDICADOR.descripcion, inputSchema: TOOL_CONSULTAR_INDICADOR.esquema as { type: 'object'; [k: string]: unknown } }],
  }));

  servidor.setRequestHandler(CallToolRequestSchema, async (req) => {
    const responder = (datos: object, esError = false) => ({ content: [{ type: 'text' as const, text: JSON.stringify(datos) }], ...(esError ? { isError: true } : {}) });
    if (req.params.name !== TOOL_CONSULTAR_INDICADOR.nombre) return responder({ codigo: 'TOOL_DESCONOCIDA', mensaje: `No existe la tool ${req.params.name}.` }, true);
    const args = (req.params.arguments ?? {}) as Obj;
    if (!validar(args)) {
      const detalle = (validar.errors ?? []).map((e) => `${e.instancePath || '(raiz)'} ${e.message}`).join('; ');
      return responder({ codigo: 'PARAMETRO_INVALIDO', mensaje: `Parámetros inválidos: ${detalle}`, accion_sugerida: 'Corregí los parámetros y probá de nuevo.' }, true);
    }
    try {
      return responder(await servicio.consultar(args['indicador'] as IndicadorId));
    } catch (e) {
      if (e instanceof ErrorIndicador) return responder({ codigo: e.codigo, mensaje: e.message, ...(e.accion_sugerida ? { accion_sugerida: e.accion_sugerida } : {}) }, true);
      return responder({ codigo: 'ERROR_INTERNO', mensaje: 'El servidor falló al procesar la operación.' }, true);
    }
  });
  return { servidor, servicio };
}
