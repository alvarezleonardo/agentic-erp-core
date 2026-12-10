import { AlmacenEspecialistasMemoria } from '@agentic-erp/core';
import { llamada, ScriptedProvider, ultimoResultado, type PasoGuion } from '@agentic-erp/llm';
import { describe, expect, it } from 'vitest';
import { ErpSintetico, HOY, contextoDe, correrRondaEspecialista, crearDespliegue, generarDatos, type DatosErp, type Despliegue } from '../src/index.js';

type Obj = Record<string, unknown>;
const TEXTO = { consejo: 'Conviene revisarlo con calma hoy.', motivo: 'Los números del servidor lo justifican.' };

const mostrar = (tool: string, situacion: string): PasoGuion[] => [
  llamada(tool, {}),
  (req) => {
    const l = ultimoResultado(req, tool);
    const r = (l['recomendaciones'] as Obj[]).find((x) => x['situacion'] === situacion)!;
    return llamada('render_ui', { component: 'Recommendation', proposal_id: l['source_id'], data: { recomendacion_id: r['recomendacion_id'], ...TEXTO } });
  },
];

const nuevo = async (llm: ScriptedProvider, dia = HOY, almacen = new AlmacenEspecialistasMemoria()): Promise<Despliegue> =>
  crearDespliegue({ llm, llmRouter: null, erp: { reloj: () => new Date(`${dia}T12:00:00.000Z`) }, almacenEspecialistas: almacen });

/** El mismo ERP con los datos modificados por `cambio`. */
const conDatos = (cambio: (d: DatosErp) => void): ErpSintetico => {
  const datos = generarDatos();
  cambio(datos);
  return new ErpSintetico({ datos });
};

/** Ronda completa, memoria de ese especialista y silencio por descarte reciente. */
/** `otra`: situación que sigue pendiente de recomendar cuando la descartada se silencia (si el área detecta más de una). */
function rondaCompleta(area: 'caja' | 'ventas' | 'gestion', situacion: string, otra?: string): void {
  const tool = `sugerir_recomendaciones_${area}`;
  describe(`ronda del especialista de ${area}`, () => {
    it('muestra una recomendación y la anota pendiente en la memoria de ese especialista, sin texto libre ni importes', async () => {
      const d = await nuevo(new ScriptedProvider(mostrar(tool, situacion)));
      const r = await correrRondaEspecialista(area, d, { hoy: HOY });
      expect(r).toMatchObject({ estado: 'resultado', modeloConsultado: true, silenciadas: [] });
      expect(r.ronda?.sobres[0]).toMatchObject({ component: 'Recommendation' });
      const m = await d.especialistas.cargar('demo', area);
      expect(m.recomendaciones).toMatchObject([{ situacion, desenlace: 'pendiente', fecha: HOY }]);
      const guardado = JSON.stringify(m.exportar(HOY));
      expect(guardado).not.toContain(TEXTO.consejo);
      expect(guardado).not.toMatch(/\d+\.\d{2}/);
      expect((await d.especialistas.cargar('demo', 'tesoreria')).recomendaciones).toEqual([]);
      await d.cerrar();
    });

    it('una situación descartada hace poco se silencia: la ronda no consulta al modelo', async () => {
      const almacen = new AlmacenEspecialistasMemoria();
      const d1 = await nuevo(new ScriptedProvider(mostrar(tool, situacion)), HOY, almacen);
      await correrRondaEspecialista(area, d1, { hoy: HOY });
      const persona = d1.orquestador.crearSesion(contextoDe('operador'));
      const id = (await d1.especialistas.cargar('demo', area)).recomendaciones[0]!.id;
      await persona.manejar({ v: '1.1', type: 'ui.action', message_id: 'm_1', intent_id: 'x', action_id: 'descartar', recomendacion_id: id });
      expect((await d1.especialistas.cargar('demo', area)).recomendaciones[0]!.desenlace).toBe('rechazada');
      await d1.cerrar();

      const llm = new ScriptedProvider(otra ? mostrar(tool, otra) : []);
      const d2 = await nuevo(llm, '2026-04-02', almacen);
      const r = await correrRondaEspecialista(area, d2, { hoy: '2026-04-02' });
      expect(r.silenciadas).toEqual([situacion]);
      if (otra) {
        expect(r).toMatchObject({ estado: 'resultado', modeloConsultado: true });
        expect((await d2.especialistas.cargar('demo', area)).recomendaciones.filter((x) => x.desenlace === 'pendiente').map((x) => x.situacion)).toEqual([otra]);
      } else {
        expect(r.modeloConsultado).toBe(false);
        expect(llm.llamadas).toHaveLength(0);
      }
      await d2.cerrar();
    });
  });
}

/** Reemplaza lo vendido en `fecha` por una fracción de lo vendido el mismo día de la semana anterior. */
const ventasDelDia = (d: DatosErp, fecha: string, copiaDe: string, factor: number): void => {
  d.ventas = [...d.ventas.filter((v) => v.fecha !== fecha), ...d.ventas.filter((v) => v.fecha === copiaDe).map((v) => ({ ...v, fecha, ingresos: Math.round(v.ingresos * factor), costo: Math.round(v.costo * factor) }))];
};

describe('tool sugerir_recomendaciones_ventas', () => {
  const salida = new ErpSintetico().sugerirRecomendacionesVentas();

  it('con la semilla dispara caida_de_ventas (alta) con lo vendido, la mediana del servidor y la fecha, y destino en resumen_ventas de ese día', () => {
    expect(salida.recomendaciones).toHaveLength(1);
    const r = salida.recomendaciones[0]!;
    expect(r).toMatchObject({ especialista: 'ventas', prioridad: 'alta', situacion: 'caida_de_ventas' });
    expect(r.evidencia.map((e) => e.valor)).toEqual([
      { tipo: 'moneda', valor: '552.00', moneda: 'USD' },
      { tipo: 'moneda', valor: '2213.50', moneda: 'USD' },
      { tipo: 'fecha', valor: '2026-03-24' },
    ]);
    for (const e of r.evidencia) expect(e.fuente.origen && e.fuente.actualizado_en).toBeTruthy();
    expect(r.accion).toEqual({ etiqueta: 'Ver el detalle de lo vendido ese día', tool: 'resumen_ventas', args: { desde: '2026-03-24', hasta: '2026-03-24', agrupar_por: 'articulo' } });
    expect(r.recomendacion_id).toContain('caida_de_ventas_20260324');
  });

  it('usa la detección de anomalías de ventas: la caída coincide con la anomalía que ya existe', () => {
    const caidas = new ErpSintetico().detectarAnomalias('2026-03-18', HOY).anomalias.filter((a) => a.id.startsWith('anom_ventas_') && a.titulo === 'Caída de ventas');
    expect(caidas.map((a) => a.fecha)).toEqual(['2026-03-24']);
  });

  it('no dispara cuando las ventas del día son normales', () => {
    const e = conDatos((d) => ventasDelDia(d, '2026-03-24', '2026-03-17', 1));
    expect(e.sugerirRecomendacionesVentas().recomendaciones).toEqual([]);
  });

  it('prioridad media si cayó entre el 40 % y el 60 % de lo esperado, alta por debajo del 40 %', () => {
    const e = conDatos((d) => ventasDelDia(d, '2026-03-24', '2026-03-17', 0.5));
    expect(e.sugerirRecomendacionesVentas().recomendaciones.map((r) => r.prioridad)).toEqual(['media']);
  });

  it('no recomienda una caída fuera de la ventana reciente', () => {
    const e = conDatos((d) => {
      ventasDelDia(d, '2026-03-24', '2026-03-17', 1);
      ventasDelDia(d, '2026-03-11', '2026-03-04', 0.1);
    });
    expect(e.detectarAnomalias('2026-01-01', HOY).anomalias.some((a) => a.id === 'anom_ventas_2026-03-11')).toBe(true);
    expect(e.sugerirRecomendacionesVentas().recomendaciones).toEqual([]);
  });

  it('con muchas caídas emite solo las tres más graves y los ids no pasan de 64 caracteres', () => {
    const e = conDatos((d) => {
      for (const [f, c] of [['2026-03-18', '2026-03-11'], ['2026-03-19', '2026-03-12'], ['2026-03-20', '2026-03-13'], ['2026-03-21', '2026-03-14']] as const) ventasDelDia(d, f, c, 0.1);
    });
    const rs = e.sugerirRecomendacionesVentas().recomendaciones;
    expect(rs.length).toBe(3);
    for (const r of rs) expect(r.recomendacion_id.length).toBeLessThanOrEqual(64);
  });

  it('ventas no tiene escritura: el destino es una lectura de un agente', async () => {
    const { REGISTRO_AGENTES } = await import('../src/index.js');
    const tools = new Set(REGISTRO_AGENTES.todos().flatMap((a) => a.tools));
    for (const r of salida.recomendaciones) {
      expect(r.accion && tools.has(r.accion.tool)).toBe(true);
      expect(r.accion?.tool.startsWith('confirmar_') || r.accion?.tool.startsWith('preparar_')).toBe(false);
    }
  });
});

rondaCompleta('ventas', 'caida_de_ventas');
