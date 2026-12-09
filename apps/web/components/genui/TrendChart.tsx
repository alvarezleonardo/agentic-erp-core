import { useId } from 'react';
import { formatearDecimal, formatearFecha } from '@/lib/genui/formato';
import { quienPuso } from '@/lib/genui/procedencia';
import type { TrendChartV1Data } from '@/generado/tipos';
import { Acciones } from './Acciones';
import { Procedencia } from './Procedencia';
import { Tarjeta } from './Tarjeta';
import type { PropsBase } from './tipos';

const W = 640;
const H = 260;
const M = { izq: 16, der: 16, arriba: 16, abajo: 28 };
// Series distinguibles sin depender del color: trazo, patron y marca distintos. Los colores no son los de procedencia.
const ESTILOS = [
  { color: 'var(--color-tinta)', dash: undefined },
  { color: 'var(--color-tenue)', dash: '7 4' },
  { color: 'var(--color-ok)', dash: '2 3' },
  { color: 'var(--color-tinta)', dash: '12 4 2 4' },
  { color: 'var(--color-tenue)', dash: '1 5' },
  { color: 'var(--color-ok)', dash: '10 3' },
] as const;

export class ErrorDeDatos extends Error {}

/** Para la geometria hace falta un numero; las etiquetas que se muestran salen siempre del string original. */
const num = (s: string): number => Number(s);

export function TrendChart({ data, acciones, intentId, emitir }: PropsBase<TrendChartV1Data>) {
  const id = useId();
  for (const s of data.series) if (s.valores.length !== data.x.length) throw new ErrorDeDatos(`La serie ${s.id} tiene ${s.valores.length} valores y el eje x tiene ${data.x.length}.`);
  const barras = data.tipo === 'barras';
  const todos = data.series.flatMap((s) => s.valores.map(num));
  let min = Math.min(...todos);
  let max = Math.max(...todos);
  if (barras) {
    min = Math.min(0, min);
    max = Math.max(0, max);
  }
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const anchoUtil = W - M.izq - M.der;
  const altoUtil = H - M.arriba - M.abajo;
  const n = data.x.length;
  const px = (i: number): number => (barras ? M.izq + ((i + 0.5) / n) * anchoUtil : M.izq + (n === 1 ? anchoUtil / 2 : (i / (n - 1)) * anchoUtil));
  const py = (v: number): number => M.arriba + (1 - (v - min) / (max - min)) * altoUtil;
  const cero = py(Math.max(min, Math.min(0, max)));
  const unidad = data.unidad ?? '';
  const etiquetaEje = (s: string): string => formatearFecha(s);
  const iMedio = Math.floor((n - 1) / 2);

  // Extremos con su valor original (string del servidor) para anclar la escala sin recalcular importes.
  let iMax: [number, number] = [0, 0];
  let iMin: [number, number] = [0, 0];
  data.series.forEach((s, si) => s.valores.forEach((v, i) => {
    if (num(v) > num(data.series[iMax[0]]!.valores[iMax[1]]!)) iMax = [si, i];
    if (num(v) < num(data.series[iMin[0]]!.valores[iMin[1]]!)) iMin = [si, i];
  }));
  const valorMax = data.series[iMax[0]]!.valores[iMax[1]]!;
  const valorMin = data.series[iMin[0]]!.valores[iMin[1]]!;
  const titulo = data.titulo ?? 'Evolución';
  const resumen = `${titulo}. ${data.series.map((s) => s.etiqueta).join(', ')}, ${n} puntos de ${etiquetaEje(data.x[0]!)} a ${etiquetaEje(data.x[n - 1]!)}. Máximo ${unidad} ${formatearDecimal(valorMax)}, mínimo ${unidad} ${formatearDecimal(valorMin)}.`;
  const anchoBarra = Math.max(1, Math.min(24, (anchoUtil / n / data.series.length) * 0.8));

  return (
    <Tarjeta
      titulo={titulo}
      tituloId={`${id}-t`}
      marca={data.titulo && quienPuso('TrendChart', 1, 'titulo') === 'modelo' ? <Procedencia quien="modelo" palabra="título elegido por el modelo" /> : null}
      data-componente="TrendChart"
    >
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={resumen} className="h-auto w-full text-tenue" data-grafico={barras ? 'barras' : 'linea'}>
        {[0, 0.25, 0.5, 0.75, 1].map((t) => (
          <line key={t} x1={M.izq} x2={W - M.der} y1={M.arriba + t * altoUtil} y2={M.arriba + t * altoUtil} stroke="var(--color-trazo)" strokeWidth={1} />
        ))}
        {barras ? <line x1={M.izq} x2={W - M.der} y1={cero} y2={cero} stroke="var(--color-tenue)" strokeWidth={1} /> : null}
        {data.series.map((s, si) => {
          const e = ESTILOS[si % ESTILOS.length]!;
          if (barras) {
            return (
              <g key={s.id} fill={e.color} fillOpacity={si % 2 === 0 ? 1 : 0.55}>
                {s.valores.map((v, i) => {
                  const y = py(num(v));
                  const x = px(i) - (anchoBarra * data.series.length) / 2 + si * anchoBarra;
                  return <rect key={i} x={x} y={Math.min(y, cero)} width={anchoBarra} height={Math.max(1, Math.abs(cero - y))} rx={1} />;
                })}
              </g>
            );
          }
          return (
            <g key={s.id}>
              <polyline fill="none" stroke={e.color} strokeWidth={2} strokeDasharray={e.dash} strokeLinejoin="round" points={s.valores.map((v, i) => `${px(i).toFixed(1)},${py(num(v)).toFixed(1)}`).join(' ')} />
              {n <= 40 ? s.valores.map((v, i) => <circle key={i} cx={px(i)} cy={py(num(v))} r={2.5} fill={e.color} />) : null}
            </g>
          );
        })}
        <g fill="currentColor" fontSize="11" fontFamily="var(--font-sans)">
          <text x={M.izq} y={H - 8} textAnchor="start">{etiquetaEje(data.x[0]!)}</text>
          {n > 2 ? <text x={px(iMedio)} y={H - 8} textAnchor="middle">{etiquetaEje(data.x[iMedio]!)}</text> : null}
          {n > 1 ? <text x={W - M.der} y={H - 8} textAnchor="end">{etiquetaEje(data.x[n - 1]!)}</text> : null}
        </g>
      </svg>
      <p className="datos mt-2 text-sm text-tenue">
        Máximo {unidad} {formatearDecimal(valorMax)} · Mínimo {unidad} {formatearDecimal(valorMin)}
      </p>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label="Series">
        {data.series.map((s, si) => {
          const e = ESTILOS[si % ESTILOS.length]!;
          return (
            <li key={s.id} className="flex items-center gap-2">
              <svg width="28" height="8" aria-hidden="true">
                <line x1="0" x2="28" y1="4" y2="4" stroke={e.color} strokeWidth={barras ? 6 : 2} strokeDasharray={barras ? undefined : e.dash} strokeOpacity={barras && si % 2 === 1 ? 0.55 : 1} />
              </svg>
              {s.etiqueta}
            </li>
          );
        })}
      </ul>
      {/* Equivalente accesible del grafico: los mismos datos, en una tabla. */}
      <details className="mt-3">
        <summary className="flex min-h-11 cursor-pointer items-center transition-colors text-sm font-semibold text-servidor hover:underline">Ver los datos en tabla</summary>
        <div className="mt-2 max-h-72 overflow-auto" role="region" aria-label="Datos del gráfico" tabIndex={0}>
          <table className="w-full min-w-max border-collapse text-left text-sm">
            <caption className="sr-only">{titulo}: valores por punto{unidad ? `, en ${unidad}` : ''}</caption>
            <thead>
              <tr className="border-b border-borde text-tenue">
                <th scope="col" className="px-3 py-1.5 font-semibold">Punto</th>
                {data.series.map((s) => (
                  <th key={s.id} scope="col" className="px-3 py-1.5 text-right font-semibold">{s.etiqueta}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.x.map((x, i) => (
                <tr key={i} className="border-b border-trazo">
                  <th scope="row" className="datos px-3 py-1.5 font-normal">{etiquetaEje(x)}</th>
                  {data.series.map((s) => (
                    <td key={s.id} className="datos px-3 py-1.5 text-right">{formatearDecimal(s.valores[i]!)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <footer className="mt-3">
        <Procedencia quien={quienPuso('TrendChart', 1, 'series')} palabra="datos del servidor" />
      </footer>
      <div className="mt-3">
        <Acciones acciones={acciones} intentId={intentId} emitir={emitir} />
      </div>
    </Tarjeta>
  );
}
