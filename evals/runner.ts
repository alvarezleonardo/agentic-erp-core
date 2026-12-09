import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OpenAiCompatibleProvider, ProveedorConPresupuesto, ProveedorConReintentos, UsoLlm, type LlmProvider } from '@agentic-erp/llm';
import { cargarFrases, correrFrase, desglosar, DIR_EVALS, evaluarUmbrales, generarReporte, MedidorUso, parsearOpcionesEval, resumirLatencia, textoCosto, textoIncumplimiento, type ResultadoFrase } from './lib.js';
import { cargarRondas, correrCasoRonda, desglosarRondas, generarSeccionRondas, resumenRondas, type ResultadoCasoRonda } from './rondas.js';

/**
 * npm run eval                          trayectorias doradas con ScriptedProvider (gratis, determinista, exige 100 %)
 * npm run eval -- --filtro=ven,sto-03   solo esas frases (id o prefijo de área); `ron` o `ron-05` eligen casos de rondas
 * npm run eval:real                     contra un modelo real (variables LLM_* del entorno; respeta LLM_LIMITE_USD)
 *   --umbral=0.9 --umbral-tools=0.9 --umbral-componente=0.9   fracción mínima (0 a 1) de frases, tools y componente correctos
 *   --costo-max-usd=0.5 --latencia-max-ms=20000               tope de costo medido y de p95 por frase
 *   --trayectoria=estricta|superconjunto                      cómo se comparan las tools (por defecto superconjunto)
 * Además de las frases corre los casos de rondas del especialista (evals/rondas.json): offline exigen 100 %; con un modelo real se informan
 * (sin umbral) y los que dependen de un guion que se equivoca a propósito se omiten.
 * Sin umbrales, la corrida real informa pero no falla por aciertos. Con uno incumplido sale con código 1; un flag inválido, con 2.
 */
async function main(): Promise<void> {
  const parseo = parsearOpcionesEval(process.argv.slice(2));
  if (!parseo.ok) {
    console.error(`Error de uso: ${parseo.error}`);
    process.exitCode = 2;
    return;
  }
  const { opciones } = parseo;
  for (const a of parseo.avisos) console.warn(a);

  const filtro = opciones.filtro;
  const frases = cargarFrases().filter((f) => !filtro || filtro.some((x) => f.id === x || f.id.startsWith(`${x}-`)));
  const real = opciones.real;
  let llm: LlmProvider | undefined;
  let medidor: MedidorUso | undefined;
  let medidorRondas: MedidorUso | undefined;
  if (real) {
    // Dos medidores sobre el mismo proveedor: el uso de las frases y el de las rondas se informan por separado.
    const base = new ProveedorConPresupuesto(new ProveedorConReintentos(OpenAiCompatibleProvider.desdeEntorno()), new UsoLlm({ archivo: '.uso-llm.json' }));
    medidor = new MedidorUso(base);
    medidorRondas = new MedidorUso(base);
    llm = medidor;
  }

  const resultados: ResultadoFrase[] = [];
  for (const f of frases) {
    const r = await correrFrase(f, llm, { trayectoria: opciones.trayectoria });
    resultados.push(r);
    console.log(`${r.ok ? 'ok   ' : 'FALLA'} ${r.id.padEnd(8)} ${r.texto}${r.ok ? '' : `\n         ${r.fallas.join('\n         ')}`}`);
  }
  const aciertos = resultados.filter((r) => r.ok).length;
  console.log(`\n${aciertos}/${resultados.length} frases correctas (${((aciertos / Math.max(1, resultados.length)) * 100).toFixed(1)} %).`);

  const d = desglosar(resultados);
  const uso = medidor?.resumen();
  console.log(`Router ${d.router}/${d.total}, plan ${d.plan}/${d.total}, tools ${d.tools}/${d.total}, componente ${d.componente}/${d.total}, costo ${textoCosto(uso)}.`);
  // Con el guion offline los tiempos son de la máquina: no se informan como resultado.
  const latencia = real ? resumirLatencia(resultados.map((r) => r.duracionMs)) : undefined;
  if (real) console.log(`Latencia por frase: ${latencia ? `mediana ${latencia.medianaMs.toFixed(0)} ms, p95 ${latencia.p95Ms.toFixed(0)} ms, máximo ${latencia.maxMs.toFixed(0)} ms` : 'sin frases'}. Comparación de tools: ${opciones.trayectoria}.`);

  const incumplimientos = real ? evaluarUmbrales(opciones, d, uso, latencia ?? null) : [];

  // Casos de rondas del especialista: sección aparte, sin tocar lo de las frases.
  const rondas = cargarRondas().filter((c) => !filtro || filtro.some((x) => c.id === x || c.id.startsWith(`${x}-`)));
  const resultadosRondas: ResultadoCasoRonda[] = [];
  console.log('');
  for (const c of rondas) {
    const r = await correrCasoRonda(c, medidorRondas ? { llm: medidorRondas } : {});
    resultadosRondas.push(r);
    console.log(`${r.omitido ? 'omite' : r.ok ? 'ok   ' : 'FALLA'} ${r.id.padEnd(8)} ${r.descripcion}${r.ok ? '' : `\n         ${r.fallas.join('\n         ')}`}`);
  }
  console.log(`\n${resumenRondas(resultadosRondas)}${medidorRondas ? ` Costo de las rondas ${textoCosto(medidorRondas.resumen())}.` : ''}`);
  const dr = desglosarRondas(resultadosRondas);
  const dir = join(DIR_EVALS, 'reportes');
  mkdirSync(dir, { recursive: true });
  const proveedor = real ? (llm?.nombre ?? 'openai') : 'scripted';
  const trayectoria = real ? opciones.trayectoria : 'estricta';
  const meta = {
    proveedor,
    modelo: real ? ([...(medidor?.modelos ?? [])].join(', ') || process.env['LLM_MODEL'] || proveedor) : proveedor,
    fecha: new Date().toISOString().slice(0, 10),
    trayectoria,
    ...(uso ? { uso } : {}),
    ...(latencia !== undefined ? { latencia } : {}),
    incumplimientos,
  } as const;
  writeFileSync(join(dir, 'ultimo.md'), generarReporte(resultados, meta) + generarSeccionRondas(resultadosRondas, { proveedor }));
  const detalle = real ? resultados : resultados.map(({ duracionMs: _omitido, ...r }) => r);
  writeFileSync(join(dir, 'ultimo.json'), `${JSON.stringify({ ...meta, desglose: d, resultados: detalle, rondas: { proveedor, ...(medidorRondas ? { uso: medidorRondas.resumen() } : {}), desglose: dr, resultados: resultadosRondas } }, null, 2)}\n`);
  console.log(`Reporte: evals/reportes/ultimo.md`);

  if (!real && aciertos !== resultados.length) process.exitCode = 1;
  if (!real && dr.aciertos !== dr.total) process.exitCode = 1;
  if (incumplimientos.length) {
    console.error(`\nUMBRALES INCUMPLIDOS (${incumplimientos.length}):`);
    for (const i of incumplimientos) console.error(`  - ${textoIncumplimiento(i)}`);
    process.exitCode = 1;
  }
}

await main();
