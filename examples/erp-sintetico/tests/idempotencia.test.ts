import { Confirmador, ProposalStore, Trace } from '@agentic-erp/core';
import { llamada, ScriptedProvider } from '@agentic-erp/llm';
import { describe, expect, it } from 'vitest';
import { correrCaso } from '../src/idempotencia.js';
import { contextoDe, crearDespliegue } from '../src/index.js';

describe('ejemplo de idempotencia (modelo guionado)', () => {
  it('doble clic: la segunda confirmación es una repetición y el ERP registra una sola operación', async () => {
    const s = await correrCaso('doble_clic');
    expect(s.resultados.map((r) => r.evento)).toEqual(['aplicada', 'idempotente']);
    expect(s.resultados.every((r) => r.nivel === 'exito')).toBe(true);
    expect([s.llamadasAlServidor, s.movimientosNuevos]).toEqual([1, 1]);
  });

  it('respuesta perdida: el reintento llega después, el servidor repite lo hecho y no queda una operación de más', async () => {
    const s = await correrCaso('respuesta_perdida');
    expect(s.resultados.map((r) => r.evento)).toEqual(['sin_respuesta', 'aplicada']);
    expect(s.resultados[0]?.mensaje).toContain('no se va a duplicar');
    expect(s.resultados[1]).toMatchObject({ nivel: 'exito', servidorRepitio: true });
    // El servidor se llamó dos veces (el reintento llegó), pero el efecto en el ERP es uno.
    expect([s.llamadasAlServidor, s.movimientosNuevos]).toEqual([2, 1]);
  });

  it('dos confirmaciones concurrentes por la misma sesión: la cola las ordena, una aplica y la otra repite', async () => {
    const s = await correrCaso('concurrente');
    expect(s.resultados.map((r) => r.evento)).toEqual(['aplicada', 'idempotente']);
    expect([s.llamadasAlServidor, s.movimientosNuevos]).toEqual([1, 1]);
  });

  it('concurrencia directa sobre el Confirmador (sin la cola de la sesión): el efecto sigue siendo uno', async () => {
    const d = await crearDespliegue({ llm: new ScriptedProvider([llamada('render_ui', {})]) });
    try {
      const ctx = contextoDe('operador');
      const store = new ProposalStore();
      const confirmador = new Confirmador(store, d.herramientas, new Trace(), { reloj: d.reloj });
      const prep = await d.herramientas.invocar('preparar_movimiento_caja', { tipo: 'egreso', concepto: 'Limpieza', importe: '30' }, ctx, { intentId: 'int_idem', callId: 'c1' });
      const salida = prep.resultado.datos;
      store.guardarPropuesta('preparar_movimiento_caja', {}, salida, 'int_idem', 'caja');
      const inicio = d.erp.datos.movimientos.length;
      const sol = { proposalId: String(salida['proposal_id']), tokenSuperficie: String(salida['confirmation_token']) };
      const rs = await Promise.all([confirmador.confirmar(sol, ctx, 'tr1'), confirmador.confirmar(sol, ctx, 'tr1')]);
      expect(d.erp.datos.movimientos.length - inicio).toBe(1);
      // Una gana; la otra puede recibir un rechazo (PROPUESTA_YA_CONFIRMADA) en lugar de la repetición idempotente.
      expect(rs.filter((r) => r.ok)).toHaveLength(1);
      // Con la propuesta ya resuelta, repetir sí devuelve lo mismo sin repetir el efecto.
      expect(await confirmador.confirmar(sol, ctx, 'tr2')).toMatchObject({ ok: true, idempotente: true });
      expect(d.erp.datos.movimientos.length - inicio).toBe(1);
    } finally {
      await d.cerrar();
    }
  });
});
