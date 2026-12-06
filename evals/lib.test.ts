import { describe, expect, it } from 'vitest';
import { llamada, ScriptedProvider } from '@agentic-erp/llm';
import { cargarFrases, correrFrase, desglosar, evaluarUmbrales, generarReporte, MedidorUso, parsearOpcionesEval, percentil, resumirLatencia, textoCosto, textoIncumplimiento, trayectoriaOk, type OpcionesEval, type ResultadoFrase, type UsoCorrida } from './lib.js';

const base = (o: Partial<ResultadoFrase>): ResultadoFrase => ({
  id: 'x-01', texto: 't', ok: true, fallas: [], origen: 'reglas', plan: ['ventas'], tools: [], componente: 'KpiTiles', llamadasAlModelo: 0, duracionMs: 10,
  routerOk: true, planOk: true, toolsOk: true, componenteOk: true, ...o,
});

describe('desglose de evals', () => {
  it('cuenta router, plan, tools y componente por separado', () => {
    const d = desglosar([base({}), base({ ok: false, componenteOk: false }), base({ ok: false, routerOk: false, planOk: false, toolsOk: false })]);
    expect(d).toEqual({ total: 3, aciertos: 1, router: 2, plan: 2, tools: 2, componente: 2 });
  });

  it('caso con plan correcto pero componente incorrecto: baja el componente y no el plan', async () => {
    const f = { ...cargarFrases().find((x) => x.id === 'ven-01')! };
    f.esperado = { ...f.esperado, componente: 'DataTable' };
    const r = await correrFrase(f);
    expect(r.ok).toBe(false);
    expect(r.planOk).toBe(true);
    expect(r.routerOk).toBe(true);
    expect(r.toolsOk).toBe(true);
    expect(r.componenteOk).toBe(false);
    expect(desglosar([r])).toMatchObject({ plan: 1, componente: 0, aciertos: 0 });
  });

  it('una frase dorada acierta en todas las columnas', async () => {
    const r = await correrFrase(cargarFrases()[0]!);
    expect([r.ok, r.routerOk, r.planOk, r.toolsOk, r.componenteOk]).toEqual([true, true, true, true, true]);
  });

  it('el reporte incluye el desglose, modelo, costo y tokens', () => {
    const md = generarReporte([base({}), base({ ok: false, componenteOk: false })], { proveedor: 'p', modelo: 'm', fecha: '2026-01-01', uso: { llamadas: 2, tokensEntrada: 1500, tokensSalida: 300, costoUsd: 0.0123, sinPrecio: false } });
    expect(md).toContain('- Modelo: m');
    expect(md).toContain('- Plan (dominios coinciden): 2/2');
    expect(md).toContain('- Componente correcto: 1/2');
    expect(md).toContain('- Costo de la corrida: USD 0.0123');
    expect(md).toContain('1,500 de entrada, 300 de salida');
  });
});

describe('MedidorUso', () => {
  const resp = (modelo: string) => ({ ...llamada('x', {}), uso: { modelo, tokensEntrada: 100, tokensSalida: 10, costoUsd: 0.5 } });
  const req = { system: '', messages: [], tools: [], toolMode: 'auto' as const, etiqueta: 'test' };

  it('suma tokens y costo de la corrida', async () => {
    const m = new MedidorUso(new ScriptedProvider([resp('a'), resp('a')]), { a: { entrada: 1, salida: 2 } });
    await m.generate(req);
    await m.generate(req);
    expect(m.resumen()).toEqual({ llamadas: 2, tokensEntrada: 200, tokensSalida: 20, costoUsd: 1, sinPrecio: false });
  });

  it('sin precio configurado informa "sin precio" y no inventa costo', async () => {
    const m = new MedidorUso(new ScriptedProvider([resp('desconocido')]), {});
    await m.generate(req);
    const u = m.resumen();
    expect(u.sinPrecio).toBe(true);
    expect(u.costoUsd).toBeNull();
    expect(textoCosto(u)).toBe('sin precio');
  });

  it('un proveedor que no informa uso da costo 0', async () => {
    const m = new MedidorUso(new ScriptedProvider([llamada('x', {})]), {});
    await m.generate(req);
    expect(m.resumen()).toMatchObject({ costoUsd: 0, sinPrecio: false, tokensEntrada: 0 });
    expect(textoCosto(m.resumen())).toBe('USD 0');
  });
});

describe('flags del runner', () => {
  const ok = (...a: string[]) => {
    const r = parsearOpcionesEval(a);
    if (!r.ok) throw new Error(r.error);
    return r;
  };

  it('sin flags corre offline con trayectoria superconjunto y sin umbrales', () => {
    expect(ok().opciones).toEqual({ real: false, trayectoria: 'superconjunto' });
  });

  it('modo real con todos los flags', () => {
    const { opciones, avisos } = ok('--proveedor=openai', '--umbral=0.9', '--umbral-tools=1', '--umbral-componente=0', '--costo-max-usd=0.5', '--latencia-max-ms=20000', '--trayectoria=estricta', '--filtro=ven,sto-03');
    expect(opciones).toEqual({ real: true, trayectoria: 'estricta', umbral: 0.9, umbralTools: 1, umbralComponente: 0, costoMaxUsd: 0.5, latenciaMaxMs: 20000, filtro: ['ven', 'sto-03'] });
    expect(avisos).toEqual([]);
  });

  it('en offline los umbrales se ignoran con aviso y no relajan nada', () => {
    const { opciones, avisos } = ok('--umbral=0.5', '--trayectoria=estricta');
    expect(opciones.real).toBe(false);
    expect(avisos[0]).toContain('--umbral');
    expect(avisos[0]).toContain('100 %');
  });

  it.each([
    ['--umbral=1.5', 'entre 0 y 1'],
    ['--umbral-tools=-0.1', 'entre 0 y 1'],
    ['--umbral-componente=abc', 'no es un número'],
    ['--umbral=', 'no es un número'],
    ['--costo-max-usd=-1', 'negativo'],
    ['--latencia-max-ms=NaN', 'no es un número'],
    ['--latencia-max-ms=Infinity', 'no es un número'],
    ['--trayectoria=laxa', 'estricta o superconjunto'],
    ['--proveedor=otro', 'openai'],
    ['--inventado=1', 'desconocido'],
    ['umbral', 'no reconocido'],
  ])('%s es un error de uso', (flag, texto) => {
    const r = parsearOpcionesEval([flag]);
    expect(r.ok).toBe(false);
    expect(r.ok ? '' : r.error).toContain(texto);
  });
});

describe('latencia y percentiles', () => {
  it('percentil por rango más cercano', () => {
    const v = Array.from({ length: 20 }, (_, i) => (i + 1) * 10);
    expect(percentil(v, 50)).toBe(100);
    expect(percentil(v, 95)).toBe(190);
    expect(percentil(v, 100)).toBe(200);
    expect(percentil([5], 95)).toBe(5);
    expect(percentil([30, 10, 20], 50)).toBe(20);
    expect(percentil([], 50)).toBeNaN();
  });

  it('resumen de latencia y vacío', () => {
    expect(resumirLatencia([40, 10, 30, 20])).toEqual({ medianaMs: 20, p95Ms: 40, maxMs: 40 });
    expect(resumirLatencia([])).toBeNull();
  });

  it('correrFrase mide la duración con el reloj inyectado', async () => {
    let t = 0;
    const r = await correrFrase(cargarFrases()[0]!, undefined, { ahoraMs: () => (t += 7) });
    expect(r.duracionMs).toBe(7);
  });

  it('el reporte offline no muestra latencia como resultado y el real sí', () => {
    const meta = { proveedor: 'p', fecha: '2026-01-01' };
    expect(generarReporte([base({})], meta)).toContain('Latencia por frase: no se informa');
    const real = generarReporte([base({})], { ...meta, trayectoria: 'estricta', latencia: { medianaMs: 1200, p95Ms: 3400, maxMs: 5000 } });
    expect(real).toContain('mediana 1200 ms, p95 3400 ms, máximo 5000 ms');
    expect(real).toContain('Comparación de tools: estricta');
  });
});

describe('modo de trayectoria', () => {
  it('estricta exige la misma lista y orden', () => {
    expect(trayectoriaOk(['a', 'b'], ['a', 'b'], 'estricta')).toBe(true);
    expect(trayectoriaOk(['a', 'b', 'c'], ['a', 'b'], 'estricta')).toBe(false);
    expect(trayectoriaOk(['b', 'a'], ['a', 'b'], 'estricta')).toBe(false);
  });

  it('superconjunto acepta tools de más pero no de menos', () => {
    expect(trayectoriaOk(['x', 'b', 'a'], ['a', 'b'], 'superconjunto')).toBe(true);
    expect(trayectoriaOk(['a'], ['a', 'b'], 'superconjunto')).toBe(false);
  });
});

describe('evaluación de umbrales', () => {
  const o = (x: Partial<OpcionesEval>): OpcionesEval => ({ real: true, trayectoria: 'superconjunto', ...x });
  const d = { total: 10, aciertos: 8, router: 10, plan: 9, tools: 7, componente: 9 };
  const uso = (costoUsd: number | null): UsoCorrida => ({ llamadas: 1, tokensEntrada: 1, tokensSalida: 1, costoUsd, sinPrecio: costoUsd === null });
  const lat = { medianaMs: 100, p95Ms: 900, maxMs: 1000 };

  it('sin umbrales no falla nada', () => {
    expect(evaluarUmbrales(o({}), { ...d, aciertos: 0 }, uso(null), null)).toEqual([]);
  });

  it('umbral de frases: cumple en el borde y falla por debajo', () => {
    expect(evaluarUmbrales(o({ umbral: 0.8 }), d, uso(0), lat)).toEqual([]);
    const f = evaluarUmbrales(o({ umbral: 0.9 }), d, uso(0), lat);
    expect(f).toHaveLength(1);
    expect(textoIncumplimiento(f[0]!)).toBe('frases correctas (--umbral): medido 80.0 % (8/10), exigido al menos 90.0 %');
  });

  it('umbral de tools y de componente se evalúan sobre su columna', () => {
    expect(evaluarUmbrales(o({ umbralTools: 0.8 }), d, uso(0), lat)).toHaveLength(1);
    expect(evaluarUmbrales(o({ umbralComponente: 0.9 }), d, uso(0), lat)).toEqual([]);
    expect(evaluarUmbrales(o({ umbral: 0.8, umbralTools: 0.8, umbralComponente: 1 }), d, uso(0), lat).map((i) => i.umbral)).toEqual([
      'tools correctas (--umbral-tools)',
      'componente correcto (--umbral-componente)',
    ]);
  });

  it('sin frases un umbral positivo falla', () => {
    expect(evaluarUmbrales(o({ umbral: 0.1 }), { total: 0, aciertos: 0, router: 0, plan: 0, tools: 0, componente: 0 }, uso(0), null)).toHaveLength(1);
  });

  it('costo: cumple, supera y no calculable', () => {
    expect(evaluarUmbrales(o({ costoMaxUsd: 0.5 }), d, uso(0.5), lat)).toEqual([]);
    expect(evaluarUmbrales(o({ costoMaxUsd: 0.5 }), d, uso(0.6), lat)[0]!.medido).toContain('0.6000');
    const sin = evaluarUmbrales(o({ costoMaxUsd: 0.5 }), d, uso(null), lat);
    expect(sin[0]!.medido).toContain('no se pudo calcular');
    expect(evaluarUmbrales(o({ costoMaxUsd: 0.5 }), d, undefined, lat)).toHaveLength(1);
  });

  it('latencia: compara el p95', () => {
    expect(evaluarUmbrales(o({ latenciaMaxMs: 900 }), d, uso(0), lat)).toEqual([]);
    expect(evaluarUmbrales(o({ latenciaMaxMs: 899 }), d, uso(0), lat)[0]!.medido).toBe('900 ms');
    expect(evaluarUmbrales(o({ latenciaMaxMs: 1000 }), d, uso(0), null)).toHaveLength(1);
  });

  it('el reporte lista los umbrales incumplidos', () => {
    const md = generarReporte([base({})], { proveedor: 'p', fecha: '2026-01-01', incumplimientos: [{ umbral: 'costo (--costo-max-usd)', medido: 'USD 0.6000', exigido: 'hasta USD 0.5' }] });
    expect(md).toContain('## Umbrales incumplidos');
    expect(md).toContain('costo (--costo-max-usd): medido USD 0.6000, exigido hasta USD 0.5');
  });
});
