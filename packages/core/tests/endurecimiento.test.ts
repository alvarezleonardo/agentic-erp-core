import { ScriptedProvider, llamada } from '@agentic-erp/llm';
import type { ContextoSesion, Obj, ResultadoTool, ToolMcp } from '@agentic-erp/mcp-contract';
import { describe, expect, it } from 'vitest';
import { AgentRunner, Compositor, ContractValidator, Confirmador, Herramientas, Orquestador, Permisos, ProposalStore, RegistroAgentes, Router } from '../src/index.js';
import { AHORA, CTX, ClienteFalso, TOOLS_FALSAS, agenteDePrueba, nuevaIntencion, nuevoTrace } from './fakes.js';

/** Servidor falso con fallas configurables: error con secretos, excepciones del transporte y un esquema que no compila. */
class ClienteConFallas extends ClienteFalso {
  caidas = new Set<string>();

  override async listarTools(): Promise<ToolMcp[]> {
    const esquema = (props: Obj): Obj => ({ type: 'object', properties: { contexto: { type: 'object' }, ...props }, required: ['contexto'] });
    return [
      ...TOOLS_FALSAS,
      { nombre: 'leer_roto', descripcion: 'Esquema que ajv no puede compilar.', esquema: esquema({ x: { type: 'tipo_que_no_existe' } }) },
      { nombre: 'leer_filtrada', descripcion: 'Error con secretos.', esquema: esquema({}) },
    ];
  }

  override async llamar(nombre: string, args: Obj, contexto: ContextoSesion | undefined): Promise<ResultadoTool> {
    if (this.caidas.has(nombre) || nombre === 'leer_filtrada' || nombre === 'leer_roto') this.llamadas.push({ nombre, args: structuredClone(args), contexto: structuredClone(contexto) });
    if (this.caidas.has(nombre)) {
      throw new Error('ECONNRESET 10.0.0.5');
    }
    if (nombre === 'leer_filtrada') {
      return { ok: false, datos: { codigo: 'FALLA_INTERNA', mensaje: 'Algo falló.', confirmation_token: 'cft_filtrado_0123456789abcdef', supervisor_pin: '9999', detalle: { api_key: 'sk-secreto' } } };
    }
    if (nombre === 'leer_roto') return { ok: true, datos: { titulo: 'Roto', columnas: [], filas: [], total_filas: 0 } };
    return super.llamar(nombre, args, contexto);
  }
}

async function armarRunner(llm: ScriptedProvider, cliente = new ClienteConFallas()) {
  const herramientas = await Herramientas.desde(cliente, { capacidades: [] });
  const trace = nuevoTrace();
  const store = new ProposalStore(() => AHORA.getTime());
  const compositor = new Compositor('ses', new ContractValidator(), store, () => AHORA);
  const runner = new AgentRunner({ llm, herramientas, trace });
  const intencion = nuevaIntencion();
  const agente = agenteDePrueba({ tools: ['leer_tabla', 'leer_error', 'leer_roto', 'leer_filtrada', 'preparar_cosa'] });
  return { cliente, trace, intencion, correr: () => runner.ejecutar(agente, intencion, CTX, store, compositor, 'hacé algo') };
}

describe('secretos en errores de tools', () => {
  it('un error del servidor con token o credencial no llega crudo al modelo', async () => {
    const llm = new ScriptedProvider([llamada('leer_filtrada', {}), llamada('report_error', { codigo: 'FALLA_INTERNA', mensaje: 'Algo falló.' })]);
    const { correr, trace } = await armarRunner(llm);
    const s = await correr();
    expect(s.codigoError).toBe('FALLA_INTERNA');
    const visto = llm.entradasSerializadas();
    expect(visto).toContain('FALLA_INTERNA');
    for (const secreto of ['cft_filtrado', 'confirmation_token', 'supervisor_pin', '9999', 'sk-secreto', 'api_key']) expect(visto).not.toContain(secreto);
    expect(trace.serializado()).not.toContain('cft_filtrado');
  });
});

describe('Herramientas.desde exige conformidad', () => {
  it('rechaza un servidor que no cumple y lista los hallazgos de nivel error', async () => {
    // Con todas las capacidades (el default) faltan las tools de métricas y eventos.
    await expect(Herramientas.desde(new ClienteFalso())).rejects.toThrow(/no cumple el contrato[\s\S]*listar_metricas/);
    class SinContexto extends ClienteFalso {
      override async listarTools(): Promise<ToolMcp[]> {
        return [{ nombre: 'leer_algo', descripcion: 'Sin contexto.', esquema: { type: 'object', properties: {} } }];
      }
    }
    await expect(Herramientas.desde(new SinContexto(), { capacidades: [] })).rejects.toThrow(/leer_algo: toda tool debe recibir `contexto`/);
  });

  it('acepta un servidor conforme (los avisos no bloquean) y permite saltear la verificación', async () => {
    // leer_tabla y leer_error están fuera de convención de nombres: solo avisos.
    await expect(Herramientas.desde(new ClienteFalso(), { capacidades: [] })).resolves.toBeInstanceOf(Herramientas);
    await expect(Herramientas.desde(new ClienteFalso(), { verificar: false })).resolves.toBeInstanceOf(Herramientas);
  });
});

describe('excepciones del transporte', () => {
  it('en el bucle del agente: queda en la traza y el modelo recibe TOOL_NO_DISPONIBLE, que puede usar en report_error', async () => {
    const cliente = new ClienteConFallas();
    cliente.caidas.add('leer_tabla');
    const llm = new ScriptedProvider([llamada('leer_tabla', {}), llamada('report_error', { codigo: 'TOOL_NO_DISPONIBLE', mensaje: 'El servidor no responde.' })]);
    const { correr, trace, intencion } = await armarRunner(llm, cliente);
    const s = await correr();
    expect(s).toMatchObject({ esError: true, codigoError: 'TOOL_NO_DISPONIBLE' });
    expect(intencion.codigos.has('TOOL_NO_DISPONIBLE')).toBe(true);
    const ev = trace.eventos.find((e) => e.evento === 'tool_excepcion');
    expect(ev).toMatchObject({ tool: 'leer_tabla', mensaje: 'ECONNRESET 10.0.0.5' });
    const recibido = llm.llamadas[1]?.messages.find((m) => m.role === 'tool');
    expect(recibido?.role === 'tool' ? recibido.results[0]?.result : undefined).toMatchObject({ codigo: 'TOOL_NO_DISPONIBLE', mensaje: expect.any(String), accion_sugerida: expect.any(String) });
    // el mensaje crudo de la excepción no se le muestra al modelo
    expect(JSON.stringify(llm.llamadas[1])).not.toContain('ECONNRESET');
  });

  it('en modo directo: ErrorNotice reintentable con el código TOOL_NO_DISPONIBLE', async () => {
    const cliente = new ClienteConFallas();
    cliente.caidas.add('leer_tabla');
    const herramientas = await Herramientas.desde(cliente, { capacidades: [] });
    const orq = new Orquestador({ router: new Router({ dominios: [{ nombre: 'cosas', descripcion: 'Cosas' }], reglas: [] }), agentes: new RegistroAgentes([agenteDePrueba()]), llm: new ScriptedProvider([]), herramientas, trace: nuevoTrace(), reloj: () => AHORA });
    const sesion = orq.crearSesion(CTX);
    const [sobre] = await sesion.comando({ tool: 'leer_tabla', args: {} }, 'directo');
    expect(sobre).toMatchObject({ component: 'ErrorNotice', data: { codigo: 'TOOL_NO_DISPONIBLE', reintentable: true } });
    expect(orq.trace.eventos.some((e) => e.evento === 'tool_excepcion' && e['tool'] === 'leer_tabla')).toBe(true);
  });

  it('en el Confirmador: CONFIRMACION_SIN_RESPUESTA, la propuesta queda abierta y reintentar con la misma clave la aplica', async () => {
    const cliente = new ClienteConFallas();
    const herramientas = await Herramientas.desde(cliente, { capacidades: [] });
    const store = new ProposalStore(() => AHORA.getTime());
    const trace = nuevoTrace();
    const confirmador = new Confirmador(store, herramientas, trace, { reloj: () => AHORA });
    const r0 = await cliente.llamar('preparar_cosa', {}, CTX);
    const f = store.guardarPropuesta('preparar_cosa', {}, r0.datos, 'int_a', 'cosas');
    const token = String(r0.datos['confirmation_token']);

    cliente.caidas.add('confirmar_cosa');
    const r = await confirmador.confirmar({ proposalId: f.id, tokenSuperficie: token }, CTX, 'tr1');
    expect(r).toMatchObject({ ok: false, codigo: 'CONFIRMACION_SIN_RESPUESTA' });
    expect(r.ok === false && r.mensaje).toContain('no se va a duplicar');
    expect(store.get(f.id)?.estado).toBe('abierta');
    expect(trace.eventos.some((e) => e.evento === 'confirmacion_sin_respuesta')).toBe(true);
    expect(trace.serializado()).not.toContain(token);

    cliente.caidas.clear();
    const otra = await confirmador.confirmar({ proposalId: f.id, tokenSuperficie: token }, CTX, 'tr1');
    expect(otra).toMatchObject({ ok: true });
    const claves = cliente.llamadas.filter((l) => l.nombre === 'confirmar_cosa').map((l) => l.args['idempotency_key']);
    expect(claves).toHaveLength(2);
    expect(claves[0]).toBe(claves[1]);
  });
});

describe('validación de argumentos contra el esquema de la tool', () => {
  it('argumentos inválidos: no se llama al servidor y el modelo recibe PARAMETRO_INVALIDO', async () => {
    const llm = new ScriptedProvider([llamada('preparar_cosa', { cantidad: 'muchas' }), llamada('report_error', { codigo: 'PARAMETRO_INVALIDO', mensaje: 'No pude armarlo.' })]);
    const { correr, cliente, trace, intencion } = await armarRunner(llm);
    await correr();
    expect(cliente.llamadas).toHaveLength(0);
    expect(intencion.codigos.has('PARAMETRO_INVALIDO')).toBe(true);
    const r = llm.llamadas[1]?.messages.find((m) => m.role === 'tool');
    const res = r?.role === 'tool' ? (r.results[0]?.result as Obj) : {};
    expect(res).toMatchObject({ codigo: 'PARAMETRO_INVALIDO', accion_sugerida: 'Corregí los argumentos según el esquema de la tool.' });
    expect(String(res['mensaje'])).toContain('/cantidad');
    expect(trace.eventos.some((e) => e.evento === 'tool_error' && e['tool'] === 'preparar_cosa')).toBe(true);
  });

  it('argumentos válidos pasan; contexto e idempotency_key reservados no cuentan como inválidos', async () => {
    const herramientas = await Herramientas.desde(new ClienteConFallas(), { capacidades: [] });
    const ref = { intentId: 'int_a', callId: 'c1' };
    const ok = await herramientas.invocar('preparar_cosa', { cantidad: 3, contexto: { x: 1 } }, CTX, ref);
    expect(ok.resultado.ok).toBe(true);
    expect(ok.argsInvalidos).toBeUndefined();
    const extra = await herramientas.invocar('preparar_cosa', { cantidad: 3, otra: true }, CTX, ref);
    expect(extra.resultado.ok).toBe(true); // propiedades extra: el esquema no las prohíbe
  });

  it('si el esquema del servidor no compila, no se bloquea y se avisa una sola vez', async () => {
    const llm = new ScriptedProvider([llamada('leer_roto', { x: 1 }), llamada('leer_roto', { x: 2 }), llamada('report_error', { codigo: 'AGENTE_SIN_RESOLUCION', mensaje: 'Listo.' })]);
    const { correr, cliente, trace } = await armarRunner(llm);
    await correr();
    expect(cliente.llamadas.filter((l) => l.nombre === 'leer_roto')).toHaveLength(2);
    expect(trace.eventos.filter((e) => e.evento === 'validacion_args_omitida')).toHaveLength(1);
  });

  it('no se aplica a Herramientas.confirmar', async () => {
    const cliente = new ClienteConFallas();
    const herramientas = await Herramientas.desde(cliente, { capacidades: [] });
    const r = await herramientas.confirmar('confirmar_cosa', { proposal_id: 'p', confirmation_token: 't', idempotency_key: 'k' }, CTX);
    expect(r.ok).toBe(true);
  });
});

describe('permiso de confirmación en el Confirmador', () => {
  async function armar(permisos: Permisos) {
    const cliente = new ClienteFalso();
    const herramientas = await Herramientas.desde(cliente, { capacidades: [] });
    const store = new ProposalStore(() => AHORA.getTime());
    const trace = nuevoTrace();
    const confirmador = new Confirmador(store, herramientas, trace, { reloj: () => AHORA, permisos });
    const r0 = await cliente.llamar('preparar_cosa', {}, CTX);
    const f = store.guardarPropuesta('preparar_cosa', {}, r0.datos, 'int_a', 'cosas');
    return { cliente, store, trace, confirmador, id: f.id, token: String(r0.datos['confirmation_token']) };
  }

  it('un rol sin permiso recibe PERMISO_DENEGADO, no se llama al servidor y la propuesta sigue abierta', async () => {
    const b = await armar(new Permisos({ porTool: { preparar_cosa: ['gerente'] } }));
    const r = await b.confirmador.confirmar({ proposalId: b.id, tokenSuperficie: b.token }, CTX, 'tr1');
    expect(r).toMatchObject({ ok: false, codigo: 'PERMISO_DENEGADO' });
    expect(b.cliente.llamadas.filter((l) => l.nombre === 'confirmar_cosa')).toHaveLength(0);
    expect(b.store.get(b.id)?.estado).toBe('abierta');
    expect(b.trace.eventos.some((e) => e.evento === 'confirmacion_rechazada' && e['codigo'] === 'PERMISO_DENEGADO')).toBe(true);
    // y con un rol permitido la misma propuesta se confirma
    expect(await b.confirmador.confirmar({ proposalId: b.id, tokenSuperficie: b.token }, { ...CTX, rol: 'gerente' }, 'tr1')).toMatchObject({ ok: true });
  });

  it('sin entradas para la tool, los permisos por defecto dejan confirmar', async () => {
    const b = await armar(new Permisos());
    expect(await b.confirmador.confirmar({ proposalId: b.id, tokenSuperficie: b.token }, CTX, 'tr1')).toMatchObject({ ok: true });
  });

  it('la Sesion le pasa los permisos al Confirmador', async () => {
    const cliente = new ClienteFalso();
    const herramientas = await Herramientas.desde(cliente, { capacidades: [] });
    const orq = new Orquestador({
      router: new Router({ dominios: [{ nombre: 'cosas', descripcion: 'Cosas' }], reglas: [] }),
      agentes: new RegistroAgentes([agenteDePrueba()]),
      llm: new ScriptedProvider([]),
      herramientas,
      trace: nuevoTrace(),
      reloj: () => AHORA,
      permisos: new Permisos({ porTool: { confirmar_cosa: ['gerente'], preparar_cosa: ['operador', 'gerente'] } }),
    });
    const sesion = orq.crearSesion(CTX);
    const [tarjeta] = await sesion.comando({ tool: 'preparar_cosa', args: {} }, 'directo');
    const data = tarjeta?.['data'] as Obj;
    const sobres = await sesion.manejar({ v: '1.0', type: 'ui.action', message_id: 'm1', intent_id: tarjeta?.['intent_id'], action_id: 'confirmar', proposal_id: data['proposal_id'], confirmation: { confirmation_token: data['confirmation_token'] ?? 'cft_secreto_1_0123456789abcdef' } });
    expect(JSON.stringify(sobres)).toContain('No tenés permiso para confirmar');
    expect(cliente.llamadas.filter((l) => l.nombre === 'confirmar_cosa')).toHaveLength(0);
  });
});
