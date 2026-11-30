import { describe, expect, it } from 'vitest';
import {
  formatearCuentaRegresiva,
  formatearDecimal,
  formatearDinero,
  formatearFecha,
  formatearFechaHora,
  formatearHora,
  formatearMinutos,
  formatearPorcentaje,
  formatearTextoDelServidor,
  formatearVariacion,
} from '../lib/genui/formato';

describe('dinero', () => {
  it('miles con punto y decimales con coma', () => {
    expect(formatearDinero({ monto: '12450.75', moneda: 'USD' })).toBe('USD 12.450,75');
    expect(formatearDinero({ monto: '0.00', moneda: 'ARS' })).toBe('ARS 0,00');
    expect(formatearDinero({ monto: '999.99', moneda: 'USD' })).toBe('USD 999,99');
    expect(formatearDinero({ monto: '1000.00', moneda: 'USD' })).toBe('USD 1.000,00');
  });

  it('negativos con el signo adelante', () => {
    expect(formatearDinero({ monto: '-1234.50', moneda: 'USD' })).toBe('-USD 1.234,50');
    expect(formatearDinero({ monto: '-0.05', moneda: 'USD' })).toBe('-USD 0,05');
  });

  it('strings enormes sin perder precision (Number los rompe)', () => {
    const grande = '12345678901234567890123456.78';
    expect(Number(grande).toFixed(2)).not.toBe(grande); // Number pierde precision; el formato no pasa por ahi
    expect(formatearDinero({ monto: grande, moneda: 'USD' })).toBe('USD 12.345.678.901.234.567.890.123.456,78');
    expect(formatearDinero({ monto: '9007199254740993.01', moneda: 'USD' })).toBe('USD 9.007.199.254.740.993,01');
    expect(formatearDinero({ monto: '-99999999999999999999.99', moneda: 'USD' })).toBe('-USD 99.999.999.999.999.999.999,99');
  });

  it('un valor que no es decimal vuelve tal cual', () => {
    expect(formatearDecimal('n/d')).toBe('n/d');
    expect(formatearDecimal('1e21')).toBe('1e21');
  });
});

describe('numeros, porcentajes y variaciones', () => {
  it('conserva los decimales tal como llegan', () => {
    expect(formatearDecimal('1163')).toBe('1.163');
    expect(formatearDecimal('44.8')).toBe('44,8');
    expect(formatearDecimal('-0.001')).toBe('-0,001');
    expect(formatearDecimal(209)).toBe('209');
    expect(formatearPorcentaje('34.4')).toBe('34,4%');
    expect(formatearMinutos('95')).toBe('95 min');
  });

  it('la variacion lleva signo explicito salvo el cero', () => {
    expect(formatearVariacion('3.2')).toBe('+3,2%');
    expect(formatearVariacion('-1.9')).toBe('-1,9%');
    expect(formatearVariacion('0.0')).toBe('0,0%');
  });
});

describe('fechas', () => {
  it('DD/MM/YYYY', () => {
    expect(formatearFecha('2026-03-31')).toBe('31/03/2026');
    expect(formatearFecha('no es fecha')).toBe('no es fecha');
  });

  it('un instante se muestra en hora de Buenos Aires, igual en cualquier maquina', () => {
    expect(formatearFechaHora('2026-03-31T12:10:00.000Z')).toBe('31/03/2026 09:10');
    expect(formatearHora('2026-03-31T12:10:00.000Z')).toBe('09:10');
    expect(formatearFechaHora('2026-01-01T02:30:00.000Z')).toBe('31/12/2025 23:30');
  });

  it('cuenta regresiva m:ss', () => {
    expect(formatearCuentaRegresiva(598_000)).toBe('9:58');
    expect(formatearCuentaRegresiva(59_001)).toBe('1:00');
    expect(formatearCuentaRegresiva(-5)).toBe('0:00');
  });
});

describe('texto libre del servidor', () => {
  it('reconoce importes y fechas; lo demas queda igual', () => {
    expect(formatearTextoDelServidor('89.00 USD')).toBe('USD 89,00');
    expect(formatearTextoDelServidor('2026-03-31')).toBe('31/03/2026');
    expect(formatearTextoDelServidor('Bajo el mínimo')).toBe('Bajo el mínimo');
    expect(formatearTextoDelServidor('0001-00001234')).toBe('0001-00001234');
  });
});
