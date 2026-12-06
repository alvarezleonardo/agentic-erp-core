import { isInterrupted } from '@langchain/langgraph';
import { fileURLToPath } from 'node:url';
import { PEDIDO_EJEMPLO, armarEscenario } from './escenario.js';
import { reanudar } from './grafo.js';

type Obj = Record<string, unknown>;

/**
 * Camino feliz sin red ni claves: un grafo de LangGraph pide la propuesta, se pausa, el supervisor confirma por la sesión
 * (el Confirmador verifica y escribe) y recién entonces se reanuda el grafo con un valor sin secretos.
 */
export async function correrDemo(escribir: (linea: string) => void = (l) => console.log(l)): Promise<{ desenlace: string | null; movimientos: number }> {
  const e = await armarEscenario();
  const config = { configurable: { thread_id: 'demo-caja' } };
  try {
    const inicio = e.despliegue.erp.datos.movimientos.length;
    escribir(`ERP al empezar: ${inicio} movimientos de caja`);

    escribir('\n[1/4] El grafo corre el nodo "preparar" y pide la propuesta a la sesión');
    const pausa = await e.grafo.invoke({ pedido: PEDIDO_EJEMPLO, proposal_id: null, titulo: null, total: null, step_up: null, respuesta: null, desenlace: null }, config);
    if (!isInterrupted(pausa)) throw new Error('el grafo debía pausarse');
    const aviso = pausa.__interrupt__[0]!.value as Obj;
    const total = aviso['total'] as { monto: string; moneda: string };
    escribir(`  Grafo pausado en "esperar_persona". Lo que ve el llamador (sin token): ${JSON.stringify(aviso)}`);
    escribir(`  Monto de la propuesta: ${total.moneda} ${total.monto} (lo calculó el servidor del ERP)`);
    escribir(`  ERP: ${e.despliegue.erp.datos.movimientos.length - inicio} movimientos nuevos, todavía no se escribió nada`);

    escribir('\n[2/4] La pantalla recibió el sobre completo por fuera del estado del grafo');
    escribir(`  Sobres entregados a la pantalla: ${e.tarjetas.length} (el token viaja ahí, no en el checkpoint)`);

    escribir('\n[3/4] supervisor1 confirma: pantalla -> sesión -> Confirmador (el grafo no participa)');
    const tarjeta = e.tarjetas[0]!;
    const sobres = await e.confirmar(tarjeta);
    const toast = (sobres.find((s) => s['component'] === 'StatusToast')?.['data'] ?? {}) as Obj;
    escribir(`  StatusToast (${String(toast['nivel'] ?? '-')}): ${String(toast['mensaje'] ?? '-')}`);

    escribir('\n[4/4] Se reanuda el grafo con un valor sin secretos');
    const proposalId = String(aviso['proposal_id']);
    const fin = await e.grafo.invoke(reanudar({ desenlace: 'confirmada', proposal_id: proposalId }), config);
    escribir(`  Desenlace en el estado del grafo: ${String(fin.desenlace)}`);
    const nuevos = e.despliegue.erp.datos.movimientos.length - inicio;
    escribir(`  ERP: ${nuevos} movimiento nuevo`);
    return { desenlace: fin.desenlace, movimientos: nuevos };
  } finally {
    await e.cerrar();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const r = await correrDemo();
  if (r.desenlace !== 'confirmada' || r.movimientos !== 1) process.exitCode = 1;
}
