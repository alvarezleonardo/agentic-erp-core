import { AlmacenEspecialistasArchivo } from '@agentic-erp/core';
import { llamada, ScriptedProvider, ultimoResultado, type PasoGuion } from '@agentic-erp/llm';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contextoDe, crearDespliegue, type Despliegue } from './despliegue.js';
import { correrRondaTesoreria, ESPECIALISTA_TESORERIA, TOOL_RECOMENDACIONES_TESORERIA, type ResultadoRondaEspecialista } from './especialista.js';

type Obj = Record<string, unknown>;

const TENANT = 'demo';
const textoRecomendacion = { consejo: 'Conviene reforzar la cuenta de pagos antes de los próximos vencimientos.', motivo: 'El saldo, descontados los débitos pendientes, no cubre lo que vence en los próximos días.' };

/** Guion: lee las situaciones y muestra la recomendación de la situación pedida. */
const mostrar = (situacion: string, data: Obj = textoRecomendacion): PasoGuion[] => [
  llamada(TOOL_RECOMENDACIONES_TESORERIA, {}),
  (req) => {
    const lectura = ultimoResultado(req, TOOL_RECOMENDACIONES_TESORERIA);
    const rec = (lectura['recomendaciones'] as Obj[]).find((r) => r['situacion'] === situacion);
    if (!rec) throw new Error(`el guion esperaba la situación ${situacion}`);
    return llamada('render_ui', { component: 'Recommendation', proposal_id: lectura['source_id'], data: { recomendacion_id: rec['recomendacion_id'], ...data } });
  },
];

/** Guion con el indicador: consulta la inflación y nombra esa lectura como evidencia adicional. */
const mostrarConInflacion = (situacion: string): PasoGuion[] => [
  llamada(TOOL_RECOMENDACIONES_TESORERIA, {}),
  llamada('consultar_indicador', { indicador: 'inflacion_mensual' }),
  (req) => {
    const lectura = ultimoResultado(req, TOOL_RECOMENDACIONES_TESORERIA);
    const inflacion = ultimoResultado(req, 'consultar_indicador');
    const rec = (lectura['recomendaciones'] as Obj[]).find((r) => r['situacion'] === situacion);
    if (!rec) throw new Error(`el guion esperaba la situación ${situacion}`);
    return llamada('render_ui', {
      component: 'Recommendation',
      proposal_id: lectura['source_id'],
      data: {
        recomendacion_id: rec['recomendacion_id'],
        fuentes_adicionales: [inflacion['source_id']],
        consejo: 'Conviene darle un destino al saldo en pesos antes de que la inflación lo siga erosionando.',
        motivo: 'No hay obligaciones en pesos a la vista y el saldo quedó parado.',
      },
    });
  },
];

const unDia = (dia: string): Date => new Date(`${dia}T12:00:00.000Z`);

async function conDespliegue<T>(dia: string, llm: ScriptedProvider, almacen: AlmacenEspecialistasArchivo, fn: (d: Despliegue) => Promise<T>): Promise<T> {
  const d = await crearDespliegue({ llm, llmRouter: null, erp: { reloj: () => unDia(dia) }, almacenEspecialistas: almacen });
  try {
    return await fn(d);
  } finally {
    await d.cerrar();
  }
}

const resumen = (r: ResultadoRondaEspecialista): string => `estado=${r.estado}, situaciones=[${r.situaciones.join(', ')}], silenciadas=[${r.silenciadas.join(', ')}], modelo consultado=${r.modeloConsultado}`;

const evidenciaDe = (r: ResultadoRondaEspecialista): string[] => {
  const data = (r.ronda?.sobres[0]?.['data'] ?? {}) as Obj;
  return ((data['evidencia'] ?? []) as Obj[]).map((e) => {
    const v = e['valor'] as Obj;
    const f = e['fuente'] as Obj;
    return `  - ${String(e['etiqueta'])}: ${String(v['valor'])}${v['moneda'] ? ` ${String(v['moneda'])}` : ''}${v['tipo'] === 'porcentaje' ? ' %' : ''} (${String(f['origen'])}, ${String(f['actualizado_en'])})`;
  });
};

/**
 * Dos rondas del especialista de tesorería en días distintos, con un rechazo en el medio, con el modelo guionado y sin red. La memoria
 * vive en un archivo, así que el segundo día es otro despliegue (otro proceso, en la práctica) que la carga. Salida determinista.
 */
export async function ejemplo(): Promise<string[]> {
  const salida: string[] = [];
  const dir = mkdtempSync(join(tmpdir(), 'especialista-tesoreria-'));
  try {
    const almacen = new AlmacenEspecialistasArchivo(dir);

    // Día 1: el cálculo del servidor encuentra situaciones y el modelo muestra la más importante.
    await conDespliegue('2026-03-31', new ScriptedProvider(mostrar('pagos_sin_cobertura')), almacen, async (d) => {
      const r = await correrRondaTesoreria(d, { hoy: '2026-03-31' });
      salida.push(`Día 1 (2026-03-31): ${resumen(r)}`);
      const sobre = r.ronda?.sobres[0] ?? {};
      const data = (sobre['data'] ?? {}) as Obj;
      salida.push(`  recomendación: ${String(data['situacion'])} (${String(data['prioridad'])}) con acción «${String((data['accion'] as Obj | undefined)?.['etiqueta'])}»`);
      salida.push(...evidenciaDe(r));
      salida.push(`  memoria: ${(await d.especialistas.cargar(TENANT)).texto()}`);
      // Una persona (otra sesión, su propio rol) toca Descartar: la memoria anota el rechazo.
      const persona = d.orquestador.crearSesion(contextoDe('operador'));
      await persona.manejar({ v: '1.1', type: 'ui.action', message_id: 'm_dia1_1', intent_id: r.ronda!.intentId, action_id: 'descartar', recomendacion_id: data['recomendacion_id'] });
      salida.push(`  la persona descarta la recomendación; memoria: ${(await d.especialistas.cargar(TENANT)).texto()}`);
    });

    // Día 2: otro despliegue carga la memoria. La situación rechazada se silencia y el modelo ve la inflación como evidencia.
    await conDespliegue('2026-04-02', new ScriptedProvider(mostrarConInflacion('pesos_sin_uso')), almacen, async (d) => {
      const r = await correrRondaTesoreria(d, { hoy: '2026-04-02' });
      salida.push(`Día 2 (2026-04-02): ${resumen(r)}`);
      const data = (r.ronda?.sobres[0]?.['data'] ?? {}) as Obj;
      salida.push(`  recomendación: ${String(data['situacion'])} (${String(data['prioridad'])}); consejo del modelo sin cifras: «${String(data['consejo'])}»`);
      salida.push(...evidenciaDe(r));
      salida.push(`  memoria: ${(await d.especialistas.cargar(TENANT)).texto()}`);
    });

    // Día 3: si la persona también rechaza lo que queda, ya no hay ronda con el modelo.
    await conDespliegue('2026-04-03', new ScriptedProvider([]), almacen, async (d) => {
      for (const situacion of ['deposito_con_diferencia', 'deposito_sin_acreditar', 'pesos_sin_uso']) {
        await d.especialistas.actualizar(TENANT, ESPECIALISTA_TESORERIA, (m) => {
          m.registrar({ id: `rec_previa_${situacion}`, situacion, fecha: '2026-04-02', desenlace: 'pendiente' });
          m.anotarDesenlace(`rec_previa_${situacion}`, 'rechazada');
        }, '2026-04-02T18:00:00.000Z');
      }
      const r = await correrRondaTesoreria(d, { hoy: '2026-04-03' });
      salida.push(`Día 3 (2026-04-03), con todo rechazado hace poco: ${resumen(r)}`);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return salida;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const l of await ejemplo()) console.log(l);
}
