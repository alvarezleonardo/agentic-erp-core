import { describe, expect, it } from 'vitest';
import { crearCatalogoEspecialistas, definirEspecialista, FOCO_POR_DEFECTO, obtenerEspecialista } from '../src/index.js';

describe('definirEspecialista', () => {
  it('arma la definición con la convención de nombres y las variables comunes', () => {
    const e = definirEspecialista({ nombre: 'stock', titulo: 'Stock', consigna: 'Revisá el stock.', focoPorDefecto: 'nada en particular' });
    expect(e).toMatchObject({ nombre: 'stock', titulo: 'Stock', herramientaDeteccion: 'sugerir_recomendaciones_stock', usuario: 'especialista_stock', focoPorDefecto: 'nada en particular' });
    expect([e.plantilla.id, e.plantilla.version]).toEqual(['ronda_stock', 1]);
    expect(e.plantilla.variables.map((v) => v.nombre)).toEqual(['memoria', 'situaciones_permitidas', 'foco']);
    expect(e.plantilla.completar({ memoria: 'M', situaciones_permitidas: 's' }).contexto).toContain('«nada en particular»');
    expect(Object.isFrozen(e)).toBe(true);
  });

  it('usa el foco por defecto y la versión pedida', () => {
    const e = definirEspecialista({ nombre: 'caja', titulo: 'Caja', consigna: 'Revisá la caja.', version: 3 });
    expect(e.focoPorDefecto).toBe(FOCO_POR_DEFECTO);
    expect(e.plantilla.version).toBe(3);
    expect(e.plantilla.completar({ memoria: 'M', situaciones_permitidas: 's' }).contexto).toContain(`«${FOCO_POR_DEFECTO}»`);
  });

  it('rechaza nombres que el almacén o el id de plantilla no admiten', () => {
    const def = (nombre: string) => () => definirEspecialista({ nombre, titulo: 'X', consigna: 'Revisá.' });
    expect(def('')).toThrow(/Nombre de especialista inválido/);
    expect(def('con espacio')).toThrow(/Nombre de especialista inválido/);
    expect(def('../raiz')).toThrow(/Nombre de especialista inválido/);
    expect(def('a'.repeat(65))).toThrow(/Nombre de especialista inválido/);
    expect(def('Tesoreria')).toThrow(/id de plantilla/);
    expect(def('a'.repeat(59))).toThrow(/id de plantilla/);
    expect(def('a'.repeat(58))).not.toThrow();
  });
});

describe('catálogo de especialistas', () => {
  const a = definirEspecialista({ nombre: 'a', titulo: 'A', consigna: 'Revisá A.' });
  const b = definirEspecialista({ nombre: 'b', titulo: 'B', consigna: 'Revisá B.' });

  it('queda congelado, no comparte la lista de origen y se busca por nombre', () => {
    const origen = [a, b];
    const catalogo = crearCatalogoEspecialistas(origen);
    expect(catalogo).toEqual([a, b]);
    expect(Object.isFrozen(catalogo)).toBe(true);
    origen.pop();
    expect(catalogo).toHaveLength(2);
    expect(obtenerEspecialista('b', catalogo)).toBe(b);
  });

  it('falla si hay nombres repetidos', () => {
    expect(() => crearCatalogoEspecialistas([a, b, definirEspecialista({ nombre: 'a', titulo: 'Otra', consigna: 'Revisá.' })])).toThrow(/«a» está repetido/);
  });

  it('un nombre inexistente falla con un error que nombra los que hay', () => {
    expect(() => obtenerEspecialista('x', crearCatalogoEspecialistas([a, b]))).toThrow('No existe el especialista «x». Los del catálogo: a, b.');
    expect(() => obtenerEspecialista('x', [])).toThrow(/\(ninguno\)/);
  });
});
