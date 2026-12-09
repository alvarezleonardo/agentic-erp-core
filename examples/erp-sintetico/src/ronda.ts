import { CODIGO_SIN_NOVEDADES, Trace, type ResultadoRonda } from '@agentic-erp/core';
import { llamada, ScriptedProvider, ultimoResultadoDeLectura, type PasoGuion } from '@agentic-erp/llm';
import { fileURLToPath } from 'node:url';
import { contextoDe, crearDespliegue } from './index.js';

export type EscenarioRonda = 'con_resultado' | 'sin_novedades' | 'intenta_escribir';

export interface SalidaRonda {
  escenario: EscenarioRonda;
  resultado: ResultadoRonda;
  /** Traza completa (JSONL) de la ronda, con ids numerados y relojes de paso fijo para que sea reproducible. */
  jsonl: string;
  /** Propuestas que la ronda dejó en la sesión (siempre 0) y escrituras que llegaron al ERP (siempre 0). */
  propuestas: number;
  escrituras: number;
  /** true si todos los eventos de la ronda llevan `iniciada_por: "servidor"`. */
  todoMarcado: boolean;
}

const INICIO = Date.parse('2026-12-09T12:00:00.000Z');
const PASO_MS = 7;

const CONSIGNA = 'Revisá la posición de tesorería y avisá si hay algo que valga la pena mirar.';

const mostrarKpis: PasoGuion = (req) => llamada('render_ui', { component: 'KpiTiles', proposal_id: ultimoResultadoDeLectura(req)?.['source_id'] });

/**
 * Una ronda autónoma de tesorería con el modelo guionado: sin persona, de solo lectura y con tope de gasto y de pasos.
 * `intenta_escribir` hace que el modelo pida una transferencia: el núcleo la bloquea y la ronda sigue.
 */
export async function correrEjemploRonda(escenario: EscenarioRonda): Promise<SalidaRonda> {
  const guiones: Record<EscenarioRonda, PasoGuion[]> = {
    con_resultado: [llamada('posicion_tesoreria', {}), mostrarKpis],
    sin_novedades: [llamada('posicion_tesoreria', {}), llamada('report_error', { codigo: CODIGO_SIN_NOVEDADES, mensaje: 'No hay nada para avisar hoy.' })],
    intenta_escribir: [llamada('preparar_transferencia_interna', { cuenta_origen_id: 'cta_01', cuenta_destino_id: 'cta_02', importe: '2000' }), llamada('posicion_tesoreria', {}), mostrarKpis],
  };
  const llm = new ScriptedProvider(guiones[escenario]);
  let reloj = 0;
  const trace = new Trace({ reloj: () => new Date(INICIO + (reloj += 1)) });
  let ms = 0;
  const d = await crearDespliegue({ llm, llmRouter: null, trace, orquestador: { ahoraMs: () => (ms += PASO_MS) } });
  try {
    // El rol de la sesión decide qué tools puede usar la ronda: acá, uno de solo lectura.
    const sesion = d.orquestador.crearSesion(contextoDe('lectura'));
    const resultado = await sesion.correrRonda('tesoreria', { consigna: CONSIGNA, topeUsd: 0.5, topePasos: 4 });
    const ids = new Map<string, string>();
    const estable = (id: string, p: string): string => (ids.has(`${p}:${id}`) ? ids : ids.set(`${p}:${id}`, `${p}_ron01`)).get(`${p}:${id}`) as string;
    // El source_id de una lectura termina con parte del id de la intención (aleatorio): se numera igual que los ids de traza.
    const jsonl = trace.eventos.map((e) => JSON.stringify({ ...e, trace_id: estable(e.trace_id, 'tr'), intent_id: estable(e.intent_id, 'int') }).replace(/res_(\d+)_[a-z0-9]{6}/g, 'res_$1_ron01')).join('\n');
    return {
      escenario,
      resultado,
      jsonl,
      propuestas: sesion.exportar().store.fuentes.filter((f) => f.kind === 'proposal').length,
      escrituras: d.erp.auditoria.length,
      todoMarcado: trace.eventos.length > 0 && trace.eventos.every((e) => e['iniciada_por'] === 'servidor'),
    };
  } finally {
    await d.cerrar();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  for (const e of ['con_resultado', 'sin_novedades', 'intenta_escribir'] as const) {
    const s = await correrEjemploRonda(e);
    const { estado, codigo, pasos, gastoUsd, sobres } = s.resultado;
    console.log(`# ${e}: estado=${estado}${codigo ? ` codigo=${codigo}` : ''} pasos=${pasos} gastoUsd=${gastoUsd} sobres=${sobres.length} propuestas=${s.propuestas} escrituras=${s.escrituras} todoMarcado=${s.todoMarcado}`);
    console.log(s.jsonl);
    console.log('');
  }
}
