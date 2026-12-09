import { ScriptedProvider, llamada, ultimoResultado, type LlmRequest, type PasoGuion } from '@agentic-erp/llm';
import type { ContextoSesion, Obj, ResultadoTool, ToolMcp } from '@agentic-erp/mcp-contract';
import { describe, expect, it } from 'vitest';
import { Herramientas, Orquestador, Permisos, ProposalStore, RegistroAgentes, RegistroRecomendacionesMemoria, Router, definirAgente, type EventoRecomendacion, type Sesion } from '../src/index.js';
import { AHORA, CTX, ClienteFalso, TOOLS_FALSAS, bancoDeCompositor } from './fakes.js';

const evidencia = (extra: Obj = {}): Obj => ({ etiqueta: 'Saldo', valor: { tipo: 'moneda', valor: '1200.00', moneda: 'USD' }, fuente: { origen: 'caja', actualizado_en: '2026-03-31T09:00:00.000Z' }, ...extra });
const rec = (id: string, situacion: string, accion?: Obj): Obj => ({ recomendacion_id: id, especialista: 'cosas', prioridad: 'alta', situacion, titulo: `Titulo ${id}`, evidencia: [evidencia()], ...(accion ? { accion } : {}) });
const ACCION_PREPARAR = { etiqueta: 'Preparar la cosa', tool: 'preparar_cosa', args: { cantidad: 424242 } };

/** Cuatro recomendaciones: con destino preparar_*, sin acción, con un confirmar_* sembrado a mano y con una lectura de destino. */
const LECTURA = {
  recomendaciones: [
    rec('rec_prep', 'situacion_a', ACCION_PREPARAR),
    rec('rec_sola', 'situacion_b'),
    rec('rec_conf', 'situacion_c', { etiqueta: 'Confirmar sola', tool: 'confirmar_cosa', args: { proposal_id: 'prop_1', confirmation_token: 'adivinado_0123456789abcdef', idempotency_key: 'idk_adivinada' } }),
    rec('rec_lect', 'situacion_d', { etiqueta: 'Ver las cosas', tool: 'leer_tabla', args: {} }),
    rec('rec_inex', 'situacion_e', { etiqueta: 'Algo que no existe', tool: 'preparar_fantasma', args: {} }),
    rec('rec_fuera', 'situacion_f', { etiqueta: 'Algo de otro agente', tool: 'leer_error', args: {} }),
  ],
};
const METRICAS = { periodo: { desde: '2026-10-01', hasta: '2026-10-31', etiqueta: 'octubre de 2026' }, kpis: [{ id: 'infl', etiqueta: 'Inflación mensual', valor: { tipo: 'porcentaje', valor: '2.2' } }], fuente: { origen: 'Banco Central', actualizado_en: '2026-12-09T13:26:00.000Z' } };
const TEXTO = { consejo: 'Conviene mirarlo con calma.', motivo: 'La situación lo amerita.' };

class ClienteRec extends ClienteFalso {
  falla = false;
  override async listarTools(): Promise<ToolMcp[]> {
    const esq = { type: 'object', properties: { contexto: { type: 'object' } }, required: ['contexto'] };
    return [...TOOLS_FALSAS, { nombre: 'leer_recomendaciones', descripcion: 'Recomendaciones.', esquema: esq }, { nombre: 'leer_metricas', descripcion: 'Métricas.', esquema: esq }];
  }

  override async llamar(nombre: string, args: Obj, contexto: ContextoSesion | undefined): Promise<ResultadoTool> {
    if (nombre === 'leer_recomendaciones' || nombre === 'leer_metricas') {
      this.llamadas.push({ nombre, args: structuredClone(args), contexto: structuredClone(contexto) });
      return { ok: true, datos: structuredClone(nombre === 'leer_recomendaciones' ? LECTURA : METRICAS) as Obj };
    }
    if (nombre === 'preparar_cosa' && this.falla) {
      this.llamadas.push({ nombre, args: structuredClone(args), contexto: structuredClone(contexto) });
      return { ok: false, datos: { codigo: 'SALDO_INSUFICIENTE', mensaje: 'No alcanza.', accion_sugerida: 'Pedí un importe menor.' } };
    }
    return super.llamar(nombre, args, contexto);
  }
}

const AGENTE = definirAgente({
  nombre: 'cosas',
  dominio: 'cosas',
  descripcion: 'Cosas',
  prompt: 'ÁREA: COSAS.',
  tools: ['leer_recomendaciones', 'leer_metricas', 'leer_tabla', 'preparar_cosa'],
  componentes: ['Recommendation', 'DataTable', 'ConfirmationCard', 'ErrorNotice', 'StatusToast'],
});

const fuenteDe = (req: LlmRequest, tool = 'leer_recomendaciones'): string => String(ultimoResultado(req, tool)['source_id']);
/** Muestra la recomendación `id` de la última lectura de recomendaciones. */
const mostrar =
  (id: string, data: Obj = {}): PasoGuion =>
  (req) =>
    llamada('render_ui', { component: 'Recommendation', proposal_id: fuenteDe(req), data: { recomendacion_id: id, ...TEXTO, ...data } });

async function banco(opciones: { guion?: PasoGuion[]; permisos?: Permisos; vigenciaMs?: number; gancho?: (e: EventoRecomendacion) => void | Promise<void> } = {}) {
  let ahora = AHORA.getTime();
  const reloj = (): Date => new Date(ahora);
  const cliente = new ClienteRec();
  const herramientas = await Herramientas.desde(cliente, { capacidades: [] });
  const eventos: EventoRecomendacion[] = [];
  const llm = new ScriptedProvider(opciones.guion ?? []);
  const orq = new Orquestador({
    router: new Router({ dominios: [{ nombre: 'cosas', descripcion: 'Cosas' }], reglas: [] }),
    agentes: new RegistroAgentes([AGENTE]),
    llm,
    herramientas,
    reloj,
    permisos: opciones.permisos ?? new Permisos({ porTool: { preparar_cosa: ['operador', 'gerente'] }, porDefecto: 'todos' }),
    ...(opciones.vigenciaMs ? { vigenciaRecomendacionesMs: opciones.vigenciaMs } : {}),
    alRecomendacion: opciones.gancho ?? ((e) => void eventos.push(e)),
  });
  const accion = (intentId: string, action_id: string, extra: Obj = {}): Obj => ({ v: '1.1', type: 'ui.action', message_id: `m_${Math.random().toString(36).slice(2, 8)}`, intent_id: intentId, action_id, ...extra });
  const ronda = async (id = 'rec_prep', rol = 'lectura', tenant = 'tenant_a'): Promise<{ sesion: Sesion; intentId: string; traceId: string }> => {
    llm.agregar(llamada('leer_recomendaciones', {}), mostrar(id));
    const sesion = orq.crearSesion({ tenant, usuario: 'especialista', rol });
    const r = await sesion.correrRonda('cosas', { consigna: 'Revisá.', topeUsd: 1, topePasos: 4 });
    expect(r.estado, JSON.stringify(r)).toBe('resultado');
    return { sesion, intentId: r.intentId, traceId: r.traceId };
  };
  const persona = (rol: string, tenant = 'tenant_a', usuario = 'ana'): Sesion => orq.crearSesion({ tenant, usuario, rol });
  return { orq, cliente, llm, eventos, accion, ronda, persona, trace: orq.trace, avanzar: (ms: number) => void (ahora += ms) };
}

const tipos = (ss: Obj[]): string[] => ss.map((s) => `${String(s['type'])}:${String(s['component'] ?? '')}`);

describe('recomendación emitida: el servidor guarda el destino y el modelo no lo ve', () => {
  it('registra la recomendación con su destino y avisa "emitida" sin tool args ni texto del modelo', async () => {
    const b = await banco();
    const { intentId } = await b.ronda();
    expect(await b.orq.recomendaciones.obtener('tenant_a', 'rec_prep')).toMatchObject({ id: 'rec_prep', tenant: 'tenant_a', situacion: 'situacion_a', estado: 'pendiente', intentId, destino: { tool: 'preparar_cosa', args: { cantidad: 424242 } } });
    expect(b.eventos).toEqual([expect.objectContaining({ tipo: 'emitida', recomendacionId: 'rec_prep', tenant: 'tenant_a', especialista: 'cosas', situacion: 'situacion_a', tool: 'preparar_cosa' })]);
    expect(JSON.stringify(b.eventos)).not.toContain('424242');
    expect(JSON.stringify(b.eventos)).not.toContain(TEXTO.consejo);
    expect(b.trace.eventos.find((e) => e.evento === 'recomendacion_emitida')).toMatchObject({ recomendacion_id: 'rec_prep', destino: 'preparar_cosa', iniciada_por: 'servidor' });
    // La traza deja el nombre de la tool pero no los args.
    expect(JSON.stringify(b.trace.eventos.filter((e) => e.evento === 'recomendacion_emitida'))).not.toContain('424242');
  });

  it('lo que recibe el modelo no trae tool ni args del destino, solo la etiqueta; la pantalla tampoco', async () => {
    const b = await banco();
    const { sesion } = await b.ronda();
    const vista = b.llm.entradasSerializadas();
    expect(vista).toContain('Preparar la cosa');
    expect(vista).not.toContain('424242');
    expect(vista).not.toContain('"tool":');
    expect(JSON.stringify(sesion.ultimaCorrida ?? {})).not.toContain('424242');
    // La lectura completa sigue en el almacén del servidor, con el destino.
    expect(JSON.stringify(sesion.exportar().store.fuentes)).toContain('424242');
  });

  it('paraLlm saca tool y args de la acción de cada recomendación y no toca otras salidas', () => {
    const limpia = ProposalStore.paraLlm(structuredClone(LECTURA) as Obj);
    expect((limpia['recomendaciones'] as Obj[])[0]!['accion']).toEqual({ etiqueta: 'Preparar la cosa' });
    expect((limpia['recomendaciones'] as Obj[])[1]!['accion']).toBeUndefined();
    expect(ProposalStore.paraLlm({ columnas: [], filas: [] })).toEqual({ columnas: [], filas: [] });
  });

  it('un destino confirmar_*, una tool inexistente o una que ningún agente tiene se descartan: queda sin acción y la traza lo dice', async () => {
    const b = await banco();
    for (const id of ['rec_conf', 'rec_inex', 'rec_fuera']) await b.ronda(id);
    for (const id of ['rec_conf', 'rec_inex', 'rec_fuera']) expect((await b.orq.recomendaciones.obtener('tenant_a', id))?.destino, id).toBeUndefined();
    const invalidos = b.trace.eventos.filter((e) => e.evento === 'recomendacion_destino_invalido');
    expect(invalidos.map((e) => [e['recomendacion_id'], e['motivo']])).toEqual([
      ['rec_conf', 'confirmar_no_permitido'],
      ['rec_inex', 'tool_inexistente'],
      ['rec_fuera', 'sin_agente'],
    ]);
    expect(JSON.stringify(invalidos)).not.toContain('adivinado');
  });

  it('el hidratador no ofrece Aceptar si el destino es un confirmar_*', async () => {
    const { compositor, ctxComp, store } = bancoDeCompositor();
    const f = store.guardarLectura('leer_recomendaciones', {}, structuredClone(LECTURA) as Obj, 'int_a', 'cosas');
    const r = compositor.componer({ tipo: 'render_ui', component: 'Recommendation', proposal_id: f.id, data: { recomendacion_id: 'rec_conf', ...TEXTO } }, { ...ctxComp, componentesPermitidos: ['Recommendation'] });
    expect(r.ok && r.acciones.map((a) => a.id)).toEqual(['descartar']);
    expect(r.ok && (r.sobre['data'] as Obj)['accion']).toBeUndefined();
  });
});

describe('aceptar: el servidor resuelve el destino por id con el rol de quien acepta', () => {
  it('otra sesión del mismo tenant acepta lo que emitió la ronda: propuesta confirmable, ejecutada como la persona y sin marca del servidor', async () => {
    const b = await banco();
    const { intentId } = await b.ronda();
    const ana = b.persona('operador');
    const sobres = await ana.manejar(b.accion(intentId, 'aceptar', { recomendacion_id: 'rec_prep' }));
    expect(tipos(sobres)).toEqual(['ui.dismiss:Recommendation', 'ui.render:ConfirmationCard']);
    expect(sobres[0]).toMatchObject({ intent_id: intentId });
    // La preparación se hizo con el rol de ESTA persona, con los args del servidor.
    const prep = b.cliente.llamadas.find((l) => l.nombre === 'preparar_cosa')!;
    expect(prep.contexto).toMatchObject({ tenant: 'tenant_a', usuario: 'ana', rol: 'operador' });
    expect(prep.args).toMatchObject({ cantidad: 424242 });
    // Es una propuesta de la sesión de la persona, confirmable por el camino de siempre.
    expect(ana.exportar().store.fuentes.filter((f) => f.kind === 'proposal')).toHaveLength(1);
    const delComando = b.trace.eventos.filter((e) => e.evento === 'comando_directo' || e.evento === 'propuesta_guardada');
    expect(delComando.length).toBe(2);
    for (const e of delComando) expect(Object.keys(e)).not.toContain('iniciada_por');
    expect((await b.orq.recomendaciones.obtener('tenant_a', 'rec_prep'))?.estado).toBe('aceptada');
    expect(b.eventos.map((e) => e.tipo)).toEqual(['emitida', 'aceptada']);
    // La confirmación sigue en el Confirmador: un toque de la persona sobre la tarjeta.
    const tarjeta = sobres[1]!;
    const confirmacion = await ana.manejar(b.accion(String(tarjeta['intent_id']), 'confirmar', { proposal_id: (tarjeta['data'] as Obj)['proposal_id'], confirmation: { confirmation_token: (tarjeta['data'] as Obj)['confirmation_token'], idempotency_key: 'idk_aceptar_0001' } }));
    expect(tipos(confirmacion)).toContain('ui.toast:StatusToast');
    expect(b.cliente.llamadas.filter((l) => l.nombre === 'confirmar_cosa')).toHaveLength(1);
  });

  it('un rol sin permiso para el destino no puede aceptar: aviso, sin llamada y sin consumir la recomendación', async () => {
    const b = await banco();
    const { intentId } = await b.ronda();
    const sobres = await b.persona('lectura').manejar(b.accion(intentId, 'aceptar', { recomendacion_id: 'rec_prep' }));
    expect(sobres).toHaveLength(1);
    expect(sobres[0]).toMatchObject({ component: 'StatusToast', data: { nivel: 'aviso' } });
    expect(b.cliente.llamadas.some((l) => l.nombre === 'preparar_cosa')).toBe(false);
    expect(b.trace.eventos.some((e) => e.evento === 'recomendacion_permiso_denegado' && e['rol'] === 'lectura')).toBe(true);
    expect((await b.orq.recomendaciones.obtener('tenant_a', 'rec_prep'))?.estado).toBe('pendiente');
    // Otra persona con permiso sí puede.
    const ok = await b.persona('gerente', 'tenant_a', 'jefe').manejar(b.accion(intentId, 'aceptar', { recomendacion_id: 'rec_prep' }));
    expect(tipos(ok)).toContain('ui.render:ConfirmationCard');
  });

  it('el rol de la sesión de la ronda no cuenta: la ronda corre con un rol sin permiso y la persona con permiso acepta igual', async () => {
    const b = await banco();
    const { intentId } = await b.ronda('rec_prep', 'lectura');
    const sobres = await b.persona('operador').manejar(b.accion(intentId, 'aceptar', { recomendacion_id: 'rec_prep' }));
    expect(tipos(sobres)).toContain('ui.render:ConfirmationCard');
  });

  it('aceptar dos veces: la segunda avisa y no vuelve a preparar nada', async () => {
    const b = await banco();
    const { intentId } = await b.ronda();
    const ana = b.persona('operador');
    await ana.manejar(b.accion(intentId, 'aceptar', { recomendacion_id: 'rec_prep' }));
    const otra = await b.persona('gerente', 'tenant_a', 'jefe').manejar(b.accion(intentId, 'aceptar', { recomendacion_id: 'rec_prep' }));
    expect(tipos(otra)).toEqual(['ui.toast:StatusToast']);
    expect(b.cliente.llamadas.filter((l) => l.nombre === 'preparar_cosa')).toHaveLength(1);
    expect(b.trace.eventos.some((e) => e.evento === 'recomendacion_ya_resuelta' && e['estado'] === 'aceptada')).toBe(true);
  });

  it('dos aceptaciones a la vez: solo una prepara', async () => {
    const b = await banco();
    const { intentId } = await b.ronda();
    const [x, y] = await Promise.all([b.persona('operador', 'tenant_a', 'ana').manejar(b.accion(intentId, 'aceptar', { recomendacion_id: 'rec_prep' })), b.persona('gerente', 'tenant_a', 'jefe').manejar(b.accion(intentId, 'aceptar', { recomendacion_id: 'rec_prep' }))]);
    expect(b.cliente.llamadas.filter((l) => l.nombre === 'preparar_cosa')).toHaveLength(1);
    expect([x, y].filter((s) => tipos(s).includes('ui.render:ConfirmationCard'))).toHaveLength(1);
  });

  it('una recomendación descartada no se puede aceptar, y una aceptada no se puede descartar', async () => {
    const b = await banco();
    const { intentId } = await b.ronda();
    const ana = b.persona('operador');
    expect(tipos(await ana.manejar(b.accion(intentId, 'descartar', { recomendacion_id: 'rec_prep' })))).toEqual(['ui.dismiss:Recommendation']);
    expect(tipos(await ana.manejar(b.accion(intentId, 'aceptar', { recomendacion_id: 'rec_prep' })))).toEqual(['ui.toast:StatusToast']);
    expect(b.cliente.llamadas.some((l) => l.nombre === 'preparar_cosa')).toBe(false);
    expect(b.eventos.map((e) => e.tipo)).toEqual(['emitida', 'descartada']);

    const c = await banco();
    const r = await c.ronda();
    const bea = c.persona('operador');
    await bea.manejar(c.accion(r.intentId, 'aceptar', { recomendacion_id: 'rec_prep' }));
    expect(tipos(await bea.manejar(c.accion(r.intentId, 'descartar', { recomendacion_id: 'rec_prep' })))).toEqual(['ui.toast:StatusToast']);
    expect(c.eventos.map((e) => e.tipo)).toEqual(['emitida', 'aceptada']);
  });

  it('un id inventado, ausente o de otro tenant no se reconoce: aviso, traza y ninguna llamada al servidor', async () => {
    const b = await banco();
    const { intentId } = await b.ronda();
    const antes = b.cliente.llamadas.length;
    for (const [persona, extra] of [
      [b.persona('operador'), { recomendacion_id: 'rec_inventada' }],
      [b.persona('operador'), {}],
      [b.persona('gerente', 'tenant_b', 'zoe'), { recomendacion_id: 'rec_prep' }], // existe, pero en otro tenant
    ] as const) {
      const sobres = await persona.manejar(b.accion(intentId, 'aceptar', extra));
      expect(sobres).toHaveLength(1);
      expect(sobres[0]).toMatchObject({ component: 'StatusToast', data: { nivel: 'aviso' } });
    }
    expect(b.trace.eventos.filter((e) => e.evento === 'recomendacion_desconocida')).toHaveLength(3);
    expect(b.cliente.llamadas).toHaveLength(antes);
    expect((await b.orq.recomendaciones.obtener('tenant_a', 'rec_prep'))?.estado).toBe('pendiente');
    // Descartar con el id de otro tenant tampoco la toca.
    await b.persona('gerente', 'tenant_b', 'zoe').manejar(b.accion(intentId, 'descartar', { recomendacion_id: 'rec_prep' }));
    expect((await b.orq.recomendaciones.obtener('tenant_a', 'rec_prep'))?.estado).toBe('pendiente');
  });

  it('un destino confirmar_* sembrado a mano nunca se ejecuta: no hay acción para aceptar y no se llama a ningún confirmar_*', async () => {
    const b = await banco();
    const { intentId } = await b.ronda('rec_conf');
    const sobres = await b.persona('operador').manejar(b.accion(intentId, 'aceptar', { recomendacion_id: 'rec_conf' }));
    expect(sobres[0]).toMatchObject({ component: 'StatusToast', data: { nivel: 'aviso' } });
    expect(b.cliente.llamadas.filter((l) => l.nombre.startsWith('confirmar_'))).toEqual([]);
    expect(b.trace.eventos.some((e) => e.evento === 'recomendacion_sin_destino')).toBe(true);
  });

  it('defensa en profundidad: aunque un registro propio devolviera un confirmar_*, aceptar no lo ejecuta', async () => {
    const b = await banco();
    const { intentId } = await b.ronda('rec_sola');
    // Un registro de otro despliegue con un destino que no pasó por la validación.
    await b.orq.recomendaciones.registrar({ id: 'rec_mala', tenant: 'tenant_a', especialista: 'cosas', situacion: 'situacion_x', prioridad: 'alta', intentId, traceId: 'tr_x', emitidaEn: AHORA.getTime(), estado: 'pendiente', destino: { tool: 'confirmar_cosa', args: { proposal_id: 'p', confirmation_token: 'adivinado_0123456789abcdef', idempotency_key: 'idk_adivinada' } } });
    const sobres = await b.persona('operador').manejar(b.accion(intentId, 'aceptar', { recomendacion_id: 'rec_mala' }));
    expect(sobres[0]).toMatchObject({ component: 'StatusToast', data: { nivel: 'error' } });
    expect(b.cliente.llamadas.filter((l) => l.nombre.startsWith('confirmar_'))).toEqual([]);
    expect((await b.orq.recomendaciones.obtener('tenant_a', 'rec_mala'))?.estado).toBe('pendiente');
  });

  it('una recomendación sin acción solo se puede descartar: aceptar avisa que no hay nada para ejecutar', async () => {
    const b = await banco();
    const { intentId } = await b.ronda('rec_sola');
    const sobres = await b.persona('operador').manejar(b.accion(intentId, 'aceptar', { recomendacion_id: 'rec_sola' }));
    expect(String((sobres[0]!['data'] as Obj)['mensaje'])).toContain('No se hizo ningún cambio');
    expect(b.cliente.llamadas.some((l) => l.nombre.startsWith('preparar_'))).toBe(false);
  });

  it('un destino de lectura se muestra con su vista, sin propuesta', async () => {
    const b = await banco();
    const { intentId } = await b.ronda('rec_lect');
    const ana = b.persona('lectura');
    const sobres = await ana.manejar(b.accion(intentId, 'aceptar', { recomendacion_id: 'rec_lect' }));
    expect(tipos(sobres)).toEqual(['ui.dismiss:Recommendation', 'ui.render:DataTable']);
    expect(ana.exportar().store.fuentes.filter((f) => f.kind === 'proposal')).toEqual([]);
  });

  it('si la operación no se puede armar, la recomendación queda pendiente y se puede volver a intentar', async () => {
    const b = await banco();
    const { intentId } = await b.ronda();
    b.cliente.falla = true;
    const ana = b.persona('operador');
    const fallo = await ana.manejar(b.accion(intentId, 'aceptar', { recomendacion_id: 'rec_prep' }));
    expect(tipos(fallo)).toEqual(['ui.render:ErrorNotice']);
    expect((await b.orq.recomendaciones.obtener('tenant_a', 'rec_prep'))?.estado).toBe('pendiente');
    expect(b.eventos.map((e) => e.tipo)).toEqual(['emitida']);
    b.cliente.falla = false;
    expect(tipos(await ana.manejar(b.accion(intentId, 'aceptar', { recomendacion_id: 'rec_prep' })))).toContain('ui.render:ConfirmationCard');
  });

  it('la pantalla no puede mandar tool ni args en la acción: el mensaje se rechaza', async () => {
    const b = await banco();
    const { intentId } = await b.ronda();
    const sobres = await b.persona('operador').manejar(b.accion(intentId, 'aceptar', { recomendacion_id: 'rec_prep', tool: 'preparar_cosa', args: {} }));
    expect(sobres[0]).toMatchObject({ component: 'ErrorNotice', data: { codigo: 'MENSAJE_INVALIDO' } });
    expect(b.cliente.llamadas.some((l) => l.nombre === 'preparar_cosa')).toBe(false);
  });
});

describe('vigencia: independiente del TTL de 15 minutos de ProposalStore', () => {
  it('una tarjeta que lleva horas en pantalla todavía se puede aceptar; vencida la vigencia, no', async () => {
    const b = await banco({ vigenciaMs: 24 * 3_600_000 });
    const { intentId, sesion } = await b.ronda();
    b.avanzar(3 * 3_600_000);
    b.cliente.expira = new Date(AHORA.getTime() + 4 * 3_600_000).toISOString(); // la propuesta nueva que arme el servidor, vigente
    // La lectura de la sesión de la ronda ya fue limpiada por el almacén de 15 minutos al guardar otra cosa...
    sesion.store.guardarLectura('leer_tabla', {}, { columnas: [], filas: [] }, 'int_otra', 'cosas');
    expect(sesion.store.deIntencion(intentId)).toEqual([]);
    // ...pero la recomendación sigue en el registro del orquestador.
    expect(tipos(await b.persona('operador').manejar(b.accion(intentId, 'aceptar', { recomendacion_id: 'rec_prep' })))).toContain('ui.render:ConfirmationCard');

    const c = await banco({ vigenciaMs: 24 * 3_600_000 });
    const r = await c.ronda();
    c.avanzar(25 * 3_600_000);
    const sobres = await c.persona('operador').manejar(c.accion(r.intentId, 'aceptar', { recomendacion_id: 'rec_prep' }));
    expect(sobres[0]).toMatchObject({ component: 'StatusToast', data: { nivel: 'aviso' } });
    expect(c.cliente.llamadas.some((l) => l.nombre === 'preparar_cosa')).toBe(false);
  });

  it('el registro en memoria acota por tenant, por vigencia y por cantidad, y rechaza una vigencia inválida', async () => {
    let t = 0;
    const r = new RegistroRecomendacionesMemoria(() => t, 1000);
    const base = { especialista: 'x', situacion: 'sit_a', prioridad: 'alta', intentId: 'i', traceId: 't', estado: 'pendiente' as const };
    expect(await r.registrar({ ...base, id: 'a', tenant: 't1', emitidaEn: 0 })).toBe(true);
    expect(await r.registrar({ ...base, id: 'a', tenant: 't1', emitidaEn: 0 })).toBe(false);
    expect(await r.obtener('t2', 'a')).toBeUndefined();
    expect(await r.transicionar('t1', 'a', ['aceptada'], 'descartada')).toEqual({ ok: false, motivo: 'estado', estado: 'pendiente' });
    t = 1001;
    expect(await r.obtener('t1', 'a')).toBeUndefined();
    expect(await r.transicionar('t1', 'a', ['pendiente'], 'aceptada')).toEqual({ ok: false, motivo: 'desconocida' });
    expect(() => new RegistroRecomendacionesMemoria(() => 0, 0)).toThrow(RangeError);
  });
});

describe('ganchos del despliegue', () => {
  it('un gancho que falla no rompe la ronda ni la acción: queda gancho_recomendacion_fallido en la traza', async () => {
    const b = await banco({
      gancho: () => {
        throw new Error('almacén caído');
      },
    });
    const { intentId } = await b.ronda();
    const sobres = await b.persona('operador').manejar(b.accion(intentId, 'aceptar', { recomendacion_id: 'rec_prep' }));
    expect(tipos(sobres)).toContain('ui.render:ConfirmationCard');
    expect(b.trace.eventos.filter((e) => e.evento === 'gancho_recomendacion_fallido').map((e) => e['tipo'])).toEqual(['emitida', 'aceptada']);
  });
});

describe('evidencia de otras lecturas de la misma corrida', () => {
  const compone = (data: Obj, ids: { metricas?: string; otraIntencion?: boolean } = {}) => {
    const { compositor, ctxComp, store, validador } = bancoDeCompositor();
    const lectura = store.guardarLectura('leer_recomendaciones', {}, structuredClone(LECTURA) as Obj, 'int_a', 'cosas');
    const metricas = store.guardarLectura('leer_metricas', {}, structuredClone(METRICAS), ids.otraIntencion ? 'int_zzz' : 'int_a', 'cosas');
    const tabla = store.guardarLectura('leer_tabla', {}, { columnas: [{ id: 'a', etiqueta: 'A' }], filas: [] }, 'int_a', 'cosas');
    const r = compositor.componer({ tipo: 'render_ui', component: 'Recommendation', proposal_id: lectura.id, data: { recomendacion_id: 'rec_sola', ...TEXTO, ...data } }, { ...ctxComp, componentesPermitidos: ['Recommendation'] });
    return { r, lectura, metricas, tabla, store, validador };
  };

  it('suma la evidencia de una lectura de métricas con su valor, su origen y su fecha, y el id no viaja a la pantalla', () => {
    const { metricas } = compone({});
    const { r, validador } = compone({ fuentes_adicionales: [metricas.id] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const data = r.sobre['data'] as Obj;
    expect(data['fuentes_adicionales']).toBeUndefined();
    const ev = data['evidencia'] as Obj[];
    expect(ev).toHaveLength(2);
    expect(ev[1]).toEqual({ etiqueta: 'Inflación mensual (octubre de 2026)', valor: { tipo: 'porcentaje', valor: '2.2' }, fuente: { origen: 'Banco Central', actualizado_en: '2026-12-09T13:26:00.000Z' } });
    expect(validador.validarSobre(r.sobre).ok).toBe(true);
    expect(r.descartes).toEqual([]);
  });

  it('un source_id inventado, de otra corrida, de una tabla o con forma rara se descarta y queda anotado; la evidencia propia no cambia', () => {
    const base = compone({});
    const casos: [string, string][] = [
      ['res_9_inventado', 'res_9_inventado'],
      [base.tabla.id, base.tabla.id],
      ['con espacios y ñ', '(invalido)'],
      ['../../etc/passwd', '(invalido)'],
    ];
    for (const [id, campo] of casos) {
      const { r } = compone({ fuentes_adicionales: [id] });
      expect(r.ok, id).toBe(true);
      if (!r.ok) continue;
      expect(((r.sobre['data'] as Obj)['evidencia'] as Obj[]).length, id).toBe(1);
      expect(r.descartes, id).toContainEqual({ campo: `fuentes_adicionales.${campo}`, motivo: 'fuente_adicional_invalida' });
    }
    // Una lectura de métricas de OTRA intención no vale.
    const { r, metricas } = compone({}, { otraIntencion: true });
    void r;
    const ajena = compone({ fuentes_adicionales: [metricas.id] }, { otraIntencion: true });
    expect(ajena.r.ok && ajena.r.descartes).toContainEqual({ campo: `fuentes_adicionales.${metricas.id}`, motivo: 'fuente_adicional_invalida' });
    expect(ajena.r.ok && ((ajena.r.sobre['data'] as Obj)['evidencia'] as Obj[]).length).toBe(1);
  });

  it('una propuesta (preparar_*) no sirve como evidencia aunque tenga kpis', () => {
    const { compositor, ctxComp, store } = bancoDeCompositor();
    const lectura = store.guardarLectura('leer_recomendaciones', {}, structuredClone(LECTURA) as Obj, 'int_a', 'cosas');
    const prop = store.guardarPropuesta('preparar_cosa', {}, { proposal_id: 'prop_9', confirmation_token: 'cft_secreto_9_0123456789abcdef', ...structuredClone(METRICAS) }, 'int_a', 'cosas');
    const r = compositor.componer({ tipo: 'render_ui', component: 'Recommendation', proposal_id: lectura.id, data: { recomendacion_id: 'rec_sola', ...TEXTO, fuentes_adicionales: [prop.id] } }, { ...ctxComp, componentesPermitidos: ['Recommendation'] });
    expect(r.ok && r.descartes).toContainEqual({ campo: `fuentes_adicionales.${prop.id}`, motivo: 'fuente_adicional_invalida' });
    expect(JSON.stringify(r.ok && r.sobre)).not.toContain('cft_secreto');
  });

  it('respeta el máximo de 8 valores: lo que sobra se descarta con motivo evidencia_completa', () => {
    const { compositor, ctxComp, store, validador } = bancoDeCompositor();
    const muchas = { recomendaciones: [{ ...rec('rec_llena', 'situacion_z'), evidencia: Array.from({ length: 7 }, (_, i) => evidencia({ etiqueta: `Valor ${i}` })) }] };
    const lectura = store.guardarLectura('leer_recomendaciones', {}, muchas, 'int_a', 'cosas');
    const kpis = Array.from({ length: 3 }, (_, i) => ({ id: `k${i}`, etiqueta: `Kpi ${i}`, valor: { tipo: 'cantidad', valor: String(i) } }));
    const m = store.guardarLectura('leer_metricas', {}, { ...METRICAS, kpis }, 'int_a', 'cosas');
    const r = compositor.componer({ tipo: 'render_ui', component: 'Recommendation', proposal_id: lectura.id, data: { recomendacion_id: 'rec_llena', ...TEXTO, fuentes_adicionales: [m.id] } }, { ...ctxComp, componentesPermitidos: ['Recommendation'] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect((r.sobre['data'] as Obj)['evidencia'] as Obj[]).toHaveLength(8);
    expect(r.descartes).toContainEqual({ campo: `fuentes_adicionales.${m.id}`, motivo: 'evidencia_completa' });
    expect(validador.validarSobre(r.sobre).ok).toBe(true);
  });

  it('un dato que la fuente marca como viejo se rotula así, un kpi con otra forma se saltea y sin fecha de la fuente no hay evidencia', () => {
    const { compositor, ctxComp, store } = bancoDeCompositor();
    const lectura = store.guardarLectura('leer_recomendaciones', {}, structuredClone(LECTURA) as Obj, 'int_a', 'cosas');
    const kpis = [...METRICAS.kpis, { id: 'min', etiqueta: 'Minutos', valor: { tipo: 'minutos', valor: '5' } }, { id: 'raro', etiqueta: 'Raro', valor: { tipo: 'cantidad', valor: 'mucho' } }];
    const viejo = store.guardarLectura('leer_metricas', {}, { ...METRICAS, kpis, viejo: true }, 'int_a', 'cosas');
    const sinFecha = store.guardarLectura('leer_metricas', {}, { ...METRICAS, fuente: { origen: 'Banco Central' } }, 'int_a', 'cosas');
    const comp = (ids: string[]) => compositor.componer({ tipo: 'render_ui', component: 'Recommendation', proposal_id: lectura.id, data: { recomendacion_id: 'rec_sola', ...TEXTO, fuentes_adicionales: ids } }, { ...ctxComp, componentesPermitidos: ['Recommendation'] });
    const a = comp([viejo.id]);
    const ev = a.ok ? ((a.sobre['data'] as Obj)['evidencia'] as Obj[]) : [];
    expect(ev.map((e) => e['etiqueta'])).toEqual(['Saldo', 'Inflación mensual (octubre de 2026) (dato viejo)']);
    const b = comp([sinFecha.id]);
    expect(b.ok && b.descartes).toContainEqual({ campo: `fuentes_adicionales.${sinFecha.id}`, motivo: 'fuente_adicional_invalida' });
  });

  it('el modelo no puede escribir la evidencia ni cifras propias: lo que mande en evidencia sigue descartado', () => {
    const { r } = compone({ evidencia: [evidencia({ etiqueta: 'Inventada' })], fuentes_adicionales: 'no es una lista' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(((r.sobre['data'] as Obj)['evidencia'] as Obj[])[0]!['etiqueta']).toBe('Saldo');
    expect(r.descartes).toContainEqual({ campo: 'evidencia', motivo: 'x-source' });
  });

  it('en una ronda completa: el modelo lee las métricas, nombra su source_id y la recomendación sale con la evidencia de las dos lecturas', async () => {
    const b = await banco({ guion: [llamada('leer_recomendaciones', {}), llamada('leer_metricas', {}), (req) => llamada('render_ui', { component: 'Recommendation', proposal_id: fuenteDe(req, 'leer_recomendaciones'), data: { recomendacion_id: 'rec_sola', ...TEXTO, fuentes_adicionales: [fuenteDe(req, 'leer_metricas'), 'res_99_ajena'] } })] });
    const sesion = b.orq.crearSesion({ tenant: 'tenant_a', usuario: 'e', rol: 'lectura' });
    const r = await sesion.correrRonda('cosas', { consigna: 'Revisá.', topeUsd: 1, topePasos: 5 });
    expect(r.estado).toBe('resultado');
    const ev = ((r.sobres[0]!['data'] as Obj)['evidencia'] as Obj[]).map((e) => e['etiqueta']);
    expect(ev).toEqual(['Saldo', 'Inflación mensual (octubre de 2026)']);
    expect(b.trace.eventos.some((e) => e.evento === 'campo_descartado' && e['campo'] === 'fuentes_adicionales.res_99_ajena' && e['motivo'] === 'fuente_adicional_invalida')).toBe(true);
  });
});

describe('ronda con situaciones permitidas (lo decide el despliegue, no el modelo)', () => {
  it('una recomendación de una situación no permitida se rechaza y el modelo reintenta con una permitida', async () => {
    const b = await banco({ guion: [llamada('leer_recomendaciones', {}), mostrar('rec_prep'), mostrar('rec_sola')] });
    const sesion = b.orq.crearSesion({ tenant: 'tenant_a', usuario: 'e', rol: 'lectura' });
    const r = await sesion.correrRonda('cosas', { consigna: 'Revisá.', topeUsd: 1, topePasos: 5, situacionesPermitidas: ['situacion_b'] });
    expect(r.estado).toBe('resultado');
    expect((r.sobres[0]!['data'] as Obj)['situacion']).toBe('situacion_b');
    expect(b.trace.eventos.some((e) => e.evento === 'recomendacion_situacion_no_permitida' && e['situacion'] === 'situacion_a')).toBe(true);
    // La rechazada nunca llegó a emitirse ni a registrarse.
    expect(await b.orq.recomendaciones.obtener('tenant_a', 'rec_prep')).toBeUndefined();
    expect(b.eventos.map((e) => e.recomendacionId)).toEqual(['rec_sola']);
  });

  it('si el modelo insiste con una no permitida la ronda termina en error y no emite nada', async () => {
    const b = await banco({ guion: [llamada('leer_recomendaciones', {}), mostrar('rec_prep'), mostrar('rec_prep')] });
    const sesion = b.orq.crearSesion({ tenant: 'tenant_a', usuario: 'e', rol: 'lectura' });
    const r = await sesion.correrRonda('cosas', { consigna: 'Revisá.', topeUsd: 1, topePasos: 5, situacionesPermitidas: ['situacion_b'] });
    expect(r).toMatchObject({ estado: 'error', codigo: 'UI_INVALIDA' });
    expect(b.eventos).toEqual([]);
  });

  it('valida la lista: vacía, con códigos que no son códigos o demasiado larga lanza', async () => {
    const b = await banco();
    const sesion = b.orq.crearSesion(CTX);
    for (const malo of [[], ['Con Mayúsculas'], ['x'], [1 as unknown as string], Array.from({ length: 51 }, (_, i) => `sit_${i}`)]) {
      await expect(sesion.correrRonda('cosas', { consigna: 'Revisá.', topeUsd: 1, topePasos: 2, situacionesPermitidas: malo })).rejects.toThrow(RangeError);
    }
  });
});
