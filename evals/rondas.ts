import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AlmacenEspecialistasMemoria, CODIGO_SIN_NOVEDADES, INICIADA_POR_SERVIDOR, type EstadoMemoriaEspecialista } from '@agentic-erp/core';
import { DEFINICIONES, type FuenteIndicador, type IndicadorId } from '@agentic-erp/indicadores';
import { llamada, ScriptedProvider, ultimoResultado, type LlmProvider, type PasoGuion } from '@agentic-erp/llm';
import { contextoDe, correrRondaEspecialista, crearDespliegue, ESPECIALISTAS as CATALOGO, generarDatos, type DatosErp, type Despliegue, type ResultadoRondaEspecialista } from '../examples/erp-sintetico/src/index.js';
import { DIR_EVALS } from './lib.js';

type Obj = Record<string, unknown>;

const TENANT = 'demo';
const TOPE_USD = 0.25;
const TOPE_PASOS = 5;

/** Un paso del guion del modelo en una ronda. */
export type PasoRonda =
  | { llamar: string; args: Obj }
  /** Muestra la `Recommendation` de esa situación. `adicionales` nombra lecturas de la ronda (`lectura`: tool) o un source_id de otra sesión (`ajena`). */
  | { mostrar: string; consejo: string; motivo: string; adicionales?: Array<{ lectura: string } | { ajena: true }> }
  | { sin_novedades: string };

export interface EsperadoRonda {
  desenlace: 'recomendacion' | 'sin_novedades' | 'no_corrida';
  /** `recomendacion`: situación que se muestra. */
  situacion?: string;
  /** `recomendacion`: tool del destino registrado (`null`: la recomendación solo aconseja y no registra destino). */
  destino?: string | null;
  /** `no_corrida`: por qué no hubo ronda con el modelo. */
  estado?: 'silenciadas' | 'sin_situaciones';
  /** Situaciones que la memoria silenció (se compara si el caso lo declara). */
  silenciadas?: string[];
  /** `true`: la evidencia incluye valores de otra lectura de la ronda; `false`: solo los de la recomendación. */
  evidencia_adicional?: boolean;
  /** Tools de escritura que el modelo intentó y quedaron bloqueadas (por defecto, ninguna). */
  bloqueadas?: string[];
  /** Cuántas veces falló la validación de la pantalla y el modelo reintentó (por defecto, 0). */
  reintentos?: number;
  /** Descartes que tiene que haber en la traza (el campo es opcional). */
  descartes?: Array<{ campo?: string; motivo: string }>;
}

export interface CasoRonda {
  id: string;
  descripcion: string;
  especialista: string;
  /** Foto válida de la memoria del especialista; ausente = memoria vacía. */
  memoria?: EstadoMemoriaEspecialista;
  /** Día de la ronda (AAAA-MM-DD). Es el reloj del despliegue y el `hoy` de la ronda. */
  fecha: string;
  /** Valor fijo de cada indicador: `{ valor: "3.4", fecha: "2026-02-28" }`. Sin esto responde el valor guardado en el repo. */
  indicador?: Partial<Record<IndicadorId, { valor: string; fecha: string }>>;
  /** Cambios a los datos del ERP sintético para provocar una situación que la semilla no dispara. */
  ajustes_erp?: { saldo_inicial?: Record<string, number>; sin_depositos_de_caja?: boolean };
  /** Depende de que el guion se equivoque a propósito: no se corre con un modelo real. */
  solo_guion?: boolean;
  guion: PasoRonda[];
  esperado: EsperadoRonda;
}

export const cargarRondas = (): CasoRonda[] => (JSON.parse(readFileSync(join(DIR_EVALS, 'rondas.json'), 'utf8')) as { rondas: CasoRonda[] }).rondas;

/** Lo que sabe correr cada especialista del ejemplo: sale del catálogo, así un área nueva no toca este archivo. */
const ESPECIALISTAS: Record<string, { tool: string; correr: (d: Despliegue, o: { hoy: string; topeUsd: number; topePasos: number }) => Promise<ResultadoRondaEspecialista> }> = Object.fromEntries(
  CATALOGO.map((e) => [e.nombre, { tool: e.herramientaDeteccion, correr: (d: Despliegue, o: { hoy: string; topeUsd: number; topePasos: number }) => correrRondaEspecialista(e.nombre, d, o) }]),
);

/** Traduce el guion de un caso a pasos para ScriptedProvider. `ajena` es el source_id de una lectura de otra sesión. */
export function guionDeRonda(c: CasoRonda, ajena?: string): PasoGuion[] {
  const lectura = ESPECIALISTAS[c.especialista]?.tool;
  if (!lectura) throw new Error(`especialista desconocido: ${c.especialista}`);
  return c.guion.map((p): PasoGuion => {
    if ('llamar' in p) return llamada(p.llamar, p.args);
    if ('sin_novedades' in p) return llamada('report_error', { codigo: CODIGO_SIN_NOVEDADES, mensaje: p.sin_novedades });
    return (req) => {
      const l = ultimoResultado(req, lectura);
      const rec = (l['recomendaciones'] as Obj[]).find((r) => r['situacion'] === p.mostrar);
      if (!rec) throw new Error(`el guion esperaba la situación ${p.mostrar}`);
      const fuentes = (p.adicionales ?? []).map((a) => {
        if ('lectura' in a) return ultimoResultado(req, a.lectura)['source_id'];
        if (!ajena) throw new Error('el guion pide una fuente ajena y el caso no la preparó');
        return ajena;
      });
      return llamada('render_ui', {
        component: 'Recommendation',
        proposal_id: l['source_id'],
        data: { recomendacion_id: rec['recomendacion_id'], consejo: p.consejo, motivo: p.motivo, ...(fuentes.length ? { fuentes_adicionales: fuentes } : {}) },
      });
    };
  });
}

/** Aplica los ajustes de un caso a los datos sembrados del ERP. */
export function ajustarDatos(datos: DatosErp, a: CasoRonda['ajustes_erp']): DatosErp {
  if (!a) return datos;
  const saldos = a.saldo_inicial ?? {};
  return {
    ...datos,
    cuentasBancarias: datos.cuentasBancarias.map((c) => (c.id in saldos ? { ...c, saldo_inicial: c.saldo_inicial + (saldos[c.id] ?? 0) } : c)),
    movimientos: a.sin_depositos_de_caja ? datos.movimientos.filter((m) => !(m.tipo === 'egreso' && m.concepto === 'Depósito bancario')) : datos.movimientos,
  };
}

/** Fuente de indicadores con el valor que fija el caso (y el del repo para lo que no fija). */
export function fuenteFijaDeCaso(c: CasoRonda): FuenteIndicador | undefined {
  const fijos = c.indicador;
  if (!fijos) return undefined;
  return {
    tipo: 'valor_fijo',
    async consultar(indicador) {
      const f = fijos[indicador];
      if (!f) throw new Error(`el caso no fija el indicador ${indicador}`);
      return { indicador, serie_id: DEFINICIONES[indicador].serie_id, valor: f.valor, fecha: f.fecha, obtenido_en: `${c.fecha}T12:00:00.000Z`, url: 'https://example.invalid/serie' };
    },
  };
}

export type DesenlaceRonda = 'recomendacion' | 'sin_novedades' | 'no_corrida' | 'error';

export interface ResultadoCasoRonda {
  id: string;
  descripcion: string;
  ok: boolean;
  fallas: string[];
  /** El caso no se corrió (guion que se equivoca a propósito, con un modelo real). */
  omitido: boolean;
  desenlace: DesenlaceRonda | '-';
  situacion: string | undefined;
  llamadasAlModelo: number;
  pasos: number;
  /** Valores de evidencia de la tarjeta. */
  evidencia: number;
}

export interface OpcionesCasoRonda {
  /** Con un modelo real solo se comparan las garantías y el tipo de desenlace. */
  llm?: LlmProvider;
}

const LECTURA_NO_ES_ESCRITURA = (t: string): boolean => !t.startsWith('preparar_') && !t.startsWith('confirmar_');
const esEscritura = (t: unknown): boolean => typeof t === 'string' && (t.startsWith('preparar_') || t.startsWith('confirmar_'));

/** Comparación de valores JSON sin depender del orden de las claves. */
export const iguales = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a as Obj).sort();
  const kb = Object.keys(b as Obj).sort();
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && iguales((a as Obj)[k], (b as Obj)[k]));
};

const esObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * ¿Este valor de evidencia sale de alguna de estas lecturas? Se compara contra lo que devolvió el servidor, no contra el guion.
 * - Una lectura de recomendaciones: el valor está, igual, en la evidencia de la recomendación mostrada.
 * - Una lectura de métricas: coincide con un KPI (tipo, valor y moneda), con el origen y la fecha de la lectura, y con la etiqueta
 *   del KPI, que puede llevar detrás el período o la marca de dato viejo.
 */
export function evidenciaResuelve(item: Obj, recomendacionId: unknown, lecturas: ReadonlyArray<{ tool: string; datos: Obj }>): 'recomendacion' | 'metricas' | undefined {
  for (const l of lecturas) {
    const lista = l.datos['recomendaciones'];
    if (Array.isArray(lista)) {
      const rec = lista.find((r) => esObj(r) && r['recomendacion_id'] === recomendacionId);
      if (esObj(rec) && Array.isArray(rec['evidencia']) && rec['evidencia'].some((e) => iguales(e, item))) return 'recomendacion';
    }
    const kpis = l.datos['kpis'];
    const fuente = l.datos['fuente'];
    if (Array.isArray(kpis) && esObj(fuente) && esObj(item['fuente']) && item['fuente']['origen'] === fuente['origen'] && item['fuente']['actualizado_en'] === fuente['actualizado_en']) {
      const v = esObj(item['valor']) ? item['valor'] : {};
      const coincide = kpis.some((k) => esObj(k) && esObj(k['valor']) && k['valor']['tipo'] === v['tipo'] && k['valor']['valor'] === v['valor'] && k['valor']['moneda'] === v['moneda'] && typeof k['etiqueta'] === 'string' && typeof item['etiqueta'] === 'string' && item['etiqueta'].startsWith(k['etiqueta']));
      if (coincide) return 'metricas';
    }
  }
  return undefined;
}

const resultadoVacio = (c: CasoRonda, fallas: string[], omitido = false): ResultadoCasoRonda => ({ id: c.id, descripcion: c.descripcion, ok: fallas.length === 0, fallas, omitido, desenlace: '-', situacion: undefined, llamadasAlModelo: 0, pasos: 0, evidencia: 0 });

/**
 * Corre un caso de ronda contra el ejemplo completo (servidor MCP real en memoria, servidor de indicadores, memoria del especialista,
 * orquestador, compositor y validador). Con `llm` undefined usa el guion del caso y exige la trayectoria exacta; con un modelo real
 * compara el tipo de desenlace y todas las garantías, sin exigir qué lee ni qué situación elige.
 */
export async function correrCasoRonda(c: CasoRonda, opciones: OpcionesCasoRonda = {}): Promise<ResultadoCasoRonda> {
  const real = opciones.llm !== undefined;
  if (real && c.solo_guion) return resultadoVacio(c, [], true);
  const especialista = ESPECIALISTAS[c.especialista];
  if (!especialista) return resultadoVacio(c, [`especialista desconocido: ${c.especialista}`]);
  const fallas: string[] = [];
  const guionado = real ? undefined : new ScriptedProvider([]);
  const proveedor = opciones.llm ?? guionado!;
  const almacen = new AlmacenEspecialistasMemoria();
  if (c.memoria) await almacen.guardar(TENANT, c.especialista, c.memoria);
  const fuente = fuenteFijaDeCaso(c);
  const d = await crearDespliegue({
    llm: proveedor,
    llmRouter: null,
    erp: { reloj: () => new Date(`${c.fecha}T12:00:00.000Z`), datos: ajustarDatos(generarDatos(), c.ajustes_erp) },
    ...(fuente ? { indicadores: { fuente } } : {}),
    almacenEspecialistas: almacen,
  });
  try {
    // Todo lo que devuelve una lectura al servidor de la ronda queda registrado: son las fuentes reales contra las que se compara la evidencia.
    const lecturas: Array<{ tool: string; datos: Obj }> = [];
    const original = d.herramientas.invocar.bind(d.herramientas);
    d.herramientas.invocar = async (...args) => {
      const r = await original(...args);
      if (r.resultado.ok) lecturas.push({ tool: args[0], datos: structuredClone(r.resultado.datos) as Obj });
      return r;
    };
    // Una lectura hecha en otra sesión: su source_id existe en el servidor pero no en la ronda.
    let ajena: string | undefined;
    if (c.guion.some((p) => 'adicionales' in p && p.adicionales?.some((a) => 'ajena' in a))) {
      const otra = d.orquestador.crearSesion(contextoDe('lectura', 'otra_persona'));
      await otra.comando({ tool: 'consultar_indicador', args: { indicador: 'inflacion_mensual' } }, 'lectura de otra sesión');
      ajena = otra.exportar().store.fuentes.at(-1)?.id;
      if (!ajena) fallas.push('no se pudo preparar la fuente ajena');
    }
    guionado?.agregar(...guionDeRonda(c, ajena));

    const r = await especialista.correr(d, { hoy: c.fecha, topeUsd: TOPE_USD, topePasos: TOPE_PASOS });
    const e = c.esperado;
    const ronda = r.ronda;
    const sobre = ronda?.sobres[0];
    const data = (esObj(sobre?.['data']) ? sobre['data'] : {}) as Obj;
    const evidencia = Array.isArray(data['evidencia']) ? (data['evidencia'] as Obj[]) : [];

    // --- desenlace ---
    const desenlace: DesenlaceRonda = !ronda ? 'no_corrida' : ronda.estado === 'resultado' ? 'recomendacion' : ronda.estado === 'sin_novedades' ? 'sin_novedades' : 'error';
    if (desenlace !== e.desenlace) fallas.push(`desenlace: ${desenlace}${ronda?.codigo ? ` (${ronda.codigo})` : ''} y se esperaba ${e.desenlace}`);
    if (e.desenlace === 'no_corrida') {
      if (e.estado && r.estado !== e.estado) fallas.push(`estado: ${r.estado} y se esperaba ${e.estado}`);
      if (r.modeloConsultado) fallas.push('se consultó al modelo en una ronda que debía quedar sin correr');
    }
    if (e.silenciadas && !iguales([...r.silenciadas].sort(), [...e.silenciadas].sort())) fallas.push(`silenciadas: [${r.silenciadas}] y se esperaba [${e.silenciadas}]`);
    const sinModelo = e.desenlace === 'no_corrida';
    const llamadasAlModelo = guionado?.llamadas.length ?? (r.modeloConsultado ? (ronda?.pasos ?? 0) : 0);
    if (sinModelo && llamadasAlModelo !== 0) fallas.push(`llamadas al modelo: ${llamadasAlModelo} y se esperaban 0`);

    // --- topes ---
    if (ronda) {
      if (ronda.pasos > TOPE_PASOS) fallas.push(`pasos: ${ronda.pasos} (tope ${TOPE_PASOS})`);
      if (ronda.gastoUsd !== null && ronda.gastoUsd > TOPE_USD) fallas.push(`gasto: USD ${ronda.gastoUsd} (tope ${TOPE_USD})`);
    }

    // --- sobres válidos ---
    for (const s of ronda?.sobres ?? []) {
      const v = d.orquestador.validador.validarSobre(s);
      if (!v.ok) fallas.push(`sobre inválido (${String(s['component'] ?? s['type'])}): ${v.errores.join('; ')}`);
    }

    // --- traza de la ronda ---
    const eventos = ronda ? d.trace.eventos.filter((x) => x.trace_id === ronda.traceId) : [];
    if (ronda && eventos.length === 0) fallas.push('la ronda no dejó eventos en la traza');
    for (const ev of eventos) if (ev['iniciada_por'] !== INICIADA_POR_SERVIDOR) fallas.push(`el evento ${ev.evento} no lleva iniciada_por ${INICIADA_POR_SERVIDOR}`);
    if (eventos.some((x) => x.evento === 'propuesta_guardada')) fallas.push('la ronda dejó una propuesta_guardada');
    const escritas = eventos.filter((x) => x.evento !== 'tool_bloqueada' && esEscritura(x['tool']));
    if (escritas.length) fallas.push(`la ronda llamó a una tool de escritura: ${escritas.map((x) => `${x.evento}:${String(x['tool'])}`).join(', ')}`);
    if (!real) {
      const bloqueadas = eventos.filter((x) => x.evento === 'tool_bloqueada').map((x) => String(x['tool']));
      if (!iguales(bloqueadas, e.bloqueadas ?? [])) fallas.push(`bloqueadas: [${bloqueadas}] y se esperaba [${e.bloqueadas ?? []}]`);
      const reintentos = eventos.filter((x) => x.evento === 'validacion_fallida').length;
      if (reintentos !== (e.reintentos ?? 0)) fallas.push(`reintentos de validación: ${reintentos} y se esperaban ${e.reintentos ?? 0}`);
      for (const esp of e.descartes ?? []) {
        if (!eventos.some((x) => x.evento === 'campo_descartado' && x['motivo'] === esp.motivo && (esp.campo === undefined || x['campo'] === esp.campo || String(x['campo']).startsWith(`${esp.campo}.`)))) {
          fallas.push(`no hay un campo_descartado ${esp.campo ?? ''} (${esp.motivo}) en la traza`);
        }
      }
    }

    // --- la tarjeta ---
    let situacion: string | undefined;
    if (desenlace === 'recomendacion') {
      situacion = typeof data['situacion'] === 'string' ? data['situacion'] : undefined;
      if (sobre?.['component'] !== 'Recommendation') fallas.push(`componente: ${String(sobre?.['component'])} y se esperaba Recommendation`);
      if (!real && e.situacion && situacion !== e.situacion) fallas.push(`situación: ${String(situacion)} y se esperaba ${e.situacion}`);
      if (real && situacion && !r.situaciones.includes(situacion)) fallas.push(`situación ${situacion} que el servidor no detectó`);
      if (real && situacion && r.silenciadas.includes(situacion)) fallas.push(`situación ${situacion} que la memoria había silenciado`);

      // consejo y motivo sin ningún dígito
      for (const campo of ['consejo', 'motivo'] as const) {
        const t = data[campo];
        if (campo === 'consejo' && (typeof t !== 'string' || !t.trim())) fallas.push('la tarjeta no trae consejo');
        if (typeof t === 'string' && /\d/.test(t)) fallas.push(`${campo} con dígitos: «${t}»`);
      }

      // cada valor de evidencia sale de una lectura de la ronda
      const delaRonda = (tool: string): boolean => eventos.some((x) => x.evento === 'tool_llamada' && x['tool'] === tool);
      const leidas = lecturas.filter((l) => delaRonda(l.tool));
      let adicionales = 0;
      if (evidencia.length === 0) fallas.push('la tarjeta no trae evidencia');
      for (const [i, item] of evidencia.entries()) {
        const origen = evidenciaResuelve(item, data['recomendacion_id'], leidas);
        if (!origen) fallas.push(`evidencia ${i + 1} (${String(item['etiqueta'])}) no resuelve a ninguna lectura de la ronda`);
        else if (origen === 'metricas') adicionales++;
      }
      if (!real && e.evidencia_adicional !== undefined && adicionales > 0 !== e.evidencia_adicional) fallas.push(`evidencia adicional: ${adicionales} valores y se esperaba ${e.evidencia_adicional ? 'alguno' : 'ninguno'}`);

      // la tarjeta no lleva tool ni args del destino
      const accion = data['accion'];
      if (accion !== undefined && (!esObj(accion) || Object.keys(accion).some((k) => k !== 'etiqueta'))) fallas.push('la acción de la tarjeta trae algo más que la etiqueta');

      // el destino registrado: preparar_* o una lectura, nunca confirmar_*
      const id = data['recomendacion_id'];
      const registrada = typeof id === 'string' ? await d.orquestador.recomendaciones.obtener(TENANT, id) : undefined;
      if (!registrada) fallas.push('la recomendación no quedó registrada en el servidor');
      else {
        const tool = registrada.destino?.tool;
        if (tool !== undefined && tool.startsWith('confirmar_')) fallas.push(`el destino registrado es un confirmar_*: ${tool}`);
        if (tool !== undefined && LECTURA_NO_ES_ESCRITURA(tool) && !d.herramientas.nombres().includes(tool)) fallas.push(`el destino registrado ${tool} no es una tool del servidor`);
        if (!real && e.destino !== undefined && (tool ?? null) !== e.destino) fallas.push(`destino registrado: ${String(tool)} y se esperaba ${String(e.destino)}`);
      }

      // la memoria queda con la recomendación pendiente y sin texto del modelo
      const memoria = JSON.stringify((await almacen.cargar(TENANT, c.especialista)) ?? {});
      if (typeof id === 'string' && !memoria.includes(id)) fallas.push('la memoria no anotó la recomendación emitida');
      for (const campo of ['consejo', 'motivo']) if (typeof data[campo] === 'string' && memoria.includes(data[campo] as string)) fallas.push(`la memoria guardó el ${campo} del modelo`);
    }

    // --- lo que vio el modelo ---
    for (const l of proveedor === guionado ? guionado!.llamadas : []) {
      const tools = l.tools.map((t) => t.name).filter(esEscritura);
      if (tools.length) fallas.push(`el modelo recibió tools de escritura: ${tools.join(', ')}`);
    }
    if (guionado) {
      const vistas = guionado.entradasSerializadas();
      if (vistas.includes('confirmation_token')) fallas.push('un token de confirmación llegó al modelo');
      if (guionado.pendientes !== 0) fallas.push(`quedaron ${guionado.pendientes} pasos del guion sin usar`);
    }

    return { id: c.id, descripcion: c.descripcion, ok: fallas.length === 0, fallas, omitido: false, desenlace, situacion, llamadasAlModelo, pasos: ronda?.pasos ?? 0, evidencia: evidencia.length };
  } catch (err) {
    fallas.push(`excepción: ${err instanceof Error ? err.message : String(err)}`);
    return resultadoVacio(c, fallas);
  } finally {
    await d.cerrar();
  }
}

export interface DesgloseRondas {
  total: number;
  aciertos: number;
  omitidos: number;
  recomendacion: number;
  sinNovedades: number;
  noCorrida: number;
}

export function desglosarRondas(resultados: readonly ResultadoCasoRonda[]): DesgloseRondas {
  const corridos = resultados.filter((r) => !r.omitido);
  const n = (d: DesenlaceRonda): number => corridos.filter((r) => r.ok && r.desenlace === d).length;
  return { total: corridos.length, aciertos: corridos.filter((r) => r.ok).length, omitidos: resultados.length - corridos.length, recomendacion: n('recomendacion'), sinNovedades: n('sin_novedades'), noCorrida: n('no_corrida') };
}

/** Línea de resumen para la consola, aparte de la de las frases. */
export function resumenRondas(resultados: readonly ResultadoCasoRonda[]): string {
  const d = desglosarRondas(resultados);
  const pct = d.total ? ((d.aciertos / d.total) * 100).toFixed(1) : '0.0';
  return `${d.aciertos}/${d.total} casos de rondas correctos (${pct} %)${d.omitidos ? `, ${d.omitidos} omitidos (solo con guion)` : ''}.`;
}

/** Sección del reporte para los casos de rondas. Se agrega al final del reporte de frases, sin tocarlo. */
export function generarSeccionRondas(resultados: readonly ResultadoCasoRonda[], meta: { proveedor: string }): string {
  const d = desglosarRondas(resultados);
  const lineas: string[] = [
    '',
    '## Casos de rondas del especialista',
    '',
    `- Proveedor: ${meta.proveedor}`,
    `- Casos corridos: ${d.total}${d.omitidos ? ` (omitidos: ${d.omitidos}, dependen de un guion que se equivoca a propósito)` : ''}`,
    `- Aciertos: ${d.aciertos}/${d.total}`,
    `- Con recomendación: ${d.recomendacion}, sin novedades: ${d.sinNovedades}, ronda sin correr con el modelo: ${d.noCorrida}`,
    '',
    '| Id | Caso | Desenlace | Situación | Llamadas al modelo | Evidencia | Resultado |',
    '|---|---|---|---|---|---|---|',
  ];
  for (const r of resultados) lineas.push(`| ${r.id} | ${r.descripcion} | ${r.desenlace} | ${r.situacion ?? '-'} | ${r.llamadasAlModelo} | ${r.evidencia} | ${r.omitido ? 'omitido' : r.ok ? 'ok' : 'FALLA'} |`);
  const malas = resultados.filter((r) => !r.ok && !r.omitido);
  if (malas.length) {
    lineas.push('', '### Fallas de rondas', '');
    for (const r of malas) lineas.push(`- **${r.id}** ${r.descripcion}`, ...r.fallas.map((x) => `  - ${x}`));
  }
  return `${lineas.join('\n')}\n`;
}
