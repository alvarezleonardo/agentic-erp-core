// @vitest-environment node
import { ContractValidator } from '@agentic-erp/core';
import { PIN_SUPERVISOR_DE_PRUEBA, permisosDelEjemplo, ROLES_POR_ESCRITURA } from '@ejemplo/erp-sintetico';
import { afterEach, describe, expect, it } from 'vitest';
import { POST as crearSesionRuta } from '../app/api/sesion/route';
import { GET as garantiasRuta } from '../app/api/sesion/[id]/garantias/route';
import { POST as mensajeRuta } from '../app/api/sesion/[id]/mensaje/route';
import { POST as revisionRuta } from '../app/api/sesion/[id]/revision/route';
import { directorioContratos } from '../lib/servidor/contratos';
import { fechaLegible, INICIADA_POR_SERVIDOR } from '../lib/servidor/parte';
import { MAX_MENSAJES_POR_SESION, registro, reiniciarRegistro } from '../lib/servidor/sesiones';
import type { AccionAviso, LineaNdjson, ParteDelDia, RespuestaCrearSesion, RespuestaGarantias, RespuestaRevision } from '../lib/servidor/tipos';

type Obj = Record<string, unknown>;
type ParteListo = Extract<ParteDelDia, { estado: 'listo' }>;

const validador = new ContractValidator(directorioContratos());
afterEach(async () => {
  await reiniciarRegistro();
});

const ctxDe = (id: string) => ({ params: Promise.resolve({ id }) });
async function nueva(): Promise<RespuestaCrearSesion> {
  const res = await crearSesionRuta(new Request('http://web.test/api/sesion', { method: 'POST' }));
  expect(res.status).toBe(201);
  return (await res.json()) as RespuestaCrearSesion;
}
const listo = (p: ParteDelDia): ParteListo => {
  expect(p.estado).toBe('listo');
  return p as ParteListo;
};
async function lineas(res: Response): Promise<LineaNdjson[]> {
  expect(res.status).toBe(200);
  return (await res.text())
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as LineaNdjson);
}
let n = 0;
/** Lo que manda la pantalla al tocar una accion del parte: la tool y los args tal cual los dio el servidor. */
const comandoDe = (a: AccionAviso): Obj => ({ v: '1.1', type: 'user.input', message_id: `m_${++n}`, text: `${a.etiqueta}: prueba`, comando: { tool: a.tool, args: a.args } });
const enviar = (id: string, rol: string, mensaje: Obj): Promise<Response> => mensajeRuta(new Request('http://web.test/api/sesion/x/mensaje', { method: 'POST', body: JSON.stringify({ rol, mensaje }) }), ctxDe(id));
const sobresDe = (ls: LineaNdjson[]): Obj[] => ls.flatMap((l) => (l.tipo === 'sobre' ? [l.sobre] : []));

describe('revision automatica al abrir la sesion', () => {
  it('corre alertas_del_dia al crear la sesion y devuelve los avisos ya armados por el servidor', async () => {
    const s = await nueva();
    const parte = listo(s.parte);
    expect(parte.fecha).toBe('31/03/2026');
    expect(parte.avisos.length).toBeGreaterThan(10);
    expect(new Set(parte.avisos.map((a) => a.prioridad))).toEqual(new Set(['alta', 'media']));
    for (const a of parte.avisos) {
      expect(a.id).toBeTruthy();
      expect(a.titulo).toBeTruthy();
      expect(a.porQue).toBeTruthy();
      expect(a.area).toBeTruthy();
      expect(a.referencia).toBeTruthy();
    }
    // Son exactamente las alertas del ERP de esa sesion, en su orden.
    const tabla = registro().obtener(s.sesionId)!.despliegue.erp.alertasDelDia();
    expect(parte.avisos.map((a) => a.id)).toEqual(tabla.filas.map((f) => f['alerta_id']));
    expect(parte.avisos.map((a) => a.prioridad)).toEqual(tabla.filas.map((f) => f['prioridad']));
  });

  it('queda en la traza como corrida iniciada sin persona: todos sus eventos llevan iniciada_por servidor y sin modelo', async () => {
    const s = await nueva();
    const parte = listo(s.parte);
    expect(parte.traza.length).toBeGreaterThan(3);
    for (const e of parte.traza) expect(e['iniciada_por']).toBe(INICIADA_POR_SERVIDOR);
    expect(parte.traza.map((e) => e.evento)).toEqual(expect.arrayContaining(['intencion_inicio', 'comando_directo', 'tool_ok']));
    expect(parte.traza.find((e) => e.evento === 'comando_directo')).toMatchObject({ tool: 'alertas_del_dia' });
    expect(parte.traza.find((e) => e.evento === 'intencion_inicio')).toMatchObject({ rol: 'lectura', modo: 'directo' });
    expect(parte.traza.some((e) => e.evento === 'llm_respuesta' || e.evento === 'llm_llamada')).toBe(false);
    // Es la misma traza que se audita: los eventos estan en la del servidor.
    const sw = registro().obtener(s.sesionId)!;
    // (Ademas de la revision, la ronda del especialista tambien corre iniciada por el servidor: se cuentan solo los eventos de la revision.)
    const delParte = new Set(parte.traza.map((e) => e.trace_id));
    expect(sw.traza.eventos.filter((e) => e['iniciada_por'] === INICIADA_POR_SERVIDOR && delParte.has(String(e.trace_id)))).toHaveLength(parte.traza.length);
    // Una corrida de la persona no lleva el campo.
    const l = await lineas(await enviar(s.sesionId, 'operador', { v: '1.0', type: 'user.input', message_id: 'm_x1', text: 'sacá 800 de la caja para pagarle a un flete' }));
    for (const x of l) if (x.tipo === 'traza') expect(x.evento['iniciada_por']).toBeUndefined();
  });

  it('no cuenta como mensaje de la persona, no llama al modelo y no rompe ninguna garantia', async () => {
    const s = await nueva();
    const sw = registro().obtener(s.sesionId)!;
    expect(sw.turnos.total).toBe(0);
    expect(sw.proveedor.llamadas).toBe(0);
    expect(MAX_MENSAJES_POR_SESION - sw.turnos.total).toBe(MAX_MENSAJES_POR_SESION);
    const g = (await (await garantiasRuta(new Request('http://web.test/g'), ctxDe(s.sesionId))).json()) as RespuestaGarantias;
    expect(g.todasOk).toBe(true);
    expect(g.escriturasConfirmadas).toBe(0);
    expect(g.llamadasAlModelo).toBe(0);
    expect(g.turnos).toBe(0);
  });

  it('reintentar la revision vuelve a correrla (otra corrida automatica) sin tocar el cupo', async () => {
    const s = await nueva();
    const res = await revisionRuta(new Request('http://web.test/r', { method: 'POST' }), ctxDe(s.sesionId));
    expect(res.status).toBe(200);
    const { parte } = (await res.json()) as RespuestaRevision;
    expect(listo(parte).avisos.map((a) => a.id)).toEqual(listo(s.parte).avisos.map((a) => a.id));
    expect(listo(parte).traza.every((e) => e['iniciada_por'] === INICIADA_POR_SERVIDOR)).toBe(true);
    expect(registro().obtener(s.sesionId)!.turnos.total).toBe(0);
    const inexistente = await revisionRuta(new Request('http://web.test/r', { method: 'POST' }), ctxDe('no-existe'));
    expect(inexistente.status).toBe(410);
  });

  it('si la lectura falla, el parte dice error y no lanza', async () => {
    const s = await nueva();
    const sw = registro().obtener(s.sesionId)!;
    sw.despliegue.erp.alertasDelDia = () => {
      throw new Error('roto');
    };
    const res = await revisionRuta(new Request('http://web.test/r', { method: 'POST' }), ctxDe(s.sesionId));
    const { parte } = (await res.json()) as RespuestaRevision;
    expect(parte.estado).toBe('error');
  });

  it('la fecha sale formateada DD/MM/YYYY', () => {
    expect(fechaLegible('2026-03-31')).toBe('31/03/2026');
  });
});

describe('recomendaciones por aviso (alerta -> accion)', () => {
  it('cada accion usa una tool que existe, un rol con permiso y args que salen de datos de la alerta', async () => {
    const s = await nueva();
    const sw = registro().obtener(s.sesionId)!;
    const permisos = permisosDelEjemplo();
    const erp = sw.despliegue.erp;
    const ids = {
      proveedores: new Set(erp.datos.proveedores.map((p) => p.id)),
      articulos: new Set(erp.datos.articulos.map((a) => a.id)),
      clientes: new Set(erp.datos.clientes.map((c) => c.id)),
      facturas: new Set(erp.datos.facturasProveedor.map((f) => f.numero)),
    };
    const acciones = listo(s.parte).avisos.flatMap((a) => a.acciones.map((x) => ({ aviso: a, x })));
    expect(acciones.length).toBeGreaterThan(10);
    for (const { aviso, x } of acciones) {
      expect(sw.despliegue.herramientas.existe(x.tool), x.tool).toBe(true);
      expect(permisos.puede(x.tool, x.rol), `${x.tool} como ${x.rol}`).toBe(true);
      if (x.tipo === 'preparar') {
        expect(x.tool.startsWith('preparar_')).toBe(true);
        expect(ROLES_POR_ESCRITURA[x.tool]).toContain(x.rol);
      } else {
        expect(x.tool.startsWith('preparar_') || x.tool.startsWith('confirmar_')).toBe(false);
        expect(x.etiqueta).toBe('Ver el detalle');
      }
      // Los codigos de los args existen en los datos y vienen de la alerta.
      const a = x.args;
      if (typeof a['proveedor_id'] === 'string') expect(ids.proveedores.has(a['proveedor_id'])).toBe(true);
      if (typeof a['cliente_id'] === 'string') {
        expect(ids.clientes.has(a['cliente_id'])).toBe(true);
        expect(aviso.referencia).toContain(a['cliente_id']);
      }
      if (Array.isArray(a['facturas'])) for (const f of a['facturas']) {
        expect(ids.facturas.has(String(f))).toBe(true);
        expect(aviso.referencia).toContain(String(f));
      }
      if (Array.isArray(a['articulo_ids'])) for (const id of a['articulo_ids']) expect(aviso.referencia).toContain(String(id));
      if (Array.isArray(a['items'])) for (const it of a['items'] as Obj[]) {
        expect(ids.articulos.has(String(it['articulo_id']))).toBe(true);
        expect(aviso.referencia).toContain(String(it['articulo_id']));
      }
      for (const k of ['fecha', 'desde', 'hasta']) if (typeof a[k] === 'string') expect(aviso.referencia + aviso.titulo).toContain(String(a[k]));
      // Nunca un importe elegido a mano: los pagos y los cambios de precio los calcula el servidor.
      expect(a['importe']).toBeUndefined();
    }
  });

  it('tabla alerta -> accion: pago, orden de compra y cambio de precio preparan; el resto abre el detalle', async () => {
    const s = await nueva();
    const por = (prefijo: string) => listo(s.parte).avisos.filter((a) => a.id.startsWith(prefijo));
    const tools = (prefijo: string): string[][] => por(prefijo).map((a) => a.acciones.map((x) => x.tool));
    expect(tools('alerta_vencimiento_')).toEqual([['preparar_pago_proveedor'], ['preparar_pago_proveedor'], ['preparar_pago_proveedor'], ['preparar_pago_proveedor']]);
    expect(tools('alerta_stock_bajo_minimo')).toEqual([['preparar_orden_compra', 'preparar_orden_compra']]);
    expect(tools('alerta_margen_').flat().every((t) => t === 'preparar_cambio_precio')).toBe(true);
    expect(tools('alerta_facturas_proveedor_vencidas')).toEqual([['listar_cuentas_a_pagar']]);
    expect(tools('alerta_duplicada_')).toEqual([['estado_cuenta_proveedor']]);
    expect(tools('alerta_limite_')).toEqual([['estado_cuenta_cliente']]);
    expect(tools('alerta_deuda_')).toEqual([['estado_cuenta_cliente'], ['estado_cuenta_cliente']]);
    expect(tools('alerta_deposito_')).toEqual([['conciliar_depositos'], ['conciliar_depositos']]);
    expect(tools('anom_ventas_')).toEqual([['resumen_ventas']]);
    expect(tools('anom_caja_')).toEqual([['estado_caja']]);
    // Todos los avisos tienen alguna accion.
    expect(listo(s.parte).avisos.every((a) => a.acciones.length > 0)).toBe(true);
  });

  it('cada accion corre por el modo directo con su rol: las de leer devuelven datos y las de preparar dejan un comprobante sin escribir nada', async () => {
    const s = await nueva();
    const sw = registro().obtener(s.sesionId)!;
    const antes = sw.despliegue.erp.datos.movimientos.length;
    for (const aviso of listo(s.parte).avisos) {
      for (const x of aviso.acciones) {
        const l = await lineas(await enviar(s.sesionId, x.rol, comandoDe(x)));
        const sobres = sobresDe(l);
        for (const sobre of sobres) expect(validador.validarSobre(sobre), `${aviso.id} ${x.tool}`).toEqual({ ok: true, errores: [] });
        expect(sobres.some((so) => so['component'] === 'ErrorNotice'), `${aviso.id} ${x.tool}`).toBe(false);
        const componentes = sobres.map((so) => so['component']);
        if (x.tipo === 'preparar') {
          expect(componentes, x.tool).toContain('ConfirmationCard');
          const data = sobres.find((so) => so['component'] === 'ConfirmationCard')!['data'] as Obj;
          expect(data['total'] ?? data['lineas']).toBeDefined();
        } else expect(componentes.some((c) => c === 'DataTable' || c === 'DetailCard' || c === 'KpiTiles'), x.tool).toBe(true);
        expect(l.some((y) => y.tipo === 'traza' && y.evento['evento'] === 'comando_directo')).toBe(true);
      }
    }
    expect(sw.despliegue.erp.datos.movimientos.length).toBe(antes);
    expect(sw.proveedor.llamadas).toBe(0);
    const g = (await (await garantiasRuta(new Request('http://web.test/g'), ctxDe(s.sesionId))).json()) as RespuestaGarantias;
    expect(g.todasOk).toBe(true);
    expect(g.escriturasConfirmadas).toBe(0);
  });

  it('el pago recomendado deja un comprobante con el monto calculado por el servidor y se confirma con la credencial del supervisor', async () => {
    const s = await nueva();
    const aviso = listo(s.parte).avisos.find((a) => a.id === 'alerta_vencimiento_fpr_0008')!;
    const accion = aviso.acciones[0]!;
    const l = await lineas(await enviar(s.sesionId, accion.rol, comandoDe(accion)));
    const tarjeta = sobresDe(l).find((so) => so['component'] === 'ConfirmationCard')!;
    const data = tarjeta['data'] as Obj;
    expect(data['total']).toEqual({ monto: '312.50', moneda: 'USD' });
    const confirmacion = { v: '1.1', type: 'ui.action', message_id: `m_${++n}`, intent_id: tarjeta['intent_id'], action_id: 'confirmar', proposal_id: data['proposal_id'], confirmation: { confirmation_token: data['confirmation_token'], idempotency_key: `idk_${n}_parte`, ...(data['step_up'] === 'supervisor' ? { step_up: { usuario: 'supervisor1', pin: PIN_SUPERVISOR_DE_PRUEBA } } : {}) } };
    const l2 = await lineas(await enviar(s.sesionId, accion.rol, confirmacion));
    expect(l2.some((y) => y.tipo === 'traza' && y.evento['evento'] === 'confirmacion_aplicada')).toBe(true);
    const g = (await (await garantiasRuta(new Request('http://web.test/g'), ctxDe(s.sesionId))).json()) as RespuestaGarantias;
    expect(g.escriturasConfirmadas).toBe(1);
    expect(g.todasOk).toBe(true);
  });
});

describe('secretos', () => {
  it('ni el parte, ni la traza que viaja con el, ni lo que ve el modelo llevan token o credencial', async () => {
    const s = await nueva();
    const sw = registro().obtener(s.sesionId)!;
    const crudo = JSON.stringify(s.parte);
    expect(crudo).not.toContain('confirmation_token');
    expect(crudo).not.toContain(PIN_SUPERVISOR_DE_PRUEBA);
    expect(JSON.stringify(sw.proveedor.peticiones)).not.toContain(PIN_SUPERVISOR_DE_PRUEBA);
    expect(sw.trazaEmitida).toContain('"iniciada_por":"servidor"');
    // Tras preparar un comprobante desde el parte, el token tampoco aparece en la traza ni en la que se emitio.
    const accion = listo(s.parte).avisos.flatMap((a) => a.acciones).find((x) => x.tipo === 'preparar')!;
    const l = await lineas(await enviar(s.sesionId, accion.rol, comandoDe(accion)));
    const token = String(((sobresDe(l).find((so) => so['component'] === 'ConfirmationCard') as Obj)['data'] as Obj)['confirmation_token']);
    expect(token.length).toBeGreaterThan(16);
    expect(sw.traza.serializado()).not.toContain(token);
    expect(sw.trazaEmitida).not.toContain(token);
    expect(JSON.stringify(sw.proveedor.peticiones)).not.toContain(token);
  });
});
