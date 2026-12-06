import { mkdtempSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ScriptedProvider } from '@agentic-erp/llm';
import type { Obj } from '@agentic-erp/mcp-contract';
import { describe, expect, it } from 'vitest';
import { AlmacenSesionesArchivo, AlmacenSesionesMemoria, Herramientas, Orquestador, RegistroAgentes, Router, sinPropuestasVigentes, type AlmacenSesiones, type EstadoSesion, type OpcionesOrquestador } from '../src/index.js';
import { AHORA, CTX, ClienteFalso, agenteDePrueba, nuevoTrace } from './fakes.js';

async function armar(o: Partial<OpcionesOrquestador> = {}, cliente = new ClienteFalso()) {
  const herramientas = await Herramientas.desde(cliente, { capacidades: [] });
  const nuevo = (extra: Partial<OpcionesOrquestador> = {}) =>
    new Orquestador({ router: new Router({ dominios: [{ nombre: 'cosas', descripcion: 'Cosas' }], reglas: [] }), agentes: new RegistroAgentes([agenteDePrueba()]), llm: new ScriptedProvider([]), herramientas, trace: nuevoTrace(), reloj: () => AHORA, ...o, ...extra });
  return { cliente, nuevo, orq: nuevo() };
}

const confirmar = (tarjeta: Obj, token: string, extra: Obj = {}): Obj => ({
  v: '1.0',
  type: 'ui.action',
  message_id: 'm1',
  intent_id: tarjeta['intent_id'],
  action_id: 'confirmar',
  proposal_id: (tarjeta['data'] as Obj)['proposal_id'],
  confirmation: { confirmation_token: token, idempotency_key: 'idk_12345678', ...extra },
});

async function preparar(sesion: ReturnType<Orquestador['crearSesion']>) {
  const [tarjeta] = await sesion.comando({ tool: 'preparar_cosa', args: {} }, 'directo');
  const token = String(((tarjeta as Obj)['data'] as Obj)['confirmation_token']);
  return { tarjeta: tarjeta as Obj, token };
}

const viaJson = (e: EstadoSesion): EstadoSesion => JSON.parse(JSON.stringify(e)) as EstadoSesion;

describe('foto de la sesión: ida y vuelta', () => {
  it('confirma en un orquestador nuevo con el token de la superficie, es idempotente y rechaza un token incorrecto', async () => {
    const a = await armar();
    const s1 = a.orq.crearSesion(CTX);
    const { tarjeta, token } = await preparar(s1);
    const foto = viaJson(s1.exportar());

    const b = await armar({}, a.cliente);
    const s2 = b.orq.retomarSesion(foto, CTX);
    expect(s2.sessionId).toBe(s1.sessionId);
    expect(JSON.stringify(await s2.manejar(confirmar(tarjeta, 'cft_incorrecto_0123456789abcdef')))).toContain('La confirmación no es válida');
    expect(a.cliente.llamadas.filter((l) => l.nombre === 'confirmar_cosa')).toHaveLength(0);

    const ok = await s2.manejar(confirmar(tarjeta, token));
    expect(JSON.stringify(ok)).toContain('Cosa confirmada');
    const llamada = a.cliente.llamadas.find((l) => l.nombre === 'confirmar_cosa')!;
    expect(llamada.args['confirmation_token']).toBe(token);

    const otra = await s2.manejar(confirmar(tarjeta, token));
    expect(JSON.stringify(otra)).toContain('Cosa confirmada');
    expect(a.cliente.llamadas.filter((l) => l.nombre === 'confirmar_cosa')).toHaveLength(1);
  });

  it('la repetición idempotente sigue funcionando en una sesión retomada después de confirmar', async () => {
    const a = await armar();
    const s1 = a.orq.crearSesion(CTX);
    const { tarjeta, token } = await preparar(s1);
    await s1.manejar(confirmar(tarjeta, token));
    const s2 = (await armar({}, a.cliente)).orq.retomarSesion(viaJson(s1.exportar()), CTX);
    expect(s2.store.get(String((tarjeta['data'] as Obj)['proposal_id']))?.confirmadaCon?.resultado).toBeDefined();
    expect(JSON.stringify(await s2.manejar(confirmar(tarjeta, token)))).toContain('Cosa confirmada');
    expect(a.cliente.llamadas.filter((l) => l.nombre === 'confirmar_cosa')).toHaveLength(1);
  });

  it('la foto serializada no contiene el token en ningún lado, solo su hash', async () => {
    const a = await armar();
    const s1 = a.orq.crearSesion(CTX);
    const { token } = await preparar(s1);
    const texto = JSON.stringify(s1.exportar());
    expect(texto).not.toContain(token);
    expect(texto).not.toContain('confirmation_token');
    expect(texto).toContain('token_sha256');
    expect(s1.store.tokensGuardados()).toContain(token);
    expect(a.orq.retomarSesion(viaJson(s1.exportar()), CTX).store.tokensGuardados()).toEqual([]);
  });

  it('el step-up se sigue exigiendo tras retomar', async () => {
    const cliente = new ClienteFalso();
    cliente.stepUp = 'supervisor';
    const a = await armar({}, cliente);
    const s1 = a.orq.crearSesion(CTX);
    const { tarjeta, token } = await preparar(s1);
    const s2 = a.orq.retomarSesion(viaJson(s1.exportar()), CTX);
    const r = await s2.manejar(confirmar(tarjeta, token));
    expect(JSON.stringify(r)).not.toContain('Cosa confirmada');
    expect(cliente.llamadas.filter((l) => l.nombre === 'confirmar_cosa')).toHaveLength(0);
    expect(a.orq.trace.eventos.some((e) => e.evento === 'confirmacion_rechazada' && e['codigo'] === 'STEP_UP_REQUERIDO')).toBe(true);
  });

  it('rechaza otra identidad y una versión desconocida, pero deja cambiar el rol', async () => {
    const a = await armar();
    const s1 = a.orq.crearSesion(CTX);
    await preparar(s1);
    const foto = viaJson(s1.exportar());
    expect(() => a.orq.retomarSesion(foto, { ...CTX, tenant: 'otro' })).toThrow(/otra identidad/);
    expect(() => a.orq.retomarSesion(foto, { ...CTX, usuario: 'beto' })).toThrow(/otra identidad/);
    expect(() => a.orq.retomarSesion({ ...foto, version: 2 } as unknown as EstadoSesion, CTX)).toThrow(/Versión de foto/);
    expect(a.orq.retomarSesion(foto, { ...CTX, rol: 'gerente' }).contexto.rol).toBe('gerente');
  });

  it('la memoria de sesión, cancelar y descartar siguen funcionando tras retomar', async () => {
    const a = await armar();
    const s1 = a.orq.crearSesion(CTX);
    s1.compositor.soportados = { ConfirmationCard: [1] };
    const { tarjeta } = await preparar(s1);
    expect(s1.memoria.ultimas).toHaveLength(1);
    const s2 = a.orq.retomarSesion(viaJson(s1.exportar()), CTX);
    expect(s2.memoria.texto()).toBe(s1.memoria.texto());
    expect(s2.compositor.soportados).toEqual({ ConfirmationCard: [1] });
    const id = String((tarjeta['data'] as Obj)['proposal_id']);
    await s2.manejar({ v: '1.0', type: 'ui.action', message_id: 'm2', intent_id: tarjeta['intent_id'], action_id: 'cancelar' });
    expect(s2.store.get(id)?.estado).toBe('abandonada');

    const s3 = a.orq.retomarSesion(viaJson(s1.exportar()), CTX);
    await s3.manejar({ v: '1.0', type: 'ui.dismissed', message_id: 'm3', intent_id: tarjeta['intent_id'], reason: 'user' });
    expect(s3.store.get(id)?.estado).toBe('abandonada');
  });
});

describe('almacenSesiones en el orquestador', () => {
  it('manejar guarda la foto, texto() y comando() directos también, y retomar la recupera', async () => {
    const almacen = new AlmacenSesionesMemoria();
    const a = await armar({ almacenSesiones: almacen });
    const s = a.orq.crearSesion(CTX);
    await s.comando({ tool: 'preparar_cosa', args: {} }, 'directo');
    const foto = await almacen.cargar(s.sessionId);
    expect(foto?.store.fuentes).toHaveLength(1);
    const r = await a.orq.retomar(s.sessionId, CTX);
    expect(r?.store.get('prop_1')?.estado).toBe('abierta');
    expect(await a.orq.retomar('ses_noexiste', CTX)).toBeUndefined();
  });

  it('guarda una sola vez por mensaje que entra por manejar y también si el manejo lanza', async () => {
    let guardados = 0;
    const almacen: AlmacenSesiones = { guardar: async () => void guardados++, cargar: async () => undefined, borrar: async () => {} };
    const a = await armar({ almacenSesiones: almacen });
    const s = a.orq.crearSesion(CTX);
    await s.manejar({ v: '1.1', type: 'user.input', message_id: 'm1', comando: { tool: 'leer_tabla', args: {} } });
    expect(guardados).toBe(1);

    const b = await armar({ almacenSesiones: almacen, router: { enrutar: async () => { throw new Error('router roto'); } } as unknown as Router });
    const s2 = b.orq.crearSesion(CTX);
    await expect(s2.manejar({ v: '1.0', type: 'user.input', message_id: 'm1', text: 'hola' })).rejects.toThrow('router roto');
    expect(guardados).toBe(2);
  });

  it('un fallo del almacén no rompe la respuesta y queda en la traza', async () => {
    const almacen: AlmacenSesiones = { guardar: async () => { throw new Error('disco lleno'); }, cargar: async () => undefined, borrar: async () => {} };
    const a = await armar({ almacenSesiones: almacen });
    const s = a.orq.crearSesion(CTX);
    const [tarjeta] = await s.comando({ tool: 'preparar_cosa', args: {} }, 'directo');
    expect(tarjeta).toMatchObject({ component: 'ConfirmationCard' });
    expect(a.orq.trace.eventos.some((e) => e.evento === 'sesion_no_guardada' && String(e['mensaje']).includes('disco lleno'))).toBe(true);
  });

  it('sinPropuestasVigentes distingue una foto con propuesta abierta de una vencida', async () => {
    const a = await armar();
    const s = a.orq.crearSesion(CTX);
    await preparar(s);
    const foto = s.exportar();
    expect(sinPropuestasVigentes(foto, AHORA.getTime())).toBe(false);
    expect(sinPropuestasVigentes(foto, AHORA.getTime() + 3_600_000)).toBe(true);
  });
});

describe('AlmacenSesionesArchivo', () => {
  const foto = async (): Promise<EstadoSesion> => (await armar()).orq.crearSesion(CTX).exportar();

  it('guarda, carga, borra, con permisos 0600 y sin archivos temporales', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ses-'));
    const al = new AlmacenSesionesArchivo(join(dir, 'sub'));
    const f = await foto();
    await al.guardar(f.sessionId, f);
    expect(await al.cargar(f.sessionId)).toEqual(f);
    expect(readdirSync(join(dir, 'sub'))).toEqual([`${f.sessionId}.json`]);
    expect(statSync(join(dir, 'sub', `${f.sessionId}.json`)).mode & 0o777).toBe(0o600);
    await al.borrar(f.sessionId);
    expect(await al.cargar(f.sessionId)).toBeUndefined();
    await al.borrar(f.sessionId);
  });

  it('rechaza ids con / o ..', async () => {
    const al = new AlmacenSesionesArchivo(mkdtempSync(join(tmpdir(), 'ses-')));
    const f = await foto();
    for (const id of ['../x', 'a/b', '..', '', 'a.b']) {
      await expect(al.guardar(id, f)).rejects.toThrow(/inválido/);
      await expect(al.cargar(id)).rejects.toThrow(/inválido/);
      await expect(al.borrar(id)).rejects.toThrow(/inválido/);
    }
  });

  it('un archivo corrupto lanza un error claro', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ses-'));
    writeFileSync(join(dir, 'ses_mala.json'), '{no es json');
    await expect(new AlmacenSesionesArchivo(dir).cargar('ses_mala')).rejects.toThrow(/corrupta/);
  });

  it('la memoria guarda copias profundas', async () => {
    const al = new AlmacenSesionesMemoria();
    const f = await foto();
    await al.guardar(f.sessionId, f);
    f.tenant = 'mutado';
    const c = await al.cargar(f.sessionId);
    expect(c?.tenant).toBe(CTX.tenant);
    if (c) c.tenant = 'otra';
    expect((await al.cargar(f.sessionId))?.tenant).toBe(CTX.tenant);
  });
});
