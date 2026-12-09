import { useId } from 'react';
import { formatearDecimal, formatearDinero, formatearFecha, formatearFechaHora, formatearPorcentaje } from '@/lib/genui/formato';
import { quienPuso } from '@/lib/genui/procedencia';
import type { RecommendationV1Data } from '@/generado/tipos';
import { cn } from '@/lib/utils';
import { Acciones } from './Acciones';
import { Procedencia } from './Procedencia';
import { Tarjeta } from './Tarjeta';
import type { PropsBase } from './tipos';

export type DatosRecommendation = RecommendationV1Data;
type Valor = RecommendationV1Data['evidencia'][number]['valor'];

export function formatearValorEvidencia(v: Valor): string {
  switch (v.tipo) {
    case 'moneda':
      return v.moneda ? formatearDinero({ monto: v.valor, moneda: v.moneda }) : formatearDecimal(v.valor);
    case 'porcentaje':
      return formatearPorcentaje(v.valor);
    case 'fecha':
      return formatearFecha(v.valor);
    default:
      return formatearDecimal(v.valor);
  }
}

/** La prioridad se dice con palabra y con forma de borde, no solo con color. */
const PRIORIDAD = {
  alta: { palabra: 'Prioridad alta', clase: 'border-solid border-rechazo text-rechazo' },
  media: { palabra: 'Prioridad media', clase: 'border-dashed border-persona text-persona' },
  baja: { palabra: 'Prioridad baja', clase: 'border-dotted border-tenue text-tenue' },
} as const;

export function Recommendation({ data, acciones, intentId, emitir }: PropsBase<DatosRecommendation>) {
  const id = useId();
  const prioridad = PRIORIDAD[data.prioridad];
  return (
    <Tarjeta
      titulo={data.titulo}
      tituloId={`${id}-t`}
      marca={<span className={cn('rounded-sm border px-1.5 py-1 text-[0.6875rem] leading-none font-semibold tracking-wider uppercase', prioridad.clase)}>{prioridad.palabra}</span>}
      data-componente="Recommendation"
      data-recomendacion={data.recomendacion_id}
      data-prioridad={data.prioridad}
    >
      <p className="datos mb-3 text-sm text-tenue">Especialista: {data.especialista}</p>
      <div className="grid gap-4 md:grid-cols-2">
        <div data-bloque="consejo">
          <h3 className="text-sm font-semibold text-tenue">Consejo</h3>
          <p className="mt-1 text-base text-papel">{data.consejo}</p>
          {data.motivo ? (
            <>
              <h3 className="mt-3 text-sm font-semibold text-tenue">Por qué</h3>
              <p className="mt-1 text-base text-papel" data-motivo>
                {data.motivo}
              </p>
            </>
          ) : null}
          <div className="mt-3">
            <Procedencia quien={quienPuso('Recommendation', 1, 'consejo')} palabra="texto redactado por el modelo, sin cifras" />
          </div>
        </div>
        <div data-bloque="evidencia">
          <h3 className="text-sm font-semibold text-tenue">Evidencia</h3>
          <ul className="mt-1 space-y-2">
            {data.evidencia.map((e, i) => (
              <li key={`${e.etiqueta}-${i}`} className="rounded-md border border-trazo bg-carbon p-3" data-evidencia>
                <p className="text-sm text-tenue">{e.etiqueta}</p>
                <p className="datos mt-1 text-lg font-semibold text-papel">{formatearValorEvidencia(e.valor)}</p>
                <p className="mt-1 text-xs text-tenue" data-fuente>
                  Fuente: {e.fuente.origen} · actualizado {formatearFechaHora(e.fuente.actualizado_en)}
                </p>
              </li>
            ))}
          </ul>
          <div className="mt-3">
            <Procedencia quien={quienPuso('Recommendation', 1, 'evidencia')} palabra="cifras del servidor" />
          </div>
        </div>
      </div>
      {data.accion ? (
        <p className="mt-4 text-sm text-papel" data-accion-ofrecida>
          <span className="font-semibold">Se ofrece: </span>
          {data.accion.etiqueta}
          <span className="ml-2 text-tenue">El especialista no ejecutó nada: si aceptás, el servidor la resuelve con tu rol, y lo que escriba lo confirmás vos en el comprobante.</span>
        </p>
      ) : null}
      <div className="mt-3">
        <Acciones acciones={acciones} intentId={intentId} recomendacionId={data.recomendacion_id} emitir={emitir} />
      </div>
    </Tarjeta>
  );
}
