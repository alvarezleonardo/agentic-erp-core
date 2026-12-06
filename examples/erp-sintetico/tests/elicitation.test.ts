import { ClienteMcp, type OpcionesClienteMcp } from '@agentic-erp/mcp-client';
import type { Obj } from '@agentic-erp/mcp-contract';
import { describe, expect, it } from 'vitest';
import { PIN_SUPERVISOR_DE_PRUEBA, contextoDe, crearServidorMcp } from '../src/index.js';

type Pedido = { mensaje: string; esquema: Obj };
type Respuesta = Awaited<ReturnType<NonNullable<OpcionesClienteMcp['alPedirDatos']>>>;

const operador = contextoDe('operador');

async function montar(responder?: (p: Pedido) => Respuesta | Promise<Respuesta>) {
  const { servidor, erp } = crearServidorMcp({ autorizadores: { supervisor1: { pin: PIN_SUPERVISOR_DE_PRUEBA, rol: 'supervisor' } } });
  const pedidos: Pedido[] = [];
  const cliente = await ClienteMcp.enMemoria(servidor, responder ? { alPedirDatos: async (p) => (pedidos.push(p), responder(p)) } : {});
  return { cliente, erp, pedidos };
}

/** Un ingreso de caja de 600 pide solo el motivo; un egreso de 600 pide supervisor; uno de 3000, supervisor y motivo. */
async function preparar(cliente: ClienteMcp, tipo: 'ingreso' | 'egreso', importe: string): Promise<Obj> {
  const r = await cliente.llamar('preparar_movimiento_caja', { tipo, concepto: 'Prueba elicitation', importe }, operador);
  expect(r.ok).toBe(true);
  return r.datos;
}

const confirmar = (cliente: ClienteMcp, p: Obj, clave: string, autorizacion?: Obj) =>
  cliente.llamar('confirmar_movimiento_caja', { proposal_id: p['proposal_id'], confirmation_token: p['confirmation_token'], idempotency_key: clave, ...(autorizacion ? { autorizacion } : {}) }, operador);

describe('elicitation del motivo (experimental)', () => {
  it('el cliente acepta: se confirma y el motivo queda en la auditoría del servidor', async () => {
    const { cliente, erp, pedidos } = await montar(() => ({ accion: 'accept', contenido: { motivo: 'Cobro de seña' } }));
    const p = await preparar(cliente, 'ingreso', '600');
    expect(p['step_up']).toBe('motivo');
    const r = await confirmar(cliente, p, 'idk_elic_ok_01');
    expect(r.ok).toBe(true);
    expect(r.datos['estado']).toBe('confirmado');
    expect(pedidos).toHaveLength(1);
    expect(erp.auditoria.at(-1)).toMatchObject({ tool: 'confirmar_movimiento_caja', motivo: 'Cobro de seña' });
    await cliente.cerrar();
  });

  it('el pedido solo tiene la propiedad motivo, nombra la operación y no lleva montos', async () => {
    const { cliente, pedidos } = await montar(() => ({ accion: 'accept', contenido: { motivo: 'Cobro de seña' } }));
    await confirmar(cliente, await preparar(cliente, 'ingreso', '600'), 'idk_elic_esq_01');
    const { mensaje, esquema } = pedidos[0]!;
    expect(Object.keys(esquema['properties'] as Obj)).toEqual(['motivo']);
    expect(esquema['required']).toEqual(['motivo']);
    expect(esquema['properties']).toMatchObject({ motivo: { type: 'string', minLength: 3, maxLength: 200 } });
    expect(mensaje).toContain('movimiento caja');
    expect(mensaje).not.toMatch(/\d/);
    await cliente.cerrar();
  });

  const casos: [string, Respuesta | (() => never)][] = [
    ['rechaza', { accion: 'decline' }],
    ['cancela', { accion: 'cancel' }],
    ['manda un motivo vacío', { accion: 'accept', contenido: { motivo: '' } }],
    ['manda un motivo de más de 200', { accion: 'accept', contenido: { motivo: 'x'.repeat(201) } }],
    ['acepta sin contenido', { accion: 'accept' }],
    [
      'lanza una excepción',
      () => {
        throw new Error('se cayó la pantalla');
      },
    ],
  ];
  for (const [nombre, resp] of casos) {
    it(`si el cliente ${nombre}: STEP_UP_REQUERIDO y la propuesta sigue abierta`, async () => {
      const { cliente, erp, pedidos } = await montar(() => (typeof resp === 'function' ? resp() : resp));
      const p = await preparar(cliente, 'ingreso', '600');
      const r = await confirmar(cliente, p, 'idk_elic_no_01');
      expect(r).toMatchObject({ ok: false, datos: { codigo: 'STEP_UP_REQUERIDO' } });
      expect(pedidos).toHaveLength(1);
      expect(erp.auditoria.some((a) => a.tool === 'confirmar_movimiento_caja')).toBe(false);
      // Después se confirma mandando el motivo en autorizacion.
      const ok = await confirmar(cliente, p, 'idk_elic_no_02', { motivo: 'Cobro de seña' });
      expect(ok.ok).toBe(true);
      await cliente.cerrar();
    });
  }

  it('sin handler el cliente no declara la capacidad y todo queda como antes', async () => {
    const { servidor } = crearServidorMcp();
    const cliente = await ClienteMcp.enMemoria(servidor);
    expect(servidor.getClientCapabilities()?.elicitation).toBeUndefined();
    const p = await preparar(cliente, 'ingreso', '600');
    expect(await confirmar(cliente, p, 'idk_elic_sin_01')).toMatchObject({ ok: false, datos: { codigo: 'STEP_UP_REQUERIDO' } });
    expect((await confirmar(cliente, p, 'idk_elic_sin_02', { motivo: 'Cobro de seña' })).ok).toBe(true);
    await cliente.cerrar();
  });

  it('con handler el cliente declara elicitation en modo formulario', async () => {
    const { servidor } = crearServidorMcp();
    const cliente = await ClienteMcp.enMemoria(servidor, { alPedirDatos: async () => ({ accion: 'cancel' }) });
    expect(servidor.getClientCapabilities()?.elicitation).toEqual({ form: {} });
    await cliente.cerrar();
  });

  it('si falta el supervisor (solo supervisor, o supervisor y motivo) no se pide nada', async () => {
    for (const importe of ['600', '3000']) {
      const { cliente, pedidos } = await montar(() => ({ accion: 'accept', contenido: { motivo: 'Cobro de seña' } }));
      const p = await preparar(cliente, 'egreso', importe);
      expect(await confirmar(cliente, p, `idk_elic_sup_${importe}`)).toMatchObject({ ok: false, datos: { codigo: 'STEP_UP_REQUERIDO' } });
      expect(pedidos).toHaveLength(0);
      await cliente.cerrar();
    }
  });

  it('con el supervisor autorizado y sin motivo, el motivo sí se pide (y nunca usuario ni credencial)', async () => {
    const { cliente, pedidos } = await montar(() => ({ accion: 'accept', contenido: { motivo: 'Pago urgente' } }));
    const p = await preparar(cliente, 'egreso', '3000');
    const r = await confirmar(cliente, p, 'idk_elic_sup_ok_1', { usuario: 'supervisor1', pin: PIN_SUPERVISOR_DE_PRUEBA });
    expect(r.ok).toBe(true);
    expect(pedidos).toHaveLength(1);
    expect(Object.keys(pedidos[0]!.esquema['properties'] as Obj)).toEqual(['motivo']);
    await cliente.cerrar();
  });

  it('una repetición idempotente no vuelve a pedir el motivo', async () => {
    const { cliente, pedidos } = await montar(() => ({ accion: 'accept', contenido: { motivo: 'Cobro de seña' } }));
    const p = await preparar(cliente, 'ingreso', '600');
    const a = await confirmar(cliente, p, 'idk_elic_idem_01');
    const b = await confirmar(cliente, p, 'idk_elic_idem_01');
    expect(a.ok && b.ok).toBe(true);
    expect(b.datos['idempotente']).toBe(true);
    expect(b.datos['resultado']).toEqual(a.datos['resultado']);
    expect(pedidos).toHaveLength(1);
    await cliente.cerrar();
  });

  it('si el motivo viene en autorizacion no se pide', async () => {
    const { cliente, pedidos } = await montar(() => ({ accion: 'accept', contenido: { motivo: 'Otro motivo' } }));
    const r = await confirmar(cliente, await preparar(cliente, 'ingreso', '600'), 'idk_elic_aut_01', { motivo: 'Cobro de seña' });
    expect(r.ok).toBe(true);
    expect(pedidos).toHaveLength(0);
    await cliente.cerrar();
  });

  it('una propuesta que no pide step-up no dispara nada', async () => {
    const { cliente, pedidos } = await montar(() => ({ accion: 'accept', contenido: { motivo: 'x motivo' } }));
    expect((await confirmar(cliente, await preparar(cliente, 'ingreso', '10'), 'idk_elic_none_01')).ok).toBe(true);
    expect(pedidos).toHaveLength(0);
    await cliente.cerrar();
  });
});
