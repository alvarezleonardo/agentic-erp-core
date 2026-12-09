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

/** La prioridad se dice con palabra, con forma de borde y con color, no solo con color. */
const PRIORIDAD = {
  alta: { palabra: 'Prioridad alta', clase: 'border-solid border-rechazo/50 bg-rechazo-f text-rechazo' },
  media: { palabra: 'Prioridad media', clase: 'border-dashed border-tinta/50 bg-hundido text-tinta' },
  baja: { palabra: 'Prioridad baja', clase: 'border-dotted border-borde bg-hundido text-tenue' },
} as const;

export function Recommendation({ data, acciones, intentId, emitir }: PropsBase<DatosRecommendation>) {
  const id = useId();
  const prioridad = PRIORIDAD[data.prioridad];
  return (
    <Tarjeta
      titulo={data.titulo}
      tituloId={`${id}-t`}
      marca={<span className={cn('rounded-full border px-2.5 py-1 text-[0.6875rem] leading-none font-bold', prioridad.clase)}>{prioridad.palabra}</span>}
      className="@container rounded-xl p-4 shadow-elevada sm:p-6"
      data-componente="Recommendation"
      data-recomendacion={data.recomendacion_id}
      data-prioridad={data.prioridad}
    >
      <p className="-mt-2 mb-4 text-sm text-tenue">
        Especialista: <span className="id font-semibold text-tinta">{data.especialista}</span>
      </p>
      {/* Dos zonas de procedencia: lo que redacto el modelo (ambar, punteado) y lo que calculo el servidor (azul, solido). */}
      <div className="space-y-3">
        <div data-bloque="consejo" className="zona-modelo p-4">
          <h3 className="text-xs font-bold tracking-wide text-modelo uppercase">Consejo</h3>
          <p className="mt-1 text-base font-medium text-tinta">{data.consejo}</p>
          {data.motivo ? (
            <>
              <h3 className="mt-3 text-xs font-bold tracking-wide text-modelo uppercase">Por qué</h3>
              <p className="mt-1 text-base text-tinta" data-motivo>
                {data.motivo}
              </p>
            </>
          ) : null}
          <div className="mt-3">
            <Procedencia quien={quienPuso('Recommendation', 1, 'consejo')} palabra="texto redactado por el modelo, sin cifras" />
          </div>
        </div>
        <div data-bloque="evidencia" className="zona-servidor p-4">
          <h3 className="text-xs font-bold tracking-wide text-servidor uppercase">Evidencia</h3>
          <ul className="mt-2 grid gap-2.5 @xl:grid-cols-2">
            {data.evidencia.map((e, i) => (
              <li key={`${e.etiqueta}-${i}`} className="rounded-md border border-trazo bg-superficie p-3 shadow-tarjeta" data-evidencia>
                <p className="text-sm text-tenue">{e.etiqueta}</p>
                <p className="datos mt-1 text-xl font-bold tracking-tight text-tinta">{formatearValorEvidencia(e.valor)}</p>
                <p className="mt-1.5 text-xs text-tenue" data-fuente>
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
        <p className="mt-4 text-sm text-tinta" data-accion-ofrecida>
          <span className="font-semibold">Se ofrece: </span>
          {data.accion.etiqueta}
          <span className="mt-0.5 block text-tenue">El especialista no ejecutó nada: si aceptás, el servidor la resuelve con tu rol, y lo que escriba lo confirmás vos en el comprobante.</span>
        </p>
      ) : null}
      <div className="mt-4">
        <Acciones acciones={acciones} intentId={intentId} recomendacionId={data.recomendacion_id} emitir={emitir} />
      </div>
    </Tarjeta>
  );
}
