import { describe, expect, it } from 'vitest';
import { correrEjemploRonda } from '../src/ronda.js';

describe('ejemplo de ronda autónoma (modelo guionado)', () => {
  it('con resultado: un componente validado, sin propuestas ni escrituras y toda la traza marcada', async () => {
    const s = await correrEjemploRonda('con_resultado');
    expect(s.resultado).toMatchObject({ estado: 'resultado', pasos: 2 });
    expect(s.resultado.sobres[0]).toMatchObject({ component: 'KpiTiles' });
    expect([s.propuestas, s.escrituras, s.todoMarcado]).toEqual([0, 0, true]);
  });

  it('sin novedades: el resultado no trae sobres', async () => {
    const s = await correrEjemploRonda('sin_novedades');
    expect(s.resultado).toMatchObject({ estado: 'sin_novedades', codigo: 'SIN_NOVEDADES', sobres: [] });
  });

  it('si el modelo pide una escritura, el núcleo la bloquea y no queda nada', async () => {
    const s = await correrEjemploRonda('intenta_escribir');
    expect(s.jsonl).toContain('"motivo":"ronda_solo_lectura"');
    expect(s.jsonl).not.toContain('propuesta_guardada');
    expect([s.propuestas, s.escrituras, s.todoMarcado]).toEqual([0, 0, true]);
  });

  it('la traza es reproducible: ids numerados y relojes de paso fijo', async () => {
    const a = await correrEjemploRonda('con_resultado');
    const b = await correrEjemploRonda('con_resultado');
    expect(a.jsonl).toBe(b.jsonl);
  });
});
