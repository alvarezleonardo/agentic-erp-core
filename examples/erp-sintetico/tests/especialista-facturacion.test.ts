import { AlmacenEspecialistasMemoria } from '@agentic-erp/core';
import { llamada, ScriptedProvider, ultimoResultado, type PasoGuion } from '@agentic-erp/llm';
import { describe, expect, it } from 'vitest';
import { ErpSintetico, HOY, MAX_ID_RECOMENDACION, correrRondaEspecialista, crearDespliegue, generarDatos, obtenerEspecialista, type Despliegue } from '../src/index.js';

type Obj = Record<string, unknown>;
const TOOL = 'sugerir_recomendaciones_facturacion';
const TEXTO = { consejo: 'Conviene mirar la factura y ver con quién gestionar el cobro.', motivo: 'El servidor marcó la situación con su evidencia.' };

const mostrar = (situacion: string): PasoGuion[] => [
  llamada(TOOL, {}),
  (req) => {
    const l = ultimoResultado(req, TOOL);
    const r = (l['recomendaciones'] as Obj[]).find((x) => x['situacion'] === situacion)!;
    return llamada('render_ui', { component: 'Recommendation', proposal_id: l['source_id'], data: { recomendacion_id: r['recomendacion_id'], ...TEXTO } });
  },
];
const nuevo = async (llm: ScriptedProvider, almacen = new AlmacenEspecialistasMemoria()): Promise<Despliegue> =>
  crearDespliegue({ llm, llmRouter: null, erp: { reloj: () => new Date(`${HOY}T12:00:00.000Z`) }, almacenEspecialistas: almacen });
const recomendaciones = (datos = generarDatos()) => new ErpSintetico({ datos, reloj: () => new Date(`${HOY}T12:00:00.000Z`) }).sugerirRecomendacionesFacturacion().recomendaciones;

describe('tool sugerir_recomendaciones_facturacion', () => {
  const recs = recomendaciones();

  it('con la semilla dispara tres facturas sin cobro, las más atrasadas, de prioridad alta, con evidencia que trae origen y fecha', () => {
    expect(recs.map((r) => [r.recomendacion_id.replace(/^rec_\d{8}_/, ''), r.prioridad])).toEqual([
      ['factura_sin_cobro_fac_0003', 'alta'],
      ['factura_sin_cobro_fac_0004', 'alta'],
      ['factura_sin_cobro_fac_0006', 'alta'],
    ]);
    for (const r of recs) {
      expect(r.especialista).toBe('facturacion');
      expect(r.situacion).toBe('factura_sin_cobro');
      expect(r.recomendacion_id.length).toBeLessThanOrEqual(MAX_ID_RECOMENDACION);
      for (const e of r.evidencia) expect(e.fuente.origen && e.fuente.actualizado_en).toBeTruthy();
    }
  });

  it('evidencia con saldo, fechas y días que calcula el servidor, y destino en el detalle de la factura', () => {
    expect(recs[0]?.evidencia.map((e) => e.valor)).toEqual([
      { tipo: 'moneda', valor: '1166.70', moneda: 'USD' },
      { tipo: 'fecha', valor: '2026-01-03' },
      { tipo: 'fecha', valor: '2026-02-02' },
      { tipo: 'cantidad', valor: '57' },
    ]);
    expect(recs[0]?.accion).toEqual({ etiqueta: 'Ver la factura', tool: 'obtener_factura', args: { factura_id: 'fac_0003' } });
    for (const r of recs) expect(r.accion?.tool.startsWith('preparar_') || r.accion?.tool.startsWith('confirmar_')).toBe(false);
  });

  it('no dispara si las facturas vencidas ya tienen algún cobro', () => {
    const datos = generarDatos();
    datos.facturas = datos.facturas.map((f) => (f.cobrado === 0 ? { ...f, cobrado: 100 } : f));
    expect(recomendaciones(datos)).toEqual([]);
  });

  it('una factura con cobro parcial no cuenta, y una nota de crédito no es un cobro', () => {
    const datos = generarDatos();
    datos.facturas = datos.facturas.map((f) => (f.id === 'fac_0003' ? { ...f, cobrado: 100, estado: 'parcialmente_cobrada' as const } : f));
    expect(recomendaciones(datos).map((r) => r.recomendacion_id.slice(-8))).toEqual(['fac_0004', 'fac_0006', 'fac_0010']);
    // fac_0054 es emitida, vencida y tiene una nota de crédito pero ningún cobro: es candidata.
    const f54 = generarDatos().facturas.find((f) => f.id === 'fac_0054')!;
    expect([f54.cobrado, f54.acreditado > 0, f54.estado]).toEqual([0, true, 'emitida']);
  });

  it('con vencimiento reciente la prioridad baja a media', () => {
    const datos = generarDatos();
    datos.facturas = datos.facturas.map((f) => (f.cobrado === 0 && f.vencimiento < '2026-03-01' ? { ...f, cobrado: 100 } : f));
    const rs = recomendaciones(datos);
    expect(rs.length).toBeGreaterThan(0);
    expect(rs.every((r) => r.prioridad === 'media')).toBe(true);
  });

  it('el id lleva la fecha de la consulta: otro día, otros ids', () => {
    const otro = new ErpSintetico({ reloj: () => new Date('2026-04-02T12:00:00.000Z') }).sugerirRecomendacionesFacturacion();
    expect(recs[0]!.recomendacion_id).toContain('20260331');
    expect(otro.recomendaciones[0]!.recomendacion_id).toContain('20260402');
  });
});

describe('ronda del especialista de facturación', () => {
  it('está en el catálogo con su usuario', () => {
    expect(obtenerEspecialista('facturacion')).toMatchObject({ titulo: 'Facturación', herramientaDeteccion: TOOL, usuario: 'especialista_facturacion' });
  });

  it('muestra una recomendación y la anota pendiente en la memoria de facturación, no en la de otro especialista', async () => {
    const d = await nuevo(new ScriptedProvider(mostrar('factura_sin_cobro')));
    const r = await correrRondaEspecialista('facturacion', d, { hoy: HOY });
    expect(r).toMatchObject({ estado: 'resultado', modeloConsultado: true, silenciadas: [], situaciones: ['factura_sin_cobro'] });
    expect(r.ronda?.sobres[0]).toMatchObject({ component: 'Recommendation' });
    expect((await d.especialistas.cargar('demo', 'facturacion')).recomendaciones).toMatchObject([{ situacion: 'factura_sin_cobro', tool: 'obtener_factura', desenlace: 'pendiente', fecha: HOY }]);
    expect((await d.especialistas.cargar('demo', 'tesoreria')).recomendaciones).toEqual([]);
    expect(d.trace.eventos.some((e) => e.evento === 'propuesta_guardada')).toBe(false);
    await d.cerrar();
  });

  it('una situación descartada hace poco se silencia y no hay llamada al modelo', async () => {
    const d = await nuevo(new ScriptedProvider([]));
    await d.especialistas.actualizar('demo', 'facturacion', (m) => {
      m.registrar({ id: 'rec_previa', situacion: 'factura_sin_cobro', fecha: HOY, desenlace: 'pendiente' });
      m.anotarDesenlace('rec_previa', 'rechazada');
    }, `${HOY}T10:00:00.000Z`);
    expect(await correrRondaEspecialista('facturacion', d, { hoy: HOY })).toMatchObject({ estado: 'silenciadas', silenciadas: ['factura_sin_cobro'], modeloConsultado: false });
    await d.cerrar();
  });
});
