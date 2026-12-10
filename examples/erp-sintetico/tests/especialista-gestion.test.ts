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

describe('tool sugerir_recomendaciones_gestion', () => {
  const salida = new ErpSintetico().sugerirRecomendacionesGestion();

  it('con la semilla devuelve las tres alertas más importantes, con el área de origen en el título y la situación derivada del tipo de alerta', () => {
    expect(salida.recomendaciones.map((r) => r.situacion)).toEqual(['arqueo_con_diferencia', 'caida_de_ventas', 'deposito_con_diferencia']);
    expect(salida.recomendaciones.map((r) => r.titulo.split(':')[0])).toEqual(['Caja', 'Ventas', 'Tesorería y bancos']);
    for (const r of salida.recomendaciones) expect(r).toMatchObject({ especialista: 'gestion', prioridad: 'alta' });
  });

  it('la evidencia sale de los valores de la alerta, con origen y fecha, y se corresponde con la del área de origen', () => {
    const [caja, ventas, deposito] = salida.recomendaciones;
    expect(caja!.evidencia.map((e) => e.valor)).toEqual(new ErpSintetico().sugerirRecomendacionesCaja().recomendaciones[0]!.evidencia.filter((e) => e.valor.tipo !== 'moneda' || e.etiqueta !== 'Faltante').map((e) => e.valor));
    expect(ventas!.evidencia.map((e) => e.valor)).toEqual(new ErpSintetico().sugerirRecomendacionesVentas().recomendaciones[0]!.evidencia.map((e) => e.valor));
    expect(deposito!.evidencia.map((e) => e.valor)).toEqual([
      { tipo: 'moneda', valor: '470.24', moneda: 'USD' },
      { tipo: 'moneda', valor: '350.24', moneda: 'USD' },
      { tipo: 'fecha', valor: '2026-03-12' },
    ]);
    for (const r of salida.recomendaciones) {
      expect(r.evidencia.length).toBeLessThanOrEqual(8);
      for (const e of r.evidencia) expect(e.fuente.origen && e.fuente.actualizado_en).toBeTruthy();
    }
  });

  it('el destino es la primera acción de lectura de la alerta; nunca un preparar_* ni un confirmar_*', () => {
    expect(salida.recomendaciones.map((r) => r.accion?.tool)).toEqual(['estado_caja', 'resumen_ventas', 'conciliar_depositos']);
    expect(salida.recomendaciones[0]!.accion?.args).toEqual({ fecha: '2026-03-28' });
  });

  it('sin las anomalías de caja y de ventas, entran las que siguen; una alerta que solo trae un preparar_* se recomienda sin acción', () => {
    const e = conDatos((d) => {
      d.movimientos.push({ id: 'mov_ajuste', fecha: '2026-03-28', tipo: 'egreso', concepto: 'Gasto no registrado', importe: 18_450 });
      d.ventas = [...d.ventas.filter((v) => v.fecha !== '2026-03-24'), ...d.ventas.filter((v) => v.fecha === '2026-03-17').map((v) => ({ ...v, fecha: '2026-03-24' }))];
    });
    const rs = e.sugerirRecomendacionesGestion().recomendaciones;
    expect(rs.map((r) => r.situacion)).toEqual(['deposito_con_diferencia', 'facturas_vencidas', 'vencimiento_proximo']);
    expect(rs[2]!.accion).toBeUndefined();
    for (const r of rs) expect(r.accion?.tool.startsWith('preparar_') ?? false).toBe(false);
  });

  it('los ids no pasan de 64 caracteres, incluso con alertas de referencia larga, y son distintos', () => {
    const e = new ErpSintetico();
    for (const r of e.sugerirRecomendacionesGestion().recomendaciones) expect(r.recomendacion_id.length).toBeLessThanOrEqual(64);
    expect(new Set(salida.recomendaciones.map((r) => r.recomendacion_id)).size).toBe(3);
  });

  it('no duplica reglas: cada recomendación corresponde a una alerta de alertas_del_dia', () => {
    const alertas = new ErpSintetico().alertasDelDia();
    const primeras = alertas.filas.slice(0, 3).map((f) => String(f['alerta_id']));
    expect([...primeras].sort()).toEqual(['alerta_deposito_mov_0213', 'anom_caja_2026-03-28', 'anom_ventas_2026-03-24']);
  });
});

rondaCompleta('gestion', 'caida_de_ventas', 'arqueo_con_diferencia');
