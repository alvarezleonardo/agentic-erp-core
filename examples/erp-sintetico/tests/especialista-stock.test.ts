import { AlmacenEspecialistasMemoria } from '@agentic-erp/core';
import { llamada, ScriptedProvider, ultimoResultado, type PasoGuion } from '@agentic-erp/llm';
import { describe, expect, it } from 'vitest';
import { ErpSintetico, HOY, MAX_ID_RECOMENDACION, contextoDe, correrRondaEspecialista, crearDespliegue, generarDatos, obtenerEspecialista, type Despliegue } from '../src/index.js';

type Obj = Record<string, unknown>;
const TOOL = 'sugerir_recomendaciones_stock';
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

const detectar = (datos = generarDatos()) => new ErpSintetico({ datos }).sugerirRecomendacionesStock().recomendaciones;

describe('tool sugerir_recomendaciones_stock', () => {
  const salida = detectar();
  const de = (s: string) => salida.filter((r) => r.situacion === s);

  it('con la semilla dispara tres recomendaciones: la sin existencia (alta) y dos de cobertura baja (media), con origen y fecha en toda la evidencia', () => {
    expect(salida.map((r) => [r.situacion, r.prioridad, r.recomendacion_id.slice(-7)])).toEqual([
      ['sin_existencia', 'alta', 'art_007'],
      ['cobertura_baja', 'media', 'art_004'],
      ['cobertura_baja', 'media', 'art_010'],
    ]);
    for (const r of salida) {
      expect(r.especialista).toBe('stock');
      expect(r.recomendacion_id.length).toBeLessThanOrEqual(MAX_ID_RECOMENDACION);
      for (const e of r.evidencia) expect(e.fuente.origen && e.fuente.actualizado_en).toBeTruthy();
    }
  });

  it('el destino es la ficha del artículo, una lectura; el artículo sin existencia no sale también como cobertura baja', () => {
    expect(de('sin_existencia')[0]?.accion).toEqual({ etiqueta: 'Ver la ficha del artículo', tool: 'obtener_articulo', args: { articulo_id: 'art_007' } });
    expect(de('cobertura_baja')[0]?.accion).toEqual({ etiqueta: 'Ver la ficha del artículo', tool: 'obtener_articulo', args: { articulo_id: 'art_004' } });
    expect(de('cobertura_baja').some((r) => r.recomendacion_id.endsWith('art_007'))).toBe(false);
    for (const r of salida) expect(r.accion?.tool.startsWith('confirmar_') ?? false).toBe(false);
  });

  it('cobertura_baja usa la demanda diaria del artículo: el teclado con dos unidades cubre menos de un día', () => {
    expect(de('cobertura_baja')[0]?.evidencia.map((e) => [e.etiqueta, e.valor.valor])).toEqual([
      ['Existencia', '2'],
      ['Demanda diaria promedio, en unidades', '3.1'],
      ['Días de cobertura', '0.6'],
      ['Cobertura mínima, en días', '3'],
    ]);
  });

  it('no dispara cuando se quita la condición: con existencia suficiente no hay situaciones, y sin existencia cero no hay sin_existencia', () => {
    const lleno = generarDatos();
    lleno.articulos = lleno.articulos.map((a) => ({ ...a, existencia: Math.ceil(a.demanda * 10) + 1 }));
    expect(detectar(lleno)).toEqual([]);
    const con = generarDatos();
    con.articulos = con.articulos.map((a) => (a.id === 'art_007' ? { ...a, existencia: 50 } : a));
    expect(detectar(con).some((r) => r.situacion === 'sin_existencia')).toBe(false);
  });

  it('el id lleva la fecha de la consulta', () => {
    const otro = new ErpSintetico({ reloj: () => new Date('2026-04-02T12:00:00.000Z') }).sugerirRecomendacionesStock().recomendaciones;
    const hoy = new ErpSintetico({ reloj: () => new Date('2026-03-31T12:00:00.000Z') }).sugerirRecomendacionesStock().recomendaciones;
    expect(hoy[0]!.recomendacion_id).toContain('20260331');
    expect(otro[0]!.recomendacion_id).toContain('20260402');
  });
});

describe('ronda del especialista de stock', () => {
  it('muestra una recomendación, la anota pendiente en la memoria de este especialista y no en la de otro', async () => {
    const d = await nuevo(new ScriptedProvider(mostrar('sin_existencia')));
    expect(obtenerEspecialista('stock').herramientaDeteccion).toBe(TOOL);
    const r = await correrRondaEspecialista('stock', d, { hoy: HOY });
    expect(r).toMatchObject({ estado: 'resultado', modeloConsultado: true, silenciadas: [] });
    expect(r.ronda?.sobres[0]).toMatchObject({ component: 'Recommendation' });
    expect((await d.especialistas.cargar('demo', 'stock')).recomendaciones).toMatchObject([{ situacion: 'sin_existencia', desenlace: 'pendiente', fecha: HOY }]);
    expect((await d.especialistas.cargar('demo', 'tesoreria')).recomendaciones).toEqual([]);
    expect(d.trace.eventos.some((e) => e.evento === 'propuesta_guardada')).toBe(false);
    await d.cerrar();
  });

  it('una situación descartada hace poco se silencia: sin consulta al modelo', async () => {
    const almacen = new AlmacenEspecialistasMemoria();
    const d1 = await nuevo(new ScriptedProvider(mostrar('sin_existencia')), HOY, almacen);
    await correrRondaEspecialista('stock', d1, { hoy: HOY });
    const persona = d1.orquestador.crearSesion(contextoDe('operador'));
    const id = (await d1.especialistas.cargar('demo', 'stock')).recomendaciones[0]!.id;
    await persona.manejar({ v: '1.1', type: 'ui.action', message_id: 'm_1', intent_id: 'x', action_id: 'descartar', recomendacion_id: id });
    expect((await d1.especialistas.cargar('demo', 'stock')).recomendaciones[0]!.desenlace).toBe('rechazada');
    await d1.cerrar();

    const d2 = await nuevo(new ScriptedProvider([]), '2026-04-01', almacen);
    await d2.especialistas.actualizar('demo', 'stock', (m) => {
      for (const s of ['sin_existencia', 'cobertura_baja']) {
        m.registrar({ id: `rec_${s}`, situacion: s, fecha: '2026-04-01', desenlace: 'pendiente' });
        m.anotarDesenlace(`rec_${s}`, 'rechazada');
      }
    }, '2026-04-01T10:00:00.000Z');
    const r = await correrRondaEspecialista('stock', d2, { hoy: '2026-04-01' });
    expect(r).toMatchObject({ estado: 'silenciadas', modeloConsultado: false });
    expect(r.silenciadas).toEqual(expect.arrayContaining(['sin_existencia', 'cobertura_baja']));
    await d2.cerrar();
  });
});
