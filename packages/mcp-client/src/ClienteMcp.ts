import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { ElicitRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { esObjeto, type ContextoSesion, type Obj, type ResultadoTool, type ToolClient, type ToolMcp } from '@agentic-erp/mcp-contract';

/** Lo mínimo que necesita un servidor para conectarse en memoria (el `Server` o `McpServer` del SDK). */
export interface ServidorConectable {
  connect(transport: Transport): Promise<void>;
  close(): Promise<void>;
}

export interface OpcionesClienteMcp {
  /** Tiempo máximo de cada `callTool` en ms (el SDK lanza `McpError` `RequestTimeout`). Sin valor rige el del SDK (60 000). */
  timeoutLlamadaMs?: number;
  /**
   * EXPERIMENTAL. Atiende los pedidos de datos del servidor (`elicitation/create`, modo formulario). Solo si se pasa, el
   * cliente declara la capacidad `elicitation`; sin ella el cliente es el de siempre. Recibe el mensaje y el esquema, nunca
   * se registra lo que conteste la persona. Un pedido en modo URL se rechaza (`decline`); si la función lanza, se responde
   * `cancel`. Corre dentro de la llamada a la tool abierta: `timeoutLlamadaMs` (y el `timeoutToolMs` de las `Herramientas`)
   * tienen que dar tiempo a que la persona conteste.
   */
  alPedirDatos?: (pedido: { mensaje: string; esquema: Obj }) => Promise<{ accion: 'accept' | 'decline' | 'cancel'; contenido?: Obj }>;
}

/**
 * Cliente de UN servidor MCP, expuesto como `ToolClient`. Inyecta `contexto` en las tools que lo declaran,
 * traduce la respuesta MCP a `{ ok, datos }` y convierte `isError` en un `ErrorTool` del contrato.
 */
export class ClienteMcp implements ToolClient {
  private tools: ToolMcp[] | undefined;

  private constructor(
    private readonly client: Client,
    private readonly opciones: OpcionesClienteMcp = {},
  ) {}

  static async conectar(transport: Transport, nombre = 'agentic-erp', opciones: OpcionesClienteMcp = {}): Promise<ClienteMcp> {
    const alPedirDatos = opciones.alPedirDatos;
    const client = new Client({ name: nombre, version: '0.1.0' }, { capabilities: alPedirDatos ? { elicitation: { form: {} } } : {} });
    if (alPedirDatos) {
      client.setRequestHandler(ElicitRequestSchema, async (req) => {
        const p = req.params;
        if (p.mode === 'url') return { action: 'decline' as const };
        try {
          const r = await alPedirDatos({ mensaje: p.message, esquema: p.requestedSchema as Obj });
          return r.accion === 'accept' ? { action: 'accept' as const, ...(r.contenido ? { content: r.contenido as Record<string, string | number | boolean | string[]> } : {}) } : { action: r.accion };
        } catch {
          return { action: 'cancel' as const };
        }
      });
    }
    await client.connect(transport);
    return new ClienteMcp(client, opciones);
  }

  /** Lanza un servidor MCP como proceso hijo y habla con él por stdio. */
  static stdio(comando: string, args: string[] = [], env?: Record<string, string>, opciones: OpcionesClienteMcp = {}): Promise<ClienteMcp> {
    return ClienteMcp.conectar(new StdioClientTransport({ command: comando, args, ...(env ? { env } : {}) }), 'agentic-erp', opciones);
  }

  /** Habla con un servidor MCP por Streamable HTTP. */
  static http(url: string, opciones: OpcionesClienteMcp = {}): Promise<ClienteMcp> {
    return ClienteMcp.conectar(new StreamableHTTPClientTransport(new URL(url)), 'agentic-erp', opciones);
  }

  /** Conecta un servidor que corre en este mismo proceso (pruebas, evals, demos), con el protocolo MCP real de por medio. */
  static async enMemoria(servidor: ServidorConectable, opciones: OpcionesClienteMcp = {}): Promise<ClienteMcp> {
    const [cliente, srv] = InMemoryTransport.createLinkedPair();
    await servidor.connect(srv);
    return ClienteMcp.conectar(cliente, 'agentic-erp', opciones);
  }

  async listarTools(): Promise<ToolMcp[]> {
    const out: ToolMcp[] = [];
    let cursor: string | undefined;
    do {
      const pagina = await this.client.listTools(cursor ? { cursor } : undefined);
      for (const t of pagina.tools) out.push({ nombre: t.name, descripcion: t.description ?? '', esquema: t.inputSchema as Obj });
      cursor = pagina.nextCursor;
    } while (cursor);
    this.tools = out;
    return out;
  }

  async llamar(nombre: string, args: Obj, contexto: ContextoSesion | undefined): Promise<ResultadoTool> {
    const tools = this.tools ?? (await this.listarTools());
    const def = tools.find((t) => t.nombre === nombre);
    const recibeContexto = esObjeto(def?.esquema['properties']) && 'contexto' in def.esquema['properties'];
    const completos: Obj = contexto && recibeContexto ? { ...args, contexto } : { ...args };
    const res = await this.client.callTool({ name: nombre, arguments: completos }, undefined, this.opciones.timeoutLlamadaMs ? { timeout: this.opciones.timeoutLlamadaMs } : undefined);
    const datos = extraerDatos(res as { content?: unknown; structuredContent?: unknown; isError?: boolean });
    return { ok: res.isError !== true, datos };
  }

  async cerrar(): Promise<void> {
    await this.client.close();
  }
}

function extraerDatos(res: { content?: unknown; structuredContent?: unknown; isError?: boolean }): Obj {
  if (esObjeto(res.structuredContent)) return res.structuredContent;
  const texto = Array.isArray(res.content) ? (res.content.find((c): c is { type: 'text'; text: string } => esObjeto(c) && c['type'] === 'text')?.text ?? '') : '';
  try {
    const v: unknown = JSON.parse(texto);
    if (esObjeto(v)) return v;
  } catch {
    // no era JSON: se informa como error genérico más abajo
  }
  return res.isError ? { codigo: 'ERROR_SERVIDOR', mensaje: texto || 'El servidor devolvió un error sin detalle.' } : { valor: texto };
}
