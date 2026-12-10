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

describe('tool sugerir_recomendaciones_caja', () => {
  const salida = new ErpSintetico().sugerirRecomendacionesCaja();

  it('con la semilla dispara arqueo_con_diferencia (alta) con la evidencia del servidor, su origen y su fecha, y destino en la lectura de ese día', () => {
    expect(salida.recomendaciones).toHaveLength(1);
    const r = salida.recomendaciones[0]!;
    expect(r).toMatchObject({ especialista: 'caja', prioridad: 'alta', situacion: 'arqueo_con_diferencia' });
    expect(r.evidencia.map((e) => e.valor)).toEqual([
      { tipo: 'moneda', valor: '500.00', moneda: 'USD' },
      { tipo: 'moneda', valor: '315.50', moneda: 'USD' },
      { tipo: 'moneda', valor: '184.50', moneda: 'USD' },
      { tipo: 'fecha', valor: '2026-03-28' },
    ]);
    for (const e of r.evidencia) expect(e.fuente.origen && e.fuente.actualizado_en).toBeTruthy();
    expect(r.accion).toEqual({ etiqueta: 'Ver los movimientos de caja de ese día', tool: 'listar_movimientos_caja', args: { fecha: '2026-03-28' } });
    expect(r.recomendacion_id).toContain('arqueo_con_diferencia_20260328');
  });

  it('usa la detección de anomalías de caja: coincide con la anomalía que ya existe', () => {
    const anomalia = new ErpSintetico().detectarAnomalias('2026-03-18', HOY).anomalias.filter((a) => a.id.startsWith('anom_caja_'));
    expect(anomalia.map((a) => a.fecha)).toEqual(['2026-03-28']);
  });

  it('no dispara cuando el arqueo cierra sin diferencia', () => {
    const e = conDatos((d) => void d.movimientos.push({ id: 'mov_ajuste', fecha: '2026-03-28', tipo: 'egreso', concepto: 'Gasto no registrado', importe: 18_450 }));
    expect(e.sugerirRecomendacionesCaja().recomendaciones).toEqual([]);
  });

  it('no recomienda un arqueo con diferencia fuera de la ventana reciente', () => {
    const e = conDatos((d) => {
      d.movimientos.push({ id: 'mov_ajuste', fecha: '2026-03-28', tipo: 'egreso', concepto: 'Gasto no registrado', importe: 18_450 });
      d.movimientos.push({ id: 'mov_viejo', fecha: '2026-02-10', tipo: 'ingreso', concepto: 'Cobro no registrado', importe: 20_000 });
    });
    expect(e.detectarAnomalias('2026-01-01', HOY).anomalias.some((a) => a.id === 'anom_caja_2026-02-10')).toBe(true);
    expect(e.sugerirRecomendacionesCaja().recomendaciones).toEqual([]);
  });

  it('con muchos arqueos con diferencia emite solo los tres más graves, ordenados, y los ids no pasan de 64 caracteres', () => {
    const e = conDatos((d) => {
      for (const f of ['2026-03-19', '2026-03-21', '2026-03-23', '2026-03-25', '2026-03-27']) d.movimientos.push({ id: `mov_${f}`, fecha: f, tipo: 'ingreso', concepto: 'Cobro no registrado', importe: 3_000 });
    });
    const rs = e.sugerirRecomendacionesCaja().recomendaciones;
    expect(rs).toHaveLength(3);
    expect(rs[0]!.prioridad).toBe('alta');
    for (const r of rs) expect(r.recomendacion_id.length).toBeLessThanOrEqual(64);
    expect(rs.map((r) => r.prioridad)).toEqual([...rs.map((r) => r.prioridad)].sort((a, b) => 'alta media baja'.indexOf(a) - 'alta media baja'.indexOf(b)));
  });

  it('el destino es una lectura del agente de caja y nunca un confirmar_*', async () => {
    const { REGISTRO_AGENTES } = await import('../src/index.js');
    const tools = new Set(REGISTRO_AGENTES.todos().flatMap((a) => a.tools));
    for (const r of salida.recomendaciones) {
      expect(r.accion && tools.has(r.accion.tool)).toBe(true);
      expect(r.accion?.tool.startsWith('confirmar_') || r.accion?.tool.startsWith('preparar_')).toBe(false);
    }
  });
});

rondaCompleta('caja', 'arqueo_con_diferencia');
