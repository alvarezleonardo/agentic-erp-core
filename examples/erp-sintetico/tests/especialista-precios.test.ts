import { AlmacenEspecialistasMemoria } from '@agentic-erp/core';
import { llamada, ScriptedProvider, ultimoResultado, type PasoGuion } from '@agentic-erp/llm';
import { describe, expect, it } from 'vitest';
import { ErpSintetico, HOY, MAX_ID_RECOMENDACION, contextoDe, correrRondaEspecialista, crearDespliegue, generarDatos, obtenerEspecialista, type Despliegue } from '../src/index.js';

type Obj = Record<string, unknown>;
const TOOL = 'sugerir_recomendaciones_precios';
const TEXTO = { consejo: 'Conviene revisarlo con calma hoy.', motivo: 'Los números del servidor lo justifican.' };

const mostrar = (situacion: string): PasoGuion[] => [
  llamada(TOOL, {}),
  (req) => {
    const l = ultimoResultado(req, TOOL);
    const r = (l['recomendaciones'] as Obj[]).find((x) => x['situacion'] === situacion)!;
    return llamada('render_ui', { component: 'Recommendation', proposal_id: l['source_id'], data: { recomendacion_id: r['recomendacion_id'], ...TEXTO } });
  },
];

const nuevo = async (llm: ScriptedProvider, dia = HOY, almacen = new AlmacenEspecialistasMemoria()): Promise<Despliegue> =>
  crearDespliegue({ llm, llmRouter: null, erp: { reloj: () => new Date(`${dia}T12:00:00.000Z`) }, almacenEspecialistas: almacen });

const detectar = (datos = generarDatos()) => new ErpSintetico({ datos }).sugerirRecomendacionesPrecios().recomendaciones;

describe('tool sugerir_recomendaciones_precios', () => {
  const salida = detectar();
  const de = (s: string) => salida.filter((r) => r.situacion === s);

  it('con la semilla dispara dos recomendaciones: el monitor bajo el costo en Distribuidores (alta) y el escritorio con margen bajo en Mayorista (media)', () => {
    expect(salida.map((r) => [r.situacion, r.prioridad, r.recomendacion_id.slice(-13)])).toEqual([
      ['precio_bajo_costo', 'alta', 'art_003_lp_03'],
      ['margen_bajo', 'media', 'art_002_lp_02'],
    ]);
    for (const r of salida) {
      expect(r.especialista).toBe('precios');
      expect(r.recomendacion_id.length).toBeLessThanOrEqual(MAX_ID_RECOMENDACION);
      for (const e of r.evidencia) expect(e.fuente.origen && e.fuente.actualizado_en).toBeTruthy();
    }
  });

  it('usa el cálculo de articulos_margen_bajo: la evidencia coincide con su fila y un precio bajo el costo no sale también como margen bajo', () => {
    const filas = new ErpSintetico().articulosMargenBajo({}).filas;
    expect(filas.map((f) => f['articulo_id'])).toEqual(expect.arrayContaining(['art_003', 'art_002']));
    expect(de('margen_bajo').some((r) => r.recomendacion_id.includes('art_003'))).toBe(false);
    expect(de('margen_bajo')[0]?.evidencia.map((e) => [e.etiqueta, e.valor.tipo, e.valor.valor])).toEqual([
      ['Precio de la lista', 'moneda', '209.00'],
      ['Costo', 'moneda', '195.00'],
      ['Margen', 'porcentaje', '6.7'],
      ['Margen mínimo', 'porcentaje', '15.0'],
    ]);
  });

  it('el destino es el historial de precios de ese artículo en esa lista, sin ningún precio propuesto', () => {
    expect(de('precio_bajo_costo')[0]?.accion).toEqual({ etiqueta: 'Ver el historial de precios', tool: 'historial_precios', args: { articulo_id: 'art_003', lista: 'lp_03' } });
    expect(de('margen_bajo')[0]?.accion).toEqual({ etiqueta: 'Ver el historial de precios', tool: 'historial_precios', args: { articulo_id: 'art_002', lista: 'lp_02' } });
    for (const r of salida) expect(JSON.stringify(r.accion?.args)).not.toMatch(/precio_nuevo|valor|modo/);
  });

  it('no dispara cuando se quita la condición: con el precio sobre el costo y el margen mínimo el Monitor sale como margen bajo, y con precios sanos no hay nada', () => {
    const datos = generarDatos();
    datos.preciosLista = datos.preciosLista.map((p) => (p.lista_id === 'lp_03' && p.articulo_id === 'art_003' ? { ...p, precio: 12_500 } : p));
    expect(detectar(datos).filter((r) => r.recomendacion_id.includes('art_003')).map((r) => r.situacion)).toEqual(['margen_bajo']);
    const sano = generarDatos();
    sano.preciosLista = sano.preciosLista.map((p) => {
      const a = sano.articulos.find((x) => x.id === p.articulo_id)!;
      return { ...p, precio: Math.max(p.precio, a.costo * 2) };
    });
    expect(detectar(sano)).toEqual([]);
  });

  it('el id lleva la fecha de la consulta', () => {
    const otro = new ErpSintetico({ reloj: () => new Date('2026-04-02T12:00:00.000Z') }).sugerirRecomendacionesPrecios().recomendaciones;
    const hoy = new ErpSintetico({ reloj: () => new Date('2026-03-31T12:00:00.000Z') }).sugerirRecomendacionesPrecios().recomendaciones;
    expect(hoy[0]!.recomendacion_id).toContain('20260331');
    expect(otro[0]!.recomendacion_id).toContain('20260402');
  });
});

describe('ronda del especialista de precios', () => {
  it('muestra una recomendación, la anota pendiente en la memoria de este especialista y no en la de otro', async () => {
    const d = await nuevo(new ScriptedProvider(mostrar('precio_bajo_costo')));
    expect(obtenerEspecialista('precios').herramientaDeteccion).toBe(TOOL);
    const r = await correrRondaEspecialista('precios', d, { hoy: HOY });
    expect(r).toMatchObject({ estado: 'resultado', modeloConsultado: true, silenciadas: [] });
    expect(r.ronda?.sobres[0]).toMatchObject({ component: 'Recommendation' });
    expect((await d.especialistas.cargar('demo', 'precios')).recomendaciones).toMatchObject([{ situacion: 'precio_bajo_costo', desenlace: 'pendiente', fecha: HOY }]);
    expect((await d.especialistas.cargar('demo', 'tesoreria')).recomendaciones).toEqual([]);
    expect(d.trace.eventos.some((e) => e.evento === 'propuesta_guardada')).toBe(false);
    await d.cerrar();
  });

  it('una situación descartada hace poco se silencia: sin consulta al modelo', async () => {
    const almacen = new AlmacenEspecialistasMemoria();
    const d1 = await nuevo(new ScriptedProvider(mostrar('precio_bajo_costo')), HOY, almacen);
    await correrRondaEspecialista('precios', d1, { hoy: HOY });
    const persona = d1.orquestador.crearSesion(contextoDe('operador'));
    const id = (await d1.especialistas.cargar('demo', 'precios')).recomendaciones[0]!.id;
    await persona.manejar({ v: '1.1', type: 'ui.action', message_id: 'm_1', intent_id: 'x', action_id: 'descartar', recomendacion_id: id });
    expect((await d1.especialistas.cargar('demo', 'precios')).recomendaciones[0]!.desenlace).toBe('rechazada');
    await d1.cerrar();

    const d2 = await nuevo(new ScriptedProvider([]), '2026-04-01', almacen);
    await d2.especialistas.actualizar('demo', 'precios', (m) => {
      for (const s of ['precio_bajo_costo', 'margen_bajo']) {
        m.registrar({ id: `rec_${s}`, situacion: s, fecha: '2026-04-01', desenlace: 'pendiente' });
        m.anotarDesenlace(`rec_${s}`, 'rechazada');
      }
    }, '2026-04-01T10:00:00.000Z');
    const r = await correrRondaEspecialista('precios', d2, { hoy: '2026-04-01' });
    expect(r).toMatchObject({ estado: 'silenciadas', modeloConsultado: false });
    expect(r.silenciadas).toEqual(expect.arrayContaining(['precio_bajo_costo', 'margen_bajo']));
    await d2.cerrar();
  });
});
