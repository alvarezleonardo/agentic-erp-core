import { ScriptedProvider, llamada } from '@agentic-erp/llm';
import type { ContextoSesion, Obj, ResultadoTool, ToolMcp } from '@agentic-erp/mcp-contract';
import { describe, expect, it } from 'vitest';
import { AgentRunner, Herramientas, Orquestador, RegistroAgentes, Router, contieneDigito } from '../src/index.js';
import { AHORA, CTX, ClienteFalso, TOOLS_FALSAS, agenteDePrueba, bancoDeCompositor, nuevaIntencion, nuevoTrace } from './fakes.js';

const evidencia = (extra: Obj = {}): Obj => ({
  etiqueta: 'Saldo disponible',
  valor: { tipo: 'moneda', valor: '1200.00', moneda: 'USD' },
  fuente: { origen: 'caja', actualizado_en: '2026-03-31T09:00:00.000Z' },
  ...extra,
});

const rec = (id: string, extra: Obj = {}): Obj => ({
  recomendacion_id: id,
  especialista: 'tesoreria',
  prioridad: 'alta',
  situacion: 'saldo_bajo',
  titulo: `Titulo ${id}`,
  evidencia: [evidencia()],
  accion: { etiqueta: 'Preparar una transferencia interna', tool: 'preparar_transferencia_interna', args: { monto: '1.00' } },
  ...extra,
});

const FUENTE = { recomendaciones: [rec('rec_1'), rec('rec_2', { prioridad: 'baja', accion: undefined })] };
const TEXTO = { consejo: 'Conviene reforzar la caja antes del vencimiento.', motivo: 'El saldo no cubre los pagos previstos.' };

function banco(componentes: string[] = ['Recommendation']) {
  const b = bancoDeCompositor();
  const fuente = b.store.guardarLectura('leer_recomendaciones', {}, JSON.parse(JSON.stringify(FUENTE)) as Obj, 'int_a', 'cosas');
  return { ...b, fuente, ctx: { ...b.ctxComp, componentesPermitidos: componentes } };
}

describe('contieneDigito', () => {
  it('rechaza cualquier dígito, también los que contieneMonto deja pasar', () => {
    for (const t of ['subió 5%', 'son 3 cuentas', 'en 2026', 'tres días y 12 horas', '٣ cuentas', '５']) expect(contieneDigito(t), t).toBe(true);
    for (const t of ['Conviene esperar al vencimiento.', 'Nada que ver con cifras, ñandú.']) expect(contieneDigito(t), t).toBe(false);
  });
});

describe('Compositor: Recommendation', () => {
  it('hidrata desde la lectura, valida contra el schema y deja la evidencia con origen y fecha', () => {
    const { compositor, ctx, fuente, validador } = banco();
    const r = compositor.componer({ tipo: 'render_ui', component: 'Recommendation', proposal_id: fuente.id, data: { recomendacion_id: 'rec_2', ...TEXTO } }, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const data = r.sobre['data'] as Obj;
    expect(data['recomendacion_id']).toBe('rec_2');
    expect(data['titulo']).toBe('Titulo rec_2');
    expect(data['consejo']).toBe(TEXTO.consejo);
    expect(data['motivo']).toBe(TEXTO.motivo);
    expect((data['evidencia'] as Obj[])[0]).toMatchObject({ valor: { tipo: 'moneda', valor: '1200.00', moneda: 'USD' }, fuente: { origen: 'caja', actualizado_en: '2026-03-31T09:00:00.000Z' } });
    expect(validador.validarSobre(r.sobre).ok).toBe(true);
    // El modelo eligió rec_2 con un id real: no se anota como descarte.
    expect(r.descartes).toEqual([]);
  });

  it('la pantalla no recibe tool ni args de la acción: solo la etiqueta', () => {
    const { compositor, ctx, fuente } = banco();
    const r = compositor.componer({ tipo: 'render_ui', component: 'Recommendation', proposal_id: fuente.id, data: { recomendacion_id: 'rec_1', ...TEXTO } }, ctx);
    expect(r.ok && (r.sobre['data'] as Obj)['accion']).toEqual({ etiqueta: 'Preparar una transferencia interna' });
    expect(JSON.stringify(r.ok && r.sobre)).not.toContain('preparar_transferencia_interna');
  });

  it('lo que el modelo mande en campos del servidor se descarta y no pisa nada', () => {
    const { compositor, ctx, fuente } = banco();
    const r = compositor.componer(
      {
        tipo: 'render_ui',
        component: 'Recommendation',
        proposal_id: fuente.id,
        data: { ...TEXTO, recomendacion_id: 'rec_1', prioridad: 'baja', titulo: 'Inventado', especialista: 'otro', situacion: 'inventada', evidencia: [evidencia({ etiqueta: 'Falsa' })], accion: { etiqueta: 'Borrar todo', tool: 'x' } },
      },
      ctx,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const data = r.sobre['data'] as Obj;
    expect(data).toMatchObject({ recomendacion_id: 'rec_1', prioridad: 'alta', titulo: 'Titulo rec_1', especialista: 'tesoreria', situacion: 'saldo_bajo', accion: { etiqueta: 'Preparar una transferencia interna' } });
    expect((data['evidencia'] as Obj[])[0]?.['etiqueta']).toBe('Saldo disponible');
    expect(r.descartes.filter((d) => d.motivo === 'x-source').map((d) => d.campo).sort()).toEqual(['accion', 'especialista', 'evidencia', 'prioridad', 'situacion', 'titulo']);
  });

  it('un recomendacion_id inexistente o ausente muestra la primera y el id inventado queda como descarte', () => {
    const { compositor, ctx, fuente } = banco();
    const inexistente = compositor.componer({ tipo: 'render_ui', component: 'Recommendation', proposal_id: fuente.id, data: { recomendacion_id: 'rec_inventada', ...TEXTO } }, ctx);
    expect(inexistente.ok && (inexistente.sobre['data'] as Obj)['recomendacion_id']).toBe('rec_1');
    expect(inexistente.ok && inexistente.descartes).toContainEqual({ campo: 'recomendacion_id', motivo: 'x-source' });
    const ausente = compositor.componer({ tipo: 'render_ui', component: 'Recommendation', proposal_id: fuente.id, data: TEXTO }, ctx);
    expect(ausente.ok && (ausente.sobre['data'] as Obj)['recomendacion_id']).toBe('rec_1');
  });

  it('sin proposal_id usa la última lectura de recomendaciones de la intención', () => {
    const { compositor, ctx, fuente } = banco();
    const r = compositor.componer({ tipo: 'render_ui', component: 'Recommendation', data: TEXTO }, ctx);
    expect(r.ok && r.fuenteId).toBe(fuente.id);
  });

  it('rechaza una fuente que no tiene forma de recomendaciones', () => {
    const { store, compositor, ctx } = banco();
    const tabla = store.guardarLectura('leer_tabla', {}, { columnas: [{ id: 'a', etiqueta: 'A' }], filas: [] }, 'int_b', 'cosas');
    const r = compositor.componer({ tipo: 'render_ui', component: 'Recommendation', proposal_id: tabla.id, data: TEXTO }, { ...ctx, intentId: 'int_b' });
    expect(r.ok).toBe(false);
  });

  it('descarta un consejo o un motivo con CUALQUIER dígito y lo deja registrado', () => {
    for (const texto of ['Esperá 3 días.', 'Subió 5%.', 'En 2026 conviene esperar.', 'Hay ٣ cuentas.']) {
      const { compositor, ctx, fuente } = banco();
      const motivo = compositor.componer({ tipo: 'render_ui', component: 'Recommendation', proposal_id: fuente.id, data: { consejo: TEXTO.consejo, motivo: texto } }, ctx);
      expect(motivo.ok, texto).toBe(true);
      if (!motivo.ok) continue;
      expect((motivo.sobre['data'] as Obj)['motivo']).toBeUndefined();
      expect((motivo.sobre['data'] as Obj)['consejo']).toBe(TEXTO.consejo);
      expect(motivo.descartes).toContainEqual({ campo: 'motivo', motivo: 'texto_con_digitos' });
    }
  });

  it('sin consejo utilizable no muestra la recomendación a medias: error para que el modelo reintente, con el descarte registrado', () => {
    const { compositor, ctx, fuente } = banco();
    const conDigito = compositor.componer({ tipo: 'render_ui', component: 'Recommendation', proposal_id: fuente.id, data: { consejo: 'Esperá 3 días.', motivo: TEXTO.motivo } }, ctx);
    expect(conDigito.ok).toBe(false);
    if (conDigito.ok) return;
    expect(conDigito.errores[0]).toContain('consejo');
    expect(conDigito.descartes).toContainEqual({ campo: 'consejo', motivo: 'texto_con_digitos' });
    for (const data of [{}, { consejo: '   ' }, { consejo: 7 }]) {
      expect(compositor.componer({ tipo: 'render_ui', component: 'Recommendation', proposal_id: fuente.id, data }, ctx).ok).toBe(false);
    }
  });

  it('el schema también rechaza dígitos y topes de largo, aunque algo se saltara al Compositor', () => {
    const { compositor, ctx, fuente, validador } = banco();
    const r = compositor.componer({ tipo: 'render_ui', component: 'Recommendation', proposal_id: fuente.id, data: TEXTO }, ctx);
    if (!r.ok) throw new Error('debía componer');
    const con = (cambios: Obj): boolean => validador.validarSobre({ ...r.sobre, data: { ...(r.sobre['data'] as Obj), ...cambios } }).ok;
    expect(con({})).toBe(true);
    expect(con({ consejo: 'Esperá 3 días' })).toBe(false);
    expect(con({ motivo: 'Subió 5%' })).toBe(false);
    expect(con({ consejo: 'a'.repeat(281) })).toBe(false);
    expect(con({ motivo: 'a'.repeat(401) })).toBe(false);
    expect(con({ evidencia: [] })).toBe(false);
    expect(con({ evidencia: Array.from({ length: 9 }, () => evidencia()) })).toBe(false);
    expect(con({ evidencia: [{ etiqueta: 'x', valor: { tipo: 'cantidad', valor: '1' } }] })).toBe(false); // sin fuente
    expect(con({ inventado: true })).toBe(false);
  });

  it('lifecycle propio: queda hasta que la persona actúa, sin timeout ni cierre por nueva frase', () => {
    const { compositor, ctx, fuente } = banco();
    const r = compositor.componer({ tipo: 'render_ui', component: 'Recommendation', proposal_id: fuente.id, data: TEXTO }, ctx);
    expect(r.ok && r.sobre['lifecycle']).toEqual({ dismiss_on: ['action_done'] });
  });

  it('las acciones son de catálogo cerrado y ninguna confirma: aceptar existe solo si hay acción, descartar siempre', () => {
    const { compositor, ctx, fuente } = banco();
    const con = compositor.componer({ tipo: 'render_ui', component: 'Recommendation', proposal_id: fuente.id, data: { recomendacion_id: 'rec_1', ...TEXTO } }, ctx);
    expect(con.ok && con.acciones.map((a) => a.id)).toEqual(['aceptar', 'descartar']);
    expect(con.ok && con.acciones.some((a) => a.confirms || a.step_up)).toBe(false);
    expect(con.ok && (con.sobre['actions'] as Obj[]).some((a) => 'confirms' in a || 'step_up' in a)).toBe(false);
    const sin = compositor.componer({ tipo: 'render_ui', component: 'Recommendation', proposal_id: fuente.id, data: { recomendacion_id: 'rec_2', ...TEXTO } }, ctx);
    expect(sin.ok && sin.acciones.map((a) => a.id)).toEqual(['descartar']);
    expect(sin.ok && (sin.sobre['data'] as Obj)['accion']).toBeUndefined();
    // El modelo no puede sumar acciones fuera del catálogo ni confirmar.
    const intento = compositor.componer({ tipo: 'render_ui', component: 'Recommendation', proposal_id: fuente.id, data: { recomendacion_id: 'rec_2', ...TEXTO }, actions: [{ id: 'aceptar' }, { id: 'confirmar' }] }, ctx);
    expect(intento.ok && intento.acciones.map((a) => a.id)).toEqual(['descartar']);
    expect(intento.ok && intento.descartes.filter((d) => d.motivo === 'accion_fuera_de_catalogo').map((d) => d.campo)).toEqual(['actions.aceptar', 'actions.confirmar']);
  });

  it('una superficie que no declara el componente no lo recibe, y un agente sin permiso tampoco', () => {
    const { compositor, ctx, fuente } = banco();
    compositor.soportados = { ConfirmationCard: [1], DataTable: [1] };
    const r = compositor.componer({ tipo: 'render_ui', component: 'Recommendation', proposal_id: fuente.id, data: TEXTO }, ctx);
    expect(r).toMatchObject({ ok: false });
    expect(!r.ok && r.errores[0]).toContain('no soporta Recommendation');
    compositor.soportados = undefined;
    const sinPermiso = compositor.componer({ tipo: 'render_ui', component: 'Recommendation', proposal_id: fuente.id, data: TEXTO }, { ...ctx, componentesPermitidos: ['DataTable'] });
    expect(!sinPermiso.ok && sinPermiso.errores[0]).toContain('no está permitido');
  });
});

class ClienteConRecomendaciones extends ClienteFalso {
  override async listarTools(): Promise<ToolMcp[]> {
    return [...TOOLS_FALSAS, { nombre: 'leer_recomendaciones', descripcion: 'Recomendaciones.', esquema: { type: 'object', properties: { contexto: { type: 'object' } }, required: ['contexto'] } }];
  }

  override async llamar(nombre: string, args: Obj, contexto: ContextoSesion | undefined): Promise<ResultadoTool> {
    if (nombre === 'leer_recomendaciones') {
      this.llamadas.push({ nombre, args: structuredClone(args), contexto: structuredClone(contexto) });
      return { ok: true, datos: JSON.parse(JSON.stringify(FUENTE)) as Obj };
    }
    return super.llamar(nombre, args, contexto);
  }
}

const AGENTE = agenteDePrueba({ tools: ['leer_recomendaciones'], componentes: ['Recommendation', 'ErrorNotice'] });
const render = (data: Obj) => (req: Parameters<Parameters<ScriptedProvider['agregar']>[0] extends infer F ? (F extends Function ? F : never) : never>[0]) => {
  const ultimo = [...req.messages].reverse().find((m) => m.role === 'tool');
  const r = ultimo?.role === 'tool' ? (ultimo.results[0]?.result as Obj) : {};
  return llamada('render_ui', { component: 'Recommendation', proposal_id: r['source_id'], data });
};

describe('AgentRunner con Recommendation', () => {
  async function correr(llm: ScriptedProvider) {
    const cliente = new ClienteConRecomendaciones();
    const herramientas = await Herramientas.desde(cliente, { capacidades: [] });
    const trace = nuevoTrace();
    const b = bancoDeCompositor();
    const runner = new AgentRunner({ llm, herramientas, trace });
    const salida = await runner.ejecutar(AGENTE, nuevaIntencion(), CTX, b.store, b.compositor, 'qué conviene hacer');
    return { salida, trace, llm };
  }

  it('un consejo con dígitos hace reintentar una vez; el descarte queda en la traza y la segunda vez sale limpio', async () => {
    const llm = new ScriptedProvider([llamada('leer_recomendaciones', {}), render({ consejo: 'Esperá 3 días.', motivo: TEXTO.motivo }), render(TEXTO)]);
    const { salida, trace } = await correr(llm);
    expect(salida).toMatchObject({ esError: false, componente: 'Recommendation' });
    expect(trace.eventos.filter((e) => e.evento === 'validacion_fallida')).toHaveLength(1);
    expect(trace.eventos.some((e) => e.evento === 'campo_descartado' && e['campo'] === 'consejo' && e['motivo'] === 'texto_con_digitos')).toBe(true);
  });

  it('si el segundo intento también trae dígitos, termina en un error y no en una recomendación a medias', async () => {
    const llm = new ScriptedProvider([llamada('leer_recomendaciones', {}), render({ consejo: 'Esperá 3 días.' }), render({ consejo: 'Esperá 4 días.' })]);
    const { salida } = await correr(llm);
    expect(salida).toMatchObject({ esError: true, codigoError: 'UI_INVALIDA', componente: 'ErrorNotice' });
  });
});

describe('Sesion: acciones de una Recommendation', () => {
  async function sesionConLectura() {
    const cliente = new ClienteConRecomendaciones();
    const herramientas = await Herramientas.desde(cliente, { capacidades: [] });
    const trace = nuevoTrace();
    const orq = new Orquestador({ router: new Router({ dominios: [{ nombre: 'cosas', descripcion: 'Cosas' }], reglas: [] }), agentes: new RegistroAgentes([AGENTE]), llm: new ScriptedProvider([]), herramientas, trace, reloj: () => AHORA });
    const sesion = orq.crearSesion(CTX);
    sesion.store.guardarLectura('leer_recomendaciones', {}, JSON.parse(JSON.stringify(FUENTE)) as Obj, 'int_x', 'cosas');
    const accion = (action_id: string, extra: Obj = {}): Obj => ({ v: '1.1', type: 'ui.action', message_id: 'm_acc_1', intent_id: 'int_x', action_id, ...extra });
    return { sesion, trace, accion, cliente };
  }

  it('descartar retira la tarjeta, queda en la traza y no toca al servidor', async () => {
    const { sesion, trace, accion, cliente } = await sesionConLectura();
    const sobres = await sesion.manejar(accion('descartar', { recomendacion_id: 'rec_1' }));
    expect(sobres).toHaveLength(1);
    expect(sobres[0]).toMatchObject({ type: 'ui.dismiss', component: 'Recommendation', intent_id: 'int_x' });
    expect(trace.eventos.some((e) => e.evento === 'recomendacion_descartada' && e['recomendacion_id'] === 'rec_1')).toBe(true);
    expect(cliente.llamadas).toHaveLength(0);
  });

  it('aceptar no confirma ni ejecuta nada: deja el evento en la traza y avisa que todavía no se puede', async () => {
    const { sesion, trace, accion, cliente } = await sesionConLectura();
    const sobres = await sesion.manejar(accion('aceptar', { recomendacion_id: 'rec_1' }));
    expect(sobres).toHaveLength(1);
    expect(sobres[0]).toMatchObject({ type: 'ui.toast', component: 'StatusToast', data: { nivel: 'aviso' } });
    expect(String((sobres[0]!['data'] as Obj)['mensaje'])).toContain('No se hizo ningún cambio');
    expect(trace.eventos.some((e) => e.evento === 'recomendacion_aceptada_sin_resolver' && e['recomendacion_id'] === 'rec_1')).toBe(true);
    expect(trace.eventos.some((e) => e.evento === 'propuesta_confirmada' || e.evento === 'tool_llamada')).toBe(false);
    expect(cliente.llamadas).toHaveLength(0);
  });

  it('un recomendacion_id que esta sesión no emitió (o ausente) no se reconoce: aviso y evento, sin efectos', async () => {
    const { sesion, trace, accion, cliente } = await sesionConLectura();
    for (const extra of [{ recomendacion_id: 'rec_ajena' }, {}]) {
      const sobres = await sesion.manejar(accion('aceptar', extra));
      expect(sobres[0]).toMatchObject({ type: 'ui.toast', data: { nivel: 'aviso' } });
    }
    expect(trace.eventos.filter((e) => e.evento === 'recomendacion_desconocida')).toHaveLength(2);
    expect(trace.eventos.some((e) => e.evento === 'recomendacion_aceptada_sin_resolver')).toBe(false);
    expect(cliente.llamadas).toHaveLength(0);
  });

  it('la pantalla no puede mandar tool ni args en la acción: el mensaje se rechaza', async () => {
    const { sesion, accion } = await sesionConLectura();
    const sobres = await sesion.manejar(accion('aceptar', { recomendacion_id: 'rec_1', tool: 'preparar_transferencia_interna', args: {} }));
    expect(sobres[0]).toMatchObject({ component: 'ErrorNotice', data: { codigo: 'MENSAJE_INVALIDO' } });
  });
});
