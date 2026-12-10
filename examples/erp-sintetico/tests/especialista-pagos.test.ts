import { AlmacenEspecialistasMemoria } from '@agentic-erp/core';
import { llamada, ScriptedProvider, ultimoResultado, type PasoGuion } from '@agentic-erp/llm';
import { describe, expect, it } from 'vitest';
import { ErpSintetico, HOY, MAX_ID_RECOMENDACION, correrRondaEspecialista, crearDespliegue, generarDatos, obtenerEspecialista, type Despliegue } from '../src/index.js';

type Obj = Record<string, unknown>;
const TOOL = 'sugerir_recomendaciones_pagos';
const TEXTO = { consejo: 'Conviene revisar la cuenta del proveedor antes de pagar.', motivo: 'El servidor marcó la situación con su evidencia.' };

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
const recomendaciones = (datos = generarDatos()) => new ErpSintetico({ datos, reloj: () => new Date(`${HOY}T12:00:00.000Z`) }).sugerirRecomendacionesPagos().recomendaciones;

describe('tool sugerir_recomendaciones_pagos', () => {
  const recs = recomendaciones();
  const por = (s: string) => recs.filter((r) => r.situacion === s);

  it('con la semilla dispara una factura duplicada y tres vencidas, todas de prioridad alta y ordenadas por id, con evidencia que trae origen y fecha', () => {
    expect(recs.map((r) => r.recomendacion_id.replace(/^rec_\d{8}_/, ''))).toEqual(['factura_duplicada_fpr_0015', 'pago_vencido_fpr_0002', 'pago_vencido_fpr_0007', 'pago_vencido_fpr_0011']);
    for (const r of recs) {
      expect(r.especialista).toBe('pagos');
      expect(r.prioridad).toBe('alta');
      expect(r.evidencia.length).toBeGreaterThan(0);
      for (const e of r.evidencia) expect(e.fuente.origen && e.fuente.actualizado_en).toBeTruthy();
    }
  });

  it('factura_duplicada: la copia más nueva, con el importe que se pagaría de más, y destino en el estado de cuenta del proveedor', () => {
    const r = por('factura_duplicada')[0];
    expect(r?.evidencia.map((e) => e.valor)).toEqual([
      { tipo: 'moneda', valor: '2150.00', moneda: 'USD' },
      { tipo: 'cantidad', valor: '2' },
      { tipo: 'moneda', valor: '2150.00', moneda: 'USD' },
      { tipo: 'fecha', valor: '2026-03-02' },
      { tipo: 'fecha', valor: '2026-03-29' },
    ]);
    expect(r?.accion).toEqual({ etiqueta: 'Ver el estado de cuenta del proveedor', tool: 'estado_cuenta_proveedor', args: { proveedor_id: 'prv_02' } });
  });

  it('pago_vencido: saldo, vencimiento y días que calcula el servidor; el destino es una lectura porque pagar pide el medio de pago', () => {
    const r = por('pago_vencido').find((x) => x.recomendacion_id.endsWith('fpr_0002'));
    expect(r?.evidencia.map((e) => e.valor)).toEqual([{ tipo: 'moneda', valor: '965.00', moneda: 'USD' }, { tipo: 'fecha', valor: '2026-03-22' }, { tipo: 'cantidad', valor: '9' }]);
    expect(r?.accion).toEqual({ etiqueta: 'Ver las facturas vencidas del proveedor', tool: 'listar_cuentas_a_pagar', args: { proveedor_id: 'prv_01', solo_vencidas: true } });
  });

  it('una posible duplicada no se propone para pagar: la vencida fpr_0005 no aparece, y ningún destino prepara ni confirma', () => {
    expect(recs.some((r) => r.situacion === 'pago_vencido' && r.recomendacion_id.endsWith('fpr_0005'))).toBe(false);
    for (const r of recs) {
      expect(r.accion?.tool.startsWith('preparar_') || r.accion?.tool.startsWith('confirmar_')).toBe(false);
      expect(r.recomendacion_id.length).toBeLessThanOrEqual(MAX_ID_RECOMENDACION);
    }
  });

  it('pago_vencido emite como mucho tres: de las cuatro vencidas sin duplicar, queda afuera la que venció después', () => {
    expect(por('pago_vencido')).toHaveLength(3);
    expect(por('pago_vencido').some((r) => r.recomendacion_id.endsWith('fpr_0014'))).toBe(false);
  });

  it('factura_duplicada no dispara si ya no hay dos facturas iguales; la que quedó vencida pasa a pago_vencido', () => {
    const datos = generarDatos();
    datos.facturasProveedor = datos.facturasProveedor.filter((f) => !['fpr_0015', 'fpr_0007', 'fpr_0011'].includes(f.id)); // sin las otras vencidas, fpr_0005 entra en el tope
    const s = recomendaciones(datos).map((r) => r.recomendacion_id.replace(/^rec_\d{8}_/, ''));
    expect(s).not.toContain('factura_duplicada_fpr_0015');
    expect(s).toContain('pago_vencido_fpr_0005');
  });

  it('pago_vencido no dispara si lo vencido está pagado (queda la duplicada, que no se propone para pagar)', () => {
    const datos = generarDatos();
    datos.facturasProveedor = datos.facturasProveedor.map((f) => (f.vencimiento < HOY && f.id !== 'fpr_0005' ? { ...f, pagado: f.importe } : f));
    expect(recomendaciones(datos).map((r) => r.situacion)).toEqual(['factura_duplicada']);
  });

  it('el id lleva la fecha de la consulta: otro día, otros ids', () => {
    const otro = new ErpSintetico({ reloj: () => new Date('2026-04-02T12:00:00.000Z') }).sugerirRecomendacionesPagos();
    expect(recs[0]!.recomendacion_id).toContain('20260331');
    expect(otro.recomendaciones[0]!.recomendacion_id).toContain('20260402');
  });
});

describe('ronda del especialista de pagos', () => {
  it('está en el catálogo con su usuario', () => {
    expect(obtenerEspecialista('pagos')).toMatchObject({ titulo: 'Pagos', herramientaDeteccion: TOOL, usuario: 'especialista_pagos' });
  });

  it('muestra una recomendación y la anota pendiente en la memoria de pagos, no en la de otro especialista', async () => {
    const d = await nuevo(new ScriptedProvider(mostrar('factura_duplicada')));
    const r = await correrRondaEspecialista('pagos', d, { hoy: HOY });
    expect(r).toMatchObject({ estado: 'resultado', modeloConsultado: true, silenciadas: [] });
    expect(r.situaciones).toEqual(['factura_duplicada', 'pago_vencido']);
    expect(r.ronda?.sobres[0]).toMatchObject({ component: 'Recommendation' });
    expect((await d.especialistas.cargar('demo', 'pagos')).recomendaciones).toMatchObject([{ situacion: 'factura_duplicada', tool: 'estado_cuenta_proveedor', desenlace: 'pendiente', fecha: HOY }]);
    expect((await d.especialistas.cargar('demo', 'tesoreria')).recomendaciones).toEqual([]);
    expect(d.trace.eventos.some((e) => e.evento === 'propuesta_guardada')).toBe(false);
    await d.cerrar();
  });

  it('una situación descartada hace poco se silencia y la ronda recomienda solo la otra', async () => {
    const d = await nuevo(new ScriptedProvider(mostrar('pago_vencido')));
    await d.especialistas.actualizar('demo', 'pagos', (m) => {
      m.registrar({ id: 'rec_previa', situacion: 'factura_duplicada', fecha: HOY, desenlace: 'pendiente' });
      m.anotarDesenlace('rec_previa', 'rechazada');
    }, `${HOY}T10:00:00.000Z`);
    const r = await correrRondaEspecialista('pagos', d, { hoy: HOY });
    expect(r.silenciadas).toEqual(['factura_duplicada']);
    expect(r.estado).toBe('resultado');
    expect((await d.especialistas.cargar('demo', 'pagos')).recomendaciones.filter((x) => x.desenlace === 'pendiente').map((x) => x.situacion)).toEqual(['pago_vencido']);
    await d.cerrar();
  });

  it('con las dos situaciones silenciadas no hay llamada al modelo', async () => {
    const d = await nuevo(new ScriptedProvider([]));
    await d.especialistas.actualizar('demo', 'pagos', (m) => {
      for (const s of ['factura_duplicada', 'pago_vencido']) {
        m.registrar({ id: `rec_${s}`, situacion: s, fecha: HOY, desenlace: 'pendiente' });
        m.anotarDesenlace(`rec_${s}`, 'rechazada');
      }
    }, `${HOY}T10:00:00.000Z`);
    expect(await correrRondaEspecialista('pagos', d, { hoy: HOY })).toMatchObject({ estado: 'silenciadas', modeloConsultado: false });
    await d.cerrar();
  });
});
