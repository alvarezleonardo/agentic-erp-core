import { llamada, ScriptedProvider, ultimoResultadoDeLectura, type PasoGuion } from '@agentic-erp/llm';
import { ContractValidator } from '@agentic-erp/core';
import { validarContrato } from '@agentic-erp/mcp-contract';
import { contextoDe, crearDespliegue } from '@ejemplo/erp-sintetico';
import { resolve } from 'node:path';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Raiz del monorepo: apps/web es el cwd tanto en `next dev` como en `next start`.
const RAIZ = resolve(/* turbopackIgnore: true */ process.cwd(), '../..');

/** Mismo guion de dos pasos que examples/erp-sintetico/src/demo.ts. */
export async function GET(): Promise<Response> {
  const final: PasoGuion = (req) => {
    const r = ultimoResultadoDeLectura(req);
    return llamada('render_ui', { component: 'ConfirmationCard', proposal_id: r?.['proposal_id'] });
  };
  const llm = new ScriptedProvider([llamada('preparar_movimiento_caja', { tipo: 'egreso', concepto: 'Limpieza', importe: '85' }), final]);
  const validador = new ContractValidator(resolve(RAIZ, 'contracts/genui'));
  const d = await crearDespliegue({ llm, orquestador: { validador } });
  try {
    const sesion = d.orquestador.crearSesion(contextoDe('operador'));
    const sobres = await sesion.texto('registrá un egreso de caja de 85 por limpieza');
    // No se devuelve el confirmation_token: solo nombres de componentes y cantidad de eventos.
    const componentes = sobres.map((s) => s['component']).filter((c): c is string => typeof c === 'string');
    // Ejercita tambien packages/mcp-contract/src/validadores.ts, que lee su schema de disco relativo a import.meta.url.
    const contrato = validarContrato('Dinero', { monto: '85.00', moneda: 'USD' });
    return Response.json({ ok: contrato.ok && componentes.includes('ConfirmationCard'), componentes, sobres: sobres.length, contratoOk: contrato.ok, eventosTraza: d.trace.eventos.length });
  } finally {
    await d.cerrar();
  }
}
