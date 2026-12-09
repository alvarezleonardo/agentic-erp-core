import { useId } from 'react';
import { formatearDecimal, formatearDinero, formatearFecha, formatearFechaHora, formatearMinutos, formatearPorcentaje, formatearVariacion } from '@/lib/genui/formato';
import { quienPuso } from '@/lib/genui/procedencia';
import type { KpiTilesV1Data } from '@/generado/tipos';
import { cn } from '@/lib/utils';
import { Acciones } from './Acciones';
import { Procedencia } from './Procedencia';
import { Tarjeta } from './Tarjeta';
import type { PropsBase } from './tipos';

type Valor = KpiTilesV1Data['kpis'][number]['valor'];

export function formatearValorKpi(v: Valor): string {
  switch (v.tipo) {
    case 'moneda':
      return v.moneda ? formatearDinero({ monto: v.valor, moneda: v.moneda }) : formatearDecimal(v.valor);
    case 'porcentaje':
      return formatearPorcentaje(v.valor);
    case 'minutos':
      return formatearMinutos(v.valor);
    default:
      return formatearDecimal(v.valor);
  }
}

type Juicio = 'favorable' | 'desfavorable' | 'neutral';

/** Si el cambio es bueno depende del indicador (`sentido_favorable`), no de si sube o baja. */
export function juzgar(tendencia: 'sube' | 'baja' | 'estable' | undefined, variacion: string | undefined, sentido: 'mayor_es_mejor' | 'menor_es_mejor' | undefined): { juicio: Juicio; tendencia: 'sube' | 'baja' | 'estable' } {
  const t = tendencia ?? (variacion === undefined || /^-?0+(\.0+)?$/.test(variacion) ? 'estable' : variacion.startsWith('-') ? 'baja' : 'sube');
  if (t === 'estable' || !sentido) return { juicio: 'neutral', tendencia: t };
  const bueno = (t === 'sube') === (sentido === 'mayor_es_mejor');
  return { juicio: bueno ? 'favorable' : 'desfavorable', tendencia: t };
}

const PALABRA_TENDENCIA = { sube: 'Sube', baja: 'Baja', estable: 'Estable' } as const;

export function KpiTiles({ data, acciones, intentId, emitir }: PropsBase<KpiTilesV1Data>) {
  const id = useId();
  const periodo = data.periodo;
  return (
    <Tarjeta
      titulo={data.titulo ?? 'Indicadores'}
      tituloId={`${id}-t`}
      marca={data.titulo && quienPuso('KpiTiles', 1, 'titulo') === 'modelo' ? <Procedencia quien="modelo" palabra="título elegido por el modelo" /> : null}
      data-componente="KpiTiles"
    >
      {periodo ? (
        <p className="datos mb-3 text-sm text-tenue">
          Período: {formatearFecha(periodo.desde)}
          {periodo.hasta !== periodo.desde ? ` al ${formatearFecha(periodo.hasta)}` : ''}
        </p>
      ) : null}
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {data.kpis.map((k) => {
          const { juicio, tendencia } = juzgar(k.tendencia, k.comparacion?.variacion_pct, k.sentido_favorable);
          return (
            <li key={k.id} className="rounded-lg border border-trazo bg-hundido p-4" data-kpi={k.id}>
              <p className="text-sm text-tenue">{k.etiqueta}</p>
              <p className="datos mt-1 text-2xl font-bold tracking-tight whitespace-nowrap text-tinta">{formatearValorKpi(k.valor)}</p>
              {k.comparacion ? (
                <p className={cn('mt-2 text-sm', juicio === 'favorable' && 'text-ok', juicio === 'desfavorable' && 'text-rechazo', juicio === 'neutral' && 'text-tenue')} data-juicio={juicio}>
                  <span className="datos font-semibold">{formatearVariacion(k.comparacion.variacion_pct)}</span>
                  {' · '}
                  {PALABRA_TENDENCIA[tendencia]}
                  {' · '}
                  <span className="font-semibold">{juicio === 'neutral' ? 'Sin juicio' : juicio === 'favorable' ? 'Favorable' : 'Desfavorable'}</span>
                </p>
              ) : null}
              {k.comparacion?.valor_anterior ? (
                <p className="datos mt-1 text-xs text-tenue">
                  Antes: {formatearValorKpi(k.comparacion.valor_anterior)}
                  {k.comparacion.periodo_anterior ? ` (${k.comparacion.periodo_anterior.replace(/\d{4}-\d{2}-\d{2}/g, formatearFecha)})` : ''}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
      <footer className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <Procedencia quien={quienPuso('KpiTiles', 1, 'kpis')} palabra="valores calculados por el servidor" />
        {data.fuente ? (
          <p className="text-xs text-tenue">
            Fuente: {data.fuente.origen}
            {data.fuente.actualizado_en ? ` · actualizado ${formatearFechaHora(data.fuente.actualizado_en)}` : ''}
          </p>
        ) : null}
      </footer>
      <div className="mt-3">
        <Acciones acciones={acciones} intentId={intentId} emitir={emitir} />
      </div>
    </Tarjeta>
  );
}
