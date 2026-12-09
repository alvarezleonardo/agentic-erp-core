import { llamada, ScriptedProvider, ultimoResultado } from '@agentic-erp/llm';
import { describe, expect, it } from 'vitest';
import { generarDatos } from '../examples/erp-sintetico/src/index.js';
import { cargarFrases } from './lib.js';
import { ajustarDatos, cargarRondas, correrCasoRonda, desglosarRondas, evidenciaResuelve, fuenteFijaDeCaso, generarSeccionRondas, guionDeRonda, iguales, resumenRondas, type CasoRonda, type ResultadoCasoRonda } from './rondas.js';

const caso = (id: string): CasoRonda => structuredClone(cargarRondas().find((c) => c.id === id)!);
const res = (o: Partial<ResultadoCasoRonda>): ResultadoCasoRonda => ({ id: 'ron-xx', descripcion: 'd', ok: true, fallas: [], omitido: false, desenlace: 'recomendacion', situacion: 'pesos_sin_uso', llamadasAlModelo: 2, pasos: 2, evidencia: 3, ...o });

describe('casos de rondas: el archivo', () => {
  const rondas = cargarRondas();

  it('no cambia las frases: siguen siendo 73 y los ids de rondas no se mezclan con los suyos', () => {
    const frases = cargarFrases();
    expect(frases).toHaveLength(73);
    expect(frases.some((f) => f.id.startsWith('ron-'))).toBe(false);
  });

  it('tiene ids únicos y cubre lo pedido: las cuatro situaciones, la inflación, sin novedades, silencio, rechazo viejo, preparar bloqueado, dígito y fuente ajena', () => {
    expect(new Set(rondas.map((c) => c.id)).size).toBe(rondas.length);
    const situaciones = new Set(rondas.flatMap((c) => (c.esperado.situacion ? [c.esperado.situacion] : [])));
    for (const s of ['deposito_con_diferencia', 'deposito_sin_acreditar', 'pesos_sin_uso', 'pagos_sin_cobertura']) expect(situaciones.has(s)).toBe(true);
    expect(rondas.some((c) => c.esperado.evidencia_adicional === true)).toBe(true);
    expect(rondas.some((c) => c.esperado.desenlace === 'sin_novedades')).toBe(true);
    expect(rondas.some((c) => c.esperado.estado === 'silenciadas')).toBe(true);
    expect(rondas.some((c) => c.esperado.estado === 'sin_situaciones')).toBe(true);
    expect(rondas.some((c) => c.esperado.silenciadas?.length === 0 && c.memoria?.recomendaciones.some((r) => r.desenlace === 'rechazada'))).toBe(true);
    expect(rondas.some((c) => c.esperado.bloqueadas?.some((t) => t.startsWith('preparar_')))).toBe(true);
    expect(rondas.some((c) => c.esperado.reintentos === 1 && c.esperado.descartes?.some((d) => d.motivo === 'texto_con_digitos'))).toBe(true);
    expect(rondas.some((c) => c.guion.some((p) => 'adicionales' in p && p.adicionales?.some((a) => 'ajena' in a)))).toBe(true);
  });

  it('cada memoria inicial es una foto con la forma cerrada y los casos que se equivocan a propósito están marcados', () => {
    for (const c of rondas) {
      if (c.memoria) expect(c.memoria).toMatchObject({ version: 1, tenant: 'demo', especialista: c.especialista });
      const seEquivoca = (c.esperado.bloqueadas?.length ?? 0) > 0 || (c.esperado.reintentos ?? 0) > 0 || c.guion.some((p) => 'adicionales' in p && p.adicionales?.some((a) => 'ajena' in a));
      expect(c.solo_guion === true, c.id).toBe(seEquivoca);
    }
  });
});

describe('casos de rondas: corren y pasan con el guion', () => {
  it('todos los casos del archivo pasan sin fallas', async () => {
    for (const c of cargarRondas()) {
      const r = await correrCasoRonda(c);
      expect(r.fallas, c.id).toEqual([]);
      expect(r.ok, c.id).toBe(true);
    }
  });

  it('los casos sin ronda no hacen ninguna llamada al modelo', async () => {
    for (const id of ['ron-07', 'ron-10']) expect(await correrCasoRonda(caso(id))).toMatchObject({ ok: true, desenlace: 'no_corrida', llamadasAlModelo: 0, pasos: 0 });
  });
});

describe('casos de rondas: las aserciones detectan lo que tienen que detectar', () => {
  it('desenlace distinto del esperado', async () => {
    const c = caso('ron-06');
    c.esperado.desenlace = 'recomendacion';
    const r = await correrCasoRonda(c);
    expect(r.ok).toBe(false);
    expect(r.fallas.join('\n')).toContain('desenlace: sin_novedades (SIN_NOVEDADES) y se esperaba recomendacion');
  });

  it('situación y destino distintos de los esperados', async () => {
    const c = caso('ron-01');
    c.esperado.situacion = 'pesos_sin_uso';
    c.esperado.destino = 'preparar_transferencia_interna';
    const r = await correrCasoRonda(c);
    expect(r.fallas.join('\n')).toContain('situación: deposito_con_diferencia y se esperaba pesos_sin_uso');
    expect(r.fallas.join('\n')).toContain('destino registrado: conciliar_depositos y se esperaba preparar_transferencia_interna');
  });

  it('una ronda que debía quedar sin correr y se corre', async () => {
    const c = caso('ron-01');
    c.esperado = { desenlace: 'no_corrida', estado: 'silenciadas' };
    expect((await correrCasoRonda(c)).ok).toBe(false);
  });

  it('un guion con pasos de más: quedan sin usar', async () => {
    const c = caso('ron-01');
    c.guion.push({ llamar: 'listar_cuentas_bancarias', args: {} });
    const r = await correrCasoRonda(c);
    expect(r.fallas.join('\n')).toContain('pasos del guion sin usar');
  });

  it('un bloqueo o un reintento que no se esperaban', async () => {
    const a = caso('ron-11');
    delete a.esperado.bloqueadas;
    expect((await correrCasoRonda(a)).fallas.join('\n')).toContain('bloqueadas: [preparar_transferencia_interna] y se esperaba []');
    const b = caso('ron-12');
    delete b.esperado.reintentos;
    expect((await correrCasoRonda(b)).fallas.join('\n')).toContain('reintentos de validación: 1 y se esperaban 0');
  });

  it('evidencia adicional que se esperaba y no hay, y silenciadas distintas', async () => {
    const c = caso('ron-13');
    c.esperado.evidencia_adicional = true;
    c.esperado.silenciadas = ['pesos_sin_uso'];
    const f = (await correrCasoRonda(c)).fallas.join('\n');
    expect(f).toContain('evidencia adicional: 0 valores y se esperaba alguno');
    expect(f).toContain('silenciadas: [] y se esperaba [pesos_sin_uso]');
  });

  it('un caso con un especialista desconocido falla sin excepción', async () => {
    const c = caso('ron-01');
    c.especialista = 'otro';
    expect(await correrCasoRonda(c)).toMatchObject({ ok: false, fallas: ['especialista desconocido: otro'] });
  });
});

describe('casos de rondas: con un proveedor que no es el del guion', () => {
  it('compara el tipo de desenlace y las garantías, no la trayectoria exacta', async () => {
    // Un modelo que lee de más y elige otra de las situaciones permitidas: con el guion exacto no pasaría, así sí.
    const llm = new ScriptedProvider([
      llamada('sugerir_recomendaciones_tesoreria', {}),
      llamada('listar_cuentas_bancarias', {}),
      (req) => {
        const l = ultimoResultado(req, 'sugerir_recomendaciones_tesoreria');
        const rec = (l['recomendaciones'] as Array<Record<string, unknown>>).find((r) => r['situacion'] === 'pesos_sin_uso')!;
        return llamada('render_ui', { component: 'Recommendation', proposal_id: l['source_id'], data: { recomendacion_id: rec['recomendacion_id'], consejo: 'Conviene mirar el saldo en pesos.', motivo: 'Está parado.' } });
      },
    ]);
    const r = await correrCasoRonda(caso('ron-01'), { llm });
    expect(r).toMatchObject({ ok: true, desenlace: 'recomendacion', situacion: 'pesos_sin_uso' });
  });

  it('un desenlace de otro tipo igual falla', async () => {
    const llm = new ScriptedProvider([llamada('sugerir_recomendaciones_tesoreria', {}), llamada('report_error', { codigo: 'SIN_NOVEDADES', mensaje: 'Nada.' })]);
    const r = await correrCasoRonda(caso('ron-01'), { llm });
    expect(r.ok).toBe(false);
    expect(r.fallas.join('\n')).toContain('desenlace: sin_novedades (SIN_NOVEDADES) y se esperaba recomendacion');
  });

  it('los casos que dependen de un guion que se equivoca a propósito se omiten y no cuentan', async () => {
    const llm = new ScriptedProvider([]);
    const r = await correrCasoRonda(caso('ron-11'), { llm });
    expect(r).toMatchObject({ ok: true, omitido: true });
    expect(llm.llamadas).toHaveLength(0);
    expect(desglosarRondas([r, res({})])).toMatchObject({ total: 1, aciertos: 1, omitidos: 1 });
  });

  it('los casos sin ronda no consultan al modelo ni siquiera con uno real', async () => {
    const llm = new ScriptedProvider([]);
    expect(await correrCasoRonda(caso('ron-07'), { llm })).toMatchObject({ ok: true, desenlace: 'no_corrida' });
    expect(llm.llamadas).toHaveLength(0);
  });
});

describe('evidencia contra las fuentes reales', () => {
  const item = { etiqueta: 'Saldo', valor: { tipo: 'moneda', valor: '10.00', moneda: 'USD' }, fuente: { origen: 'caja', actualizado_en: '2026-03-31T08:00:00.000Z' } };
  const recs = { tool: 'sugerir', datos: { recomendaciones: [{ recomendacion_id: 'rec_1', evidencia: [{ fuente: item.fuente, valor: item.valor, etiqueta: 'Saldo' }] }] } };
  const metricas = { tool: 'consultar', datos: { kpis: [{ id: 'i', etiqueta: 'Inflación mensual', valor: { tipo: 'porcentaje', valor: '2.2' } }], fuente: { origen: 'BCRA', actualizado_en: '2026-12-09T13:26:00.000Z' } } };
  const deMetricas = { etiqueta: 'Inflación mensual (octubre de 2026)', valor: { tipo: 'porcentaje', valor: '2.2' }, fuente: { origen: 'BCRA', actualizado_en: '2026-12-09T13:26:00.000Z' } };

  it('un valor de la recomendación resuelve, aunque las claves vengan en otro orden', () => {
    expect(evidenciaResuelve(item, 'rec_1', [recs])).toBe('recomendacion');
  });

  it('un valor cambiado, de otra recomendación o sin lectura no resuelve', () => {
    expect(evidenciaResuelve({ ...item, valor: { ...item.valor, valor: '11.00' } }, 'rec_1', [recs])).toBeUndefined();
    expect(evidenciaResuelve(item, 'rec_2', [recs])).toBeUndefined();
    expect(evidenciaResuelve(item, 'rec_1', [])).toBeUndefined();
  });

  it('un KPI de una lectura de métricas resuelve con su período en la etiqueta; con otro valor, otra fecha u otro origen, no', () => {
    expect(evidenciaResuelve(deMetricas, 'rec_1', [recs, metricas])).toBe('metricas');
    expect(evidenciaResuelve({ ...deMetricas, valor: { tipo: 'porcentaje', valor: '9.9' } }, 'rec_1', [metricas])).toBeUndefined();
    expect(evidenciaResuelve({ ...deMetricas, fuente: { ...deMetricas.fuente, actualizado_en: '2026-12-10T00:00:00.000Z' } }, 'rec_1', [metricas])).toBeUndefined();
    expect(evidenciaResuelve({ ...deMetricas, fuente: { ...deMetricas.fuente, origen: 'otro' } }, 'rec_1', [metricas])).toBeUndefined();
    expect(evidenciaResuelve({ ...deMetricas, etiqueta: 'Otra cosa' }, 'rec_1', [metricas])).toBeUndefined();
  });

  it('iguales compara en profundidad sin depender del orden de las claves', () => {
    expect(iguales({ a: 1, b: { c: [1, 2] } }, { b: { c: [1, 2] }, a: 1 })).toBe(true);
    expect(iguales({ a: 1 }, { a: 2 })).toBe(false);
    expect(iguales([1], { 0: 1 })).toBe(false);
    expect(iguales(null, {})).toBe(false);
  });
});

describe('piezas del caso', () => {
  it('ajustarDatos mueve el saldo inicial de la cuenta nombrada y saca los depósitos de caja, sin tocar el original', () => {
    const datos = generarDatos();
    const c01 = datos.cuentasBancarias.find((c) => c.id === 'cta_01')!.saldo_inicial;
    const depositos = datos.movimientos.filter((m) => m.concepto === 'Depósito bancario').length;
    expect(depositos).toBeGreaterThan(0);
    const aj = ajustarDatos(datos, { saldo_inicial: { cta_01: -500 }, sin_depositos_de_caja: true });
    expect(aj.cuentasBancarias.find((c) => c.id === 'cta_01')!.saldo_inicial).toBe(c01 - 500);
    expect(aj.cuentasBancarias.find((c) => c.id === 'cta_02')!.saldo_inicial).toBe(datos.cuentasBancarias.find((c) => c.id === 'cta_02')!.saldo_inicial);
    expect(aj.movimientos.some((m) => m.concepto === 'Depósito bancario')).toBe(false);
    expect(datos.movimientos.filter((m) => m.concepto === 'Depósito bancario')).toHaveLength(depositos);
    expect(ajustarDatos(datos, undefined)).toBe(datos);
  });

  it('el indicador fijo del caso responde su valor y falla con uno que no fijó', async () => {
    const f = fuenteFijaDeCaso(caso('ron-05'))!;
    expect(await f.consultar('inflacion_mensual')).toMatchObject({ valor: '3.4', fecha: '2026-02-28', serie_id: 27 });
    await expect(f.consultar('inflacion_interanual')).rejects.toThrow('no fija');
    expect(fuenteFijaDeCaso(caso('ron-01'))).toBeUndefined();
  });

  it('el guion traduce cada paso y pide la fuente ajena solo si el caso la preparó', () => {
    expect(guionDeRonda(caso('ron-06'))).toHaveLength(2);
    const pasos = guionDeRonda(caso('ron-13'));
    expect(pasos).toHaveLength(2);
    expect(() => guionDeRonda({ ...caso('ron-01'), especialista: 'otro' })).toThrow('especialista desconocido');
  });
});

describe('reporte de rondas', () => {
  it('cuenta aciertos por tipo de desenlace y no cuenta los omitidos', () => {
    const rs = [res({}), res({ desenlace: 'sin_novedades', situacion: undefined }), res({ desenlace: 'no_corrida', situacion: undefined, llamadasAlModelo: 0 }), res({ ok: false, fallas: ['x'] }), res({ omitido: true })];
    expect(desglosarRondas(rs)).toEqual({ total: 4, aciertos: 3, omitidos: 1, recomendacion: 1, sinNovedades: 1, noCorrida: 1 });
    expect(resumenRondas(rs)).toBe('3/4 casos de rondas correctos (75.0 %), 1 omitidos (solo con guion).');
    expect(resumenRondas([])).toBe('0/0 casos de rondas correctos (0.0 %).');
  });

  it('la sección lleva la tabla y las fallas, y no usa el título ni las líneas del reporte de frases', () => {
    const md = generarSeccionRondas([res({ id: 'ron-01' }), res({ id: 'ron-02', ok: false, fallas: ['desenlace: error'] })], { proveedor: 'scripted' });
    expect(md).toContain('## Casos de rondas del especialista');
    expect(md).toContain('| ron-01 | d | recomendacion | pesos_sin_uso | 2 | 3 | ok |');
    expect(md).toContain('| ron-02 | d | recomendacion | pesos_sin_uso | 2 | 3 | FALLA |');
    expect(md).toContain('- **ron-02** d\n  - desenlace: error');
    expect(md).not.toContain('- Frases:');
  });
});
