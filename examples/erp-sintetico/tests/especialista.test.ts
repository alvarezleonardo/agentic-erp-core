import { AlmacenEspecialistasMemoria } from '@agentic-erp/core';
import { llamada, ScriptedProvider, ultimoResultado, type PasoGuion } from '@agentic-erp/llm';
import { describe, expect, it } from 'vitest';
import { ejemplo } from '../src/especialista-tesoreria.js';
import { ejemplo as ejemploPlantilla } from '../src/plantilla-ronda.js';
import { ErpSintetico, ESPECIALISTA_TESORERIA, FOCO_POR_DEFECTO_TESORERIA, HOY, PLANTILLA_RONDA_TESORERIA, TOOL_RECOMENDACIONES_TESORERIA, contextoDe, correrRondaTesoreria, crearDespliegue, generarDatos, type Despliegue } from '../src/index.js';

type Obj = Record<string, unknown>;
const TEXTO = { consejo: 'Conviene revisarlo con calma hoy.', motivo: 'Los números del servidor lo justifican.' };

const mostrar = (situacion: string): PasoGuion[] => [
  llamada(TOOL_RECOMENDACIONES_TESORERIA, {}),
  (req) => {
    const l = ultimoResultado(req, TOOL_RECOMENDACIONES_TESORERIA);
    const r = (l['recomendaciones'] as Obj[]).find((x) => x['situacion'] === situacion)!;
    return llamada('render_ui', { component: 'Recommendation', proposal_id: l['source_id'], data: { recomendacion_id: r['recomendacion_id'], ...TEXTO } });
  },
];

const nuevo = async (llm: ScriptedProvider, dia = HOY, almacen = new AlmacenEspecialistasMemoria()): Promise<Despliegue> =>
  crearDespliegue({ llm, llmRouter: null, erp: { reloj: () => new Date(`${dia}T12:00:00.000Z`) }, almacenEspecialistas: almacen });

describe('tool sugerir_recomendaciones_tesoreria', () => {
  const salida = new ErpSintetico().sugerirRecomendacionesTesoreria();
  const porSituacion = (s: string) => salida.recomendaciones.find((r) => r.situacion === s);

  it('con la semilla dispara cuatro situaciones, ordenadas por prioridad (a igual prioridad, primero los pagos de la semana), con evidencia que trae origen y fecha', () => {
    expect(salida.recomendaciones.map((r) => r.situacion)).toEqual(['pagos_sin_cobertura', 'deposito_con_diferencia', 'deposito_sin_acreditar', 'pesos_sin_uso']);
    expect(salida.recomendaciones.map((r) => r.prioridad)).toEqual(['alta', 'alta', 'media', 'media']);
    for (const r of salida.recomendaciones) {
      expect(r.evidencia.length).toBeGreaterThan(0);
      for (const e of r.evidencia) expect(e.fuente.origen && e.fuente.actualizado_en).toBeTruthy();
    }
  });

  it('las acciones apuntan a una lectura real del área y ninguna a un confirmar_*', () => {
    expect(porSituacion('deposito_con_diferencia')?.accion?.tool).toBe('conciliar_depositos');
    expect(porSituacion('pesos_sin_uso')?.accion).toBeUndefined();
    for (const r of salida.recomendaciones) expect(r.accion?.tool.startsWith('confirmar_') ?? false).toBe(false);
  });

  it('el id lleva la fecha de la consulta: otro día, otros ids', () => {
    const dia = (f: string) => new ErpSintetico({ reloj: () => new Date(`${f}T12:00:00.000Z`) }).sugerirRecomendacionesTesoreria();
    const otro = dia('2026-04-02');
    expect(dia('2026-03-31').recomendaciones[0]!.recomendacion_id).toContain('20260331');
    expect(otro.recomendaciones[0]!.recomendacion_id).toContain('20260402');
  });

  it('pagos_sin_cobertura dispara con la semilla: prepara una transferencia del Galicia al Nación con el faltante que calcula el servidor, por debajo del umbral de supervisor', () => {
    const r = porSituacion('pagos_sin_cobertura');
    expect(r?.prioridad).toBe('alta');
    expect(r?.evidencia.map((e) => e.valor)).toEqual([
      { tipo: 'moneda', valor: '7456.31', moneda: 'USD' },
      { tipo: 'moneda', valor: '8770.50', moneda: 'USD' },
      { tipo: 'moneda', valor: '1314.19', moneda: 'USD' },
    ]);
    expect(r?.accion).toEqual({ etiqueta: 'Preparar la transferencia entre mis cuentas', tool: 'preparar_transferencia_interna', args: { cuenta_origen_id: 'cta_02', cuenta_destino_id: 'cta_01', importe: '1314.19' } });
  });

  it('pagos_sin_cobertura no dispara si la cuenta de pagos tiene saldo: sin el traspaso del Nación al Galicia, la situación desaparece', () => {
    const datos = generarDatos();
    datos.movimientosBancarios = datos.movimientosBancarios.filter((m) => m.concepto.startsWith('Traspaso de excedente') === false);
    const s = new ErpSintetico({ datos }).sugerirRecomendacionesTesoreria().recomendaciones.map((x) => x.situacion);
    expect(s).toEqual(['deposito_con_diferencia', 'deposito_sin_acreditar', 'pesos_sin_uso']);
  });

  it('pagos_sin_cobertura también dispara con una cuenta de pagos sin saldo y prepara una transferencia con importe del servidor', () => {
    const datos = generarDatos();
    datos.cuentasBancarias = datos.cuentasBancarias.map((c) => (c.id === 'cta_01' ? { ...c, saldo_inicial: c.saldo_inicial - 6_000_000 } : c));
    const r = new ErpSintetico({ datos }).sugerirRecomendacionesTesoreria().recomendaciones.find((x) => x.situacion === 'pagos_sin_cobertura');
    expect(r?.accion).toMatchObject({ tool: 'preparar_transferencia_interna', args: { cuenta_destino_id: 'cta_01' } });
    expect(r?.accion?.args['importe']).toMatch(/^\d+\.\d{2}$/);
  });
});

describe('correrRondaTesoreria', () => {
  it('muestra una recomendación, la anota pendiente en la memoria y la memoria no guarda texto libre ni importes', async () => {
    const d = await nuevo(new ScriptedProvider(mostrar('deposito_con_diferencia')));
    const r = await correrRondaTesoreria(d, { hoy: HOY });
    expect(r).toMatchObject({ estado: 'resultado', modeloConsultado: true, silenciadas: [] });
    expect(r.ronda?.sobres[0]).toMatchObject({ component: 'Recommendation' });
    const m = await d.especialistas.cargar('demo');
    expect(m.recomendaciones).toMatchObject([{ situacion: 'deposito_con_diferencia', desenlace: 'pendiente', fecha: HOY }]);
    const guardado = JSON.stringify(m.exportar(HOY));
    expect(guardado).not.toContain(TEXTO.consejo);
    expect(guardado).not.toMatch(/\d+\.\d{2}/);
    await d.cerrar();
  });

  it('el modelo no puede recomendar una situación que el servidor no detectó ni una silenciada', async () => {
    const almacen = new AlmacenEspecialistasMemoria();
    const d1 = await nuevo(new ScriptedProvider(mostrar('deposito_con_diferencia')), HOY, almacen);
    await correrRondaTesoreria(d1, { hoy: HOY });
    const persona = d1.orquestador.crearSesion(contextoDe('operador'));
    const id = (await d1.especialistas.cargar('demo')).recomendaciones[0]!.id;
    await persona.manejar({ v: '1.1', type: 'ui.action', message_id: 'm_1', intent_id: 'x', action_id: 'descartar', recomendacion_id: id });
    expect((await d1.especialistas.cargar('demo')).recomendaciones[0]!.desenlace).toBe('rechazada');
    await d1.cerrar();

    // Dos días después el modelo insiste con la silenciada: la ronda la rechaza y termina en error, sin anotar nada nuevo.
    const d2 = await nuevo(new ScriptedProvider([...mostrar('deposito_con_diferencia'), ...mostrar('deposito_con_diferencia')]), '2026-04-02', almacen);
    const r = await correrRondaTesoreria(d2, { hoy: '2026-04-02' });
    expect(r.silenciadas).toEqual(['deposito_con_diferencia']);
    expect(r.estado).not.toBe('resultado');
    expect((await d2.especialistas.cargar('demo')).recomendaciones.filter((x) => x.desenlace === 'pendiente')).toEqual([]);
    await d2.cerrar();
  });

  it('con todas las situaciones silenciadas no hay llamada al modelo', async () => {
    const llm = new ScriptedProvider([]);
    const almacen = new AlmacenEspecialistasMemoria();
    const d = await nuevo(llm, HOY, almacen);
    await d.especialistas.actualizar('demo', ESPECIALISTA_TESORERIA, (m) => {
      for (const s of ['pagos_sin_cobertura', 'deposito_con_diferencia', 'deposito_sin_acreditar', 'pesos_sin_uso']) {
        m.registrar({ id: `rec_${s}`, situacion: s, fecha: HOY, desenlace: 'pendiente' });
        m.anotarDesenlace(`rec_${s}`, 'rechazada');
      }
    }, `${HOY}T10:00:00.000Z`);
    const r = await correrRondaTesoreria(d, { hoy: HOY });
    expect(r).toMatchObject({ estado: 'silenciadas', modeloConsultado: false });
    await d.cerrar();
  });

  it('pasado el plazo de silencio configurado la situación vuelve a poder recomendarse', async () => {
    const almacen = new AlmacenEspecialistasMemoria();
    const d = await nuevo(new ScriptedProvider([]), '2026-04-10', almacen);
    await d.especialistas.actualizar('demo', ESPECIALISTA_TESORERIA, (m) => {
      m.registrar({ id: 'rec_vieja', situacion: 'deposito_con_diferencia', fecha: '2026-04-01', desenlace: 'pendiente' });
      m.anotarDesenlace('rec_vieja', 'rechazada');
      m.fijarPreferencia('silencio_tras_rechazo_dias', '7');
    }, '2026-04-01T10:00:00.000Z');
    const r = await correrRondaTesoreria(d, { hoy: '2026-04-10' });
    expect(r.silencioDias).toBe(7);
    expect(r.silenciadas).not.toContain('deposito_con_diferencia');
    await d.cerrar();
  });

  it('la ronda corre con rol de solo lectura: no hay propuestas ni escrituras, y el rol sin permisos de escritura no puede cambiarse por el modelo', async () => {
    const d = await nuevo(new ScriptedProvider(mostrar('pesos_sin_uso')));
    const r = await correrRondaTesoreria(d, { hoy: HOY });
    expect(r.estado).toBe('resultado');
    const eventos = d.trace.eventos;
    expect(eventos.some((e) => e.evento === 'propuesta_guardada')).toBe(false);
    expect(JSON.stringify(eventos)).not.toContain('confirmar_');
    await d.cerrar();
  });
});

describe('ejemplo ejecutable', () => {
  it('muestra dos rondas en días distintos con un rechazo en el medio y una tercera sin modelo', async () => {
    const salida = (await ejemplo()).join('\n');
    expect(salida).toContain('Día 1 (2026-03-31): estado=resultado');
    expect(salida).toContain('la persona descarta la recomendación; memoria: Recomendaciones previas: pagos_sin_cobertura preparar_transferencia_interna 2026-03-31 rechazada.');
    expect(salida).toContain('silenciadas=[pagos_sin_cobertura]');
    expect(salida).toContain('Inflación mensual');
    expect(salida).toContain('estado=silenciadas');
    expect(salida).toContain('modelo consultado=false');
  });

  it('es determinista', async () => {
    expect(await ejemplo()).toEqual(await ejemplo());
  });
});

describe('plantilla de la ronda de tesorería', () => {
  it('sin foco, el modelo ve la memoria y las situaciones permitidas como antes, más el foco por defecto; con foco, ve el foco', async () => {
    const llm = new ScriptedProvider([...mostrar('pagos_sin_cobertura'), ...mostrar('pagos_sin_cobertura')]);
    const d = await nuevo(llm);
    try {
      await correrRondaTesoreria(d, { hoy: HOY });
      expect(llm.entradasSerializadas()).toContain('Sin recomendaciones previas.');
      expect(llm.entradasSerializadas()).toContain('Situaciones que se pueden recomendar hoy: «pagos_sin_cobertura, deposito_con_diferencia, deposito_sin_acreditar, pesos_sin_uso»');
      expect(llm.entradasSerializadas()).toContain(`Foco de la ronda: «${FOCO_POR_DEFECTO_TESORERIA}»`);
      const antes = llm.llamadas.length;
      await correrRondaTesoreria(d, { hoy: HOY, foco: 'los depósitos del cierre' });
      expect(JSON.stringify(llm.llamadas.slice(antes))).toContain('Foco de la ronda: «los depósitos del cierre»');
    } finally {
      await d.cerrar();
    }
  });

  it('la plantilla declara id, versión y sus tres variables', () => {
    expect(PLANTILLA_RONDA_TESORERIA.id).toBe('ronda_tesoreria');
    expect(PLANTILLA_RONDA_TESORERIA.version).toBe(1);
    expect(PLANTILLA_RONDA_TESORERIA.variables.map((v) => [v.nombre, v.obligatoria])).toEqual([['memoria', true], ['situaciones_permitidas', true], ['foco', false]]);
  });

  it('el ejemplo ejecutable muestra el texto con y sin foco y el error de la variable faltante', () => {
    const salida = ejemploPlantilla().join('\n');
    expect(salida).toContain('Plantilla ronda_tesoreria versión 1');
    expect(salida).toContain('Foco de la ronda: «sin foco particular»');
    expect(salida).toContain('Foco de la ronda: «mirá primero los depósitos del cierre de mes»');
    expect(salida).toContain('VARIABLE_FALTANTE');
    expect(salida).not.toContain('{{memoria}}»'); // el valor hostil no se re-expandió
  });
});
