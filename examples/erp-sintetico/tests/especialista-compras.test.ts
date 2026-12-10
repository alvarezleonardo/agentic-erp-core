import { AlmacenEspecialistasMemoria } from '@agentic-erp/core';
import { llamada, ScriptedProvider, ultimoResultado, type PasoGuion } from '@agentic-erp/llm';
import { describe, expect, it } from 'vitest';
import { ErpSintetico, HOY, MAX_ID_RECOMENDACION, contextoDe, correrRondaEspecialista, crearDespliegue, generarDatos, obtenerEspecialista, type Despliegue } from '../src/index.js';

type Obj = Record<string, unknown>;
const TOOL = 'sugerir_recomendaciones_compras';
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

const detectar = (datos = generarDatos()) => new ErpSintetico({ datos }).sugerirRecomendacionesCompras().recomendaciones;

describe('tool sugerir_recomendaciones_compras', () => {
  const salida = detectar();
  const de = (s: string) => salida.filter((r) => r.situacion === s);

  it('con la semilla dispara cuatro recomendaciones: una reposición sin existencia, una orden demorada y dos reposiciones con algo de existencia, con origen y fecha en toda la evidencia', () => {
    expect(salida.map((r) => [r.situacion, r.prioridad, r.recomendacion_id.split('_').slice(-2).join('_')])).toEqual([
      ['reposicion_sin_orden', 'alta', 'art_007'],
      ['orden_demorada', 'media', 'oc_0005'],
      ['reposicion_sin_orden', 'media', 'art_004'],
      ['reposicion_sin_orden', 'media', 'art_010'],
    ]);
    for (const r of salida) {
      expect(r.especialista).toBe('compras');
      expect(r.evidencia.length).toBeGreaterThan(0);
      expect(r.evidencia.length).toBeLessThanOrEqual(8);
      expect(r.recomendacion_id.length).toBeLessThanOrEqual(MAX_ID_RECOMENDACION);
      for (const e of r.evidencia) expect(e.fuente.origen && e.fuente.actualizado_en).toBeTruthy();
    }
  });

  it('reposicion_sin_orden prepara la orden al proveedor con la cantidad que sugiere sugerir_compra, sin inventar nada', () => {
    const webcam = de('reposicion_sin_orden').find((r) => r.recomendacion_id.endsWith('art_007'))!;
    expect(webcam.accion).toEqual({ etiqueta: 'Preparar la orden de compra', tool: 'preparar_orden_compra', args: { proveedor_id: 'prv_02', items: [{ articulo_id: 'art_007', cantidad: 12 }] } });
    expect(webcam.evidencia.map((e) => e.valor)).toEqual([
      { tipo: 'cantidad', valor: '0' },
      { tipo: 'cantidad', valor: '6' },
      { tipo: 'cantidad', valor: '12' },
      { tipo: 'moneda', valor: '348.00', moneda: 'USD' },
      { tipo: 'cantidad', valor: '10' },
    ]);
    const sugerida = new ErpSintetico().sugerirCompra(undefined).filas.find((f) => f['articulo_id'] === 'art_004')!['sugerida'];
    const teclado = de('reposicion_sin_orden').find((r) => r.recomendacion_id.endsWith('art_004'))!;
    expect(teclado.accion?.args).toEqual({ proveedor_id: 'prv_02', items: [{ articulo_id: 'art_004', cantidad: sugerida }] });
  });

  it('reposicion_sin_orden no dispara para un artículo que ya tiene una orden pendiente ni si el artículo no está bajo el mínimo', () => {
    const datos = generarDatos();
    datos.ordenes = [...datos.ordenes, { id: 'oc_0006', proveedor_id: 'prv_02', fecha: HOY, estado: 'pendiente', lineas: [{ articulo_id: 'art_004', cantidad: 20, costo_unitario: 4_700 }] }];
    expect(detectar(datos).filter((r) => r.situacion === 'reposicion_sin_orden').map((r) => r.recomendacion_id.slice(-7))).toEqual(['art_007', 'art_010']);
    const lleno = generarDatos();
    lleno.articulos = lleno.articulos.map((a) => ({ ...a, existencia: a.minimo }));
    expect(detectar(lleno).filter((r) => r.situacion === 'reposicion_sin_orden')).toEqual([]);
  });

  it('orden_demorada apunta a la lectura de las órdenes pendientes y no dispara dentro del plazo ni con la orden recibida', () => {
    const r = de('orden_demorada')[0]!;
    expect(r.accion).toEqual({ etiqueta: 'Ver las órdenes pendientes', tool: 'listar_ordenes_compra', args: { estado: 'pendiente' } });
    expect(r.evidencia.map((e) => e.valor)).toEqual([
      { tipo: 'fecha', valor: '2026-03-20' },
      { tipo: 'cantidad', valor: '10' },
      { tipo: 'fecha', valor: '2026-03-30' },
      { tipo: 'cantidad', valor: '1' },
      { tipo: 'moneda', valor: '864.00', moneda: 'USD' },
    ]);
    const enPlazo = generarDatos();
    enPlazo.ordenes = enPlazo.ordenes.map((o) => (o.id === 'oc_0005' ? { ...o, fecha: '2026-03-21' } : o));
    expect(detectar(enPlazo).filter((x) => x.situacion === 'orden_demorada')).toEqual([]);
    const recibida = generarDatos();
    recibida.ordenes = recibida.ordenes.map((o) => (o.id === 'oc_0005' ? { ...o, estado: 'recibida' as const } : o));
    expect(detectar(recibida).filter((x) => x.situacion === 'orden_demorada')).toEqual([]);
  });

  it('ninguna acción es un confirmar_* y el id lleva la fecha de la consulta', () => {
    for (const r of salida) expect(r.accion?.tool.startsWith('confirmar_') ?? false).toBe(false);
    const otro = new ErpSintetico({ reloj: () => new Date('2026-04-02T12:00:00.000Z') }).sugerirRecomendacionesCompras().recomendaciones;
    const hoy = new ErpSintetico({ reloj: () => new Date('2026-03-31T12:00:00.000Z') }).sugerirRecomendacionesCompras().recomendaciones;
    expect(hoy[0]!.recomendacion_id).toContain('20260331');
    expect(otro[0]!.recomendacion_id).toContain('20260402');
  });
});

describe('ronda del especialista de compras', () => {
  it('muestra una recomendación, la anota pendiente en la memoria de este especialista y no en la de otro', async () => {
    const d = await nuevo(new ScriptedProvider(mostrar('reposicion_sin_orden')));
    expect(obtenerEspecialista('compras').herramientaDeteccion).toBe(TOOL);
    const r = await correrRondaEspecialista('compras', d, { hoy: HOY });
    expect(r).toMatchObject({ estado: 'resultado', modeloConsultado: true, silenciadas: [] });
    expect(r.ronda?.sobres[0]).toMatchObject({ component: 'Recommendation' });
    expect((await d.especialistas.cargar('demo', 'compras')).recomendaciones).toMatchObject([{ situacion: 'reposicion_sin_orden', desenlace: 'pendiente', fecha: HOY }]);
    expect((await d.especialistas.cargar('demo', 'tesoreria')).recomendaciones).toEqual([]);
    expect(d.trace.eventos.some((e) => e.evento === 'propuesta_guardada')).toBe(false);
    await d.cerrar();
  });

  it('una situación descartada hace poco se silencia: sin consulta al modelo', async () => {
    const almacen = new AlmacenEspecialistasMemoria();
    const d1 = await nuevo(new ScriptedProvider(mostrar('reposicion_sin_orden')), HOY, almacen);
    await correrRondaEspecialista('compras', d1, { hoy: HOY });
    const persona = d1.orquestador.crearSesion(contextoDe('operador'));
    const id = (await d1.especialistas.cargar('demo', 'compras')).recomendaciones[0]!.id;
    await persona.manejar({ v: '1.1', type: 'ui.action', message_id: 'm_1', intent_id: 'x', action_id: 'descartar', recomendacion_id: id });
    expect((await d1.especialistas.cargar('demo', 'compras')).recomendaciones[0]!.desenlace).toBe('rechazada');
    await d1.cerrar();

    const d2 = await nuevo(new ScriptedProvider([]), '2026-04-01', almacen);
    await d2.especialistas.actualizar('demo', 'compras', (m) => {
      for (const s of ['reposicion_sin_orden', 'orden_demorada']) {
        m.registrar({ id: `rec_${s}`, situacion: s, fecha: '2026-04-01', desenlace: 'pendiente' });
        m.anotarDesenlace(`rec_${s}`, 'rechazada');
      }
    }, '2026-04-01T10:00:00.000Z');
    const r = await correrRondaEspecialista('compras', d2, { hoy: '2026-04-01' });
    expect(r).toMatchObject({ estado: 'silenciadas', modeloConsultado: false });
    expect(r.silenciadas).toEqual(expect.arrayContaining(['reposicion_sin_orden', 'orden_demorada']));
    await d2.cerrar();
  });
});
