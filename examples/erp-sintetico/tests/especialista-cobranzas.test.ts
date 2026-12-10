import { AlmacenEspecialistasMemoria } from '@agentic-erp/core';
import { llamada, ScriptedProvider, ultimoResultado, type PasoGuion } from '@agentic-erp/llm';
import { describe, expect, it } from 'vitest';
import { ErpSintetico, HOY, MAX_ID_RECOMENDACION, correrRondaEspecialista, crearDespliegue, generarDatos, obtenerEspecialista, type Despliegue } from '../src/index.js';

type Obj = Record<string, unknown>;
const TOOL = 'sugerir_recomendaciones_cobranzas';
const TEXTO = { consejo: 'Conviene mirar el estado de cuenta del cliente hoy.', motivo: 'El servidor marcó la situación con su evidencia.' };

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
const situaciones = (datos = generarDatos()) => new ErpSintetico({ datos, reloj: () => new Date(`${HOY}T12:00:00.000Z`) }).sugerirRecomendacionesCobranzas().recomendaciones;

describe('tool sugerir_recomendaciones_cobranzas', () => {
  const recs = situaciones();
  const por = (s: string, cli: string) => recs.find((r) => r.situacion === s && r.recomendacion_id.endsWith(cli));

  it('con la semilla dispara tres recomendaciones, ordenadas por prioridad y después por id, con evidencia que trae origen y fecha', () => {
    expect(recs.map((r) => [r.situacion, r.recomendacion_id.slice(-6), r.prioridad])).toEqual([
      ['cliente_excedido', 'cli_07', 'alta'],
      ['deuda_muy_vencida', 'cli_05', 'alta'],
      ['deuda_muy_vencida', 'cli_07', 'media'],
    ]);
    for (const r of recs) {
      expect(r.especialista).toBe('cobranzas');
      expect(r.evidencia.length).toBeGreaterThan(0);
      for (const e of r.evidencia) expect(e.fuente.origen && e.fuente.actualizado_en).toBeTruthy();
    }
  });

  it('cliente_excedido: evidencia con saldo, límite y exceso que calcula el servidor, y destino en el estado de cuenta del cliente', () => {
    const r = por('cliente_excedido', 'cli_07');
    expect(r?.evidencia.map((e) => e.valor)).toEqual([
      { tipo: 'moneda', valor: '25602.60', moneda: 'USD' },
      { tipo: 'moneda', valor: '15000.00', moneda: 'USD' },
      { tipo: 'moneda', valor: '10602.60', moneda: 'USD' },
      { tipo: 'cantidad', valor: '8' },
    ]);
    expect(r?.accion).toEqual({ etiqueta: 'Ver el estado de cuenta del cliente', tool: 'estado_cuenta_cliente', args: { cliente_id: 'cli_07' } });
  });

  it('deuda_muy_vencida: alta si lo muy vencido es la mitad o más del saldo, media si no; destino en el estado de cuenta', () => {
    expect(por('deuda_muy_vencida', 'cli_05')?.evidencia.map((e) => e.valor)).toEqual([
      { tipo: 'moneda', valor: '21954.05', moneda: 'USD' },
      { tipo: 'moneda', valor: '38147.05', moneda: 'USD' },
      { tipo: 'cantidad', valor: '6' },
      { tipo: 'cantidad', valor: '87' },
      { tipo: 'fecha', valor: '2026-01-03' },
    ]);
    expect(por('deuda_muy_vencida', 'cli_05')?.accion).toMatchObject({ tool: 'estado_cuenta_cliente', args: { cliente_id: 'cli_05' } });
    expect(por('deuda_muy_vencida', 'cli_07')?.prioridad).toBe('media');
  });

  it('ninguna acción es un confirmar_* ni un preparar_*, y el id no supera el máximo', () => {
    for (const r of recs) {
      expect(r.accion?.tool.startsWith('confirmar_') || r.accion?.tool.startsWith('preparar_')).toBe(false);
      expect(r.recomendacion_id.length).toBeLessThanOrEqual(MAX_ID_RECOMENDACION);
    }
  });

  it('cliente_excedido no dispara si el límite alcanza', () => {
    const datos = generarDatos();
    datos.clientes = datos.clientes.map((c) => (c.id === 'cli_07' ? { ...c, limite_credito: 50_000_000 } : c));
    expect(situaciones(datos).map((r) => r.situacion)).toEqual(['deuda_muy_vencida', 'deuda_muy_vencida']);
  });

  it('deuda_muy_vencida no dispara si se cobró lo emitido hace más de sesenta días', () => {
    const datos = generarDatos();
    datos.facturas = datos.facturas.map((f) => (f.fecha < '2026-01-30' ? { ...f, cobrado: f.importe - f.acreditado, estado: 'cobrada' as const } : f));
    expect(situaciones(datos).map((r) => r.situacion)).toEqual(['cliente_excedido']);
  });

  it('con sesenta días justos desde la emisión todavía no es muy vencida', () => {
    const datos = generarDatos();
    // Las dos facturas de cli_07 de más de sesenta días pasan a emitirse el 2026-01-30, sesenta días antes de HOY.
    datos.facturas = datos.facturas.map((f) => (f.cliente_id === 'cli_07' && f.fecha < '2026-01-30' ? { ...f, fecha: '2026-01-30' } : f));
    expect(situaciones(datos).some((r) => r.situacion === 'deuda_muy_vencida' && r.recomendacion_id.endsWith('cli_07'))).toBe(false);
  });

  it('el id lleva la fecha de la consulta: otro día, otros ids', () => {
    const otro = new ErpSintetico({ reloj: () => new Date('2026-04-02T12:00:00.000Z') }).sugerirRecomendacionesCobranzas();
    expect(recs[0]!.recomendacion_id).toContain('20260331');
    expect(otro.recomendaciones[0]!.recomendacion_id).toContain('20260402');
  });
});

describe('ronda del especialista de cobranzas', () => {
  it('está en el catálogo con su consigna y su usuario', () => {
    expect(obtenerEspecialista('cobranzas')).toMatchObject({ titulo: 'Cobranzas', herramientaDeteccion: TOOL, usuario: 'especialista_cobranzas' });
  });

  it('muestra una recomendación y la anota pendiente en la memoria de cobranzas, no en la de otro especialista', async () => {
    const d = await nuevo(new ScriptedProvider(mostrar('cliente_excedido')));
    const r = await correrRondaEspecialista('cobranzas', d, { hoy: HOY });
    expect(r).toMatchObject({ estado: 'resultado', modeloConsultado: true, silenciadas: [] });
    expect(r.situaciones).toEqual(['cliente_excedido', 'deuda_muy_vencida']);
    expect(r.ronda?.sobres[0]).toMatchObject({ component: 'Recommendation' });
    expect((await d.especialistas.cargar('demo', 'cobranzas')).recomendaciones).toMatchObject([{ situacion: 'cliente_excedido', tool: 'estado_cuenta_cliente', desenlace: 'pendiente', fecha: HOY }]);
    expect((await d.especialistas.cargar('demo', 'tesoreria')).recomendaciones).toEqual([]);
    expect(d.trace.eventos.some((e) => e.evento === 'propuesta_guardada')).toBe(false);
    await d.cerrar();
  });

  it('una situación descartada hace poco se silencia y la ronda recomienda solo la otra', async () => {
    const d = await nuevo(new ScriptedProvider(mostrar('deuda_muy_vencida')));
    await d.especialistas.actualizar('demo', 'cobranzas', (m) => {
      m.registrar({ id: 'rec_previa', situacion: 'cliente_excedido', fecha: HOY, desenlace: 'pendiente' });
      m.anotarDesenlace('rec_previa', 'rechazada');
    }, `${HOY}T10:00:00.000Z`);
    const r = await correrRondaEspecialista('cobranzas', d, { hoy: HOY });
    expect(r.silenciadas).toEqual(['cliente_excedido']);
    expect(r.estado).toBe('resultado');
    expect((await d.especialistas.cargar('demo', 'cobranzas')).recomendaciones.filter((x) => x.desenlace === 'pendiente').map((x) => x.situacion)).toEqual(['deuda_muy_vencida']);
    await d.cerrar();
  });

  it('con las dos situaciones silenciadas no hay llamada al modelo', async () => {
    const d = await nuevo(new ScriptedProvider([]));
    await d.especialistas.actualizar('demo', 'cobranzas', (m) => {
      for (const s of ['cliente_excedido', 'deuda_muy_vencida']) {
        m.registrar({ id: `rec_${s}`, situacion: s, fecha: HOY, desenlace: 'pendiente' });
        m.anotarDesenlace(`rec_${s}`, 'rechazada');
      }
    }, `${HOY}T10:00:00.000Z`);
    expect(await correrRondaEspecialista('cobranzas', d, { hoy: HOY })).toMatchObject({ estado: 'silenciadas', modeloConsultado: false });
    await d.cerrar();
  });
});
