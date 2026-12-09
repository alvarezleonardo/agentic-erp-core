import { describe, expect, it } from 'vitest';
import { ejemplo } from '../src/memoria-especialista.js';

describe('ejemplo de la memoria del especialista', () => {
  it('corre y deja la salida documentada', async () => {
    expect(await ejemplo()).toEqual([
      'preferencia fuera del conjunto aceptada: false',
      'resumen para el contexto: Recomendaciones previas: caja_baja preparar_transferencia_interna 2026-12-01 rechazada. Preferencias: detalle=breve.',
      'rechazada hace menos de 14 días (hoy 2026-12-09): true',
      'rechazada hace menos de 7 días (hoy 2026-12-09): false',
      'después de borrar: no hay foto',
    ]);
  });
});
