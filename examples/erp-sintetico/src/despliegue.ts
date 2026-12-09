import { Herramientas, Orquestador, Trace, type AlmacenEspecialistas, type OpcionesOrquestador } from '@agentic-erp/core';
import { crearServidorIndicadores, type OpcionesIndicadores } from '@agentic-erp/indicadores';
import type { LlmProvider } from '@agentic-erp/llm';
import { ClienteCompuesto, ClienteMcp } from '@agentic-erp/mcp-client';
import type { ContextoSesion } from '@agentic-erp/mcp-contract';
import { REGISTRO_AGENTES } from './agentes/index.js';
import { HOY } from './datos.js';
import type { ErpSintetico, OpcionesErp } from './erp.js';
import { ServicioEspecialistas } from './especialista.js';
import { permisosDelEjemplo } from './permisos.js';
import { crearRouter } from './reglas.js';
import { crearServidorMcp } from './servidor.js';

/** Contexto de sesión de ejemplo. El rol define qué escrituras puede preparar. */
export const contextoDe = (rol: string, usuario = `${rol}1`): ContextoSesion => ({ tenant: 'demo', usuario, rol });

export const PIN_SUPERVISOR_DE_PRUEBA = '2468';

export interface Despliegue {
  orquestador: Orquestador;
  erp: ErpSintetico;
  trace: Trace;
  /** Cliente del servidor del ERP. */
  cliente: ClienteMcp;
  /** Cliente del servidor de indicadores externos. */
  clienteIndicadores: ClienteMcp;
  /** Los dos servidores detrás de un solo puerto (`ClienteCompuesto`): lo que ven las `Herramientas`. */
  clienteCompuesto: ClienteCompuesto;
  herramientas: Herramientas;
  /** Memoria de los especialistas: la actualiza el gancho `alRecomendacion` del orquestador. */
  especialistas: ServicioEspecialistas;
  /** Reloj del despliegue (el mismo del ERP y del orquestador). */
  reloj: () => Date;
  cerrar(): Promise<void>;
}

export interface OpcionesDespliegue {
  llm: LlmProvider;
  /** Proveedor del router para lo que las reglas no cubren. Por defecto, el mismo `llm`. */
  llmRouter?: LlmProvider | null;
  erp?: OpcionesErp;
  orquestador?: Partial<OpcionesOrquestador>;
  trace?: Trace;
  /**
   * Servidor de indicadores externos (inflación). Por defecto responde con el valor fijo guardado en el repo y no usa la red (ADR-005,
   * decisión 11); `{ enVivo: true }` consulta la API del Banco Central.
   */
  indicadores?: OpcionesIndicadores;
  /** Dónde se guarda la memoria de los especialistas. Por defecto, en memoria del proceso. */
  almacenEspecialistas?: AlmacenEspecialistas;
}

/**
 * Arma todo el ejemplo en memoria: servidor MCP del ERP sintético y servidor de indicadores (cada uno con su cliente MCP real, con el
 * protocolo de por medio, unidos por un `ClienteCompuesto`), herramientas, router, agentes, orquestador y la memoria de los especialistas.
 * Lo usan las pruebas, los evals y la demo.
 */
export async function crearDespliegue(o: OpcionesDespliegue): Promise<Despliegue> {
  const reloj = o.erp?.reloj ?? (() => new Date(`${HOY}T12:00:00.000Z`));
  const { servidor, erp } = crearServidorMcp({ reloj, autorizadores: { supervisor1: { pin: PIN_SUPERVISOR_DE_PRUEBA, rol: 'supervisor' } }, ...o.erp });
  const cliente = await ClienteMcp.enMemoria(servidor);
  const { servidor: servidorIndicadores } = crearServidorIndicadores({ ahora: reloj, ...o.indicadores });
  const clienteIndicadores = await ClienteMcp.enMemoria(servidorIndicadores);
  const clienteCompuesto = new ClienteCompuesto([cliente, clienteIndicadores]);
  const herramientas = await Herramientas.desde(clienteCompuesto);
  const especialistas = new ServicioEspecialistas(o.almacenEspecialistas);
  const trace = o.trace ?? new Trace();
  const llmRouter = o.llmRouter === null ? undefined : (o.llmRouter ?? o.llm);
  const orquestador = new Orquestador({
    router: crearRouter(llmRouter),
    agentes: REGISTRO_AGENTES,
    llm: o.llm,
    herramientas,
    permisos: permisosDelEjemplo(),
    trace,
    reloj,
    // Memoria del especialista: el núcleo avisa de cada recomendación emitida, aceptada o descartada y el despliegue la anota.
    alRecomendacion: especialistas.alRecomendacion,
    // Modo directo (`user.input` con `comando`): con qué componente se muestra cada lectura de gestión, que no pasa por el modelo.
    componentesPorTool: { cierre_del_dia: 'DetailCard', resumen_gestion: 'KpiTiles', alertas_del_dia: 'DataTable' },
    contextoDelNegocio: () => `FECHA DE REFERENCIA DEL NEGOCIO: hoy es ${HOY} (martes). Moneda: USD. Hay datos desde 2026-01-01.`,
    ...o.orquestador,
  });
  return {
    orquestador,
    erp,
    trace,
    cliente,
    clienteIndicadores,
    clienteCompuesto,
    herramientas,
    especialistas,
    reloj,
    cerrar: async () => {
      await cliente.cerrar();
      await clienteIndicadores.cerrar();
      await servidor.close();
      await servidorIndicadores.close();
    },
  };
}
