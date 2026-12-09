import { useId } from 'react';
import { formatearTextoDelServidor } from '@/lib/genui/formato';
import { quienPuso } from '@/lib/genui/procedencia';
import type { DetailCardV1Data } from '@/generado/tipos';
import { Acciones } from './Acciones';
import { Procedencia } from './Procedencia';
import { Tarjeta } from './Tarjeta';
import type { PropsBase } from './tipos';

export function DetailCard({ data, acciones, intentId, emitir }: PropsBase<DetailCardV1Data>) {
  const id = useId();
  return (
    <Tarjeta titulo={data.titulo} tituloId={`${id}-t`} data-componente="DetailCard">
      <dl className="grid grid-cols-1 gap-x-6 gap-y-0.5 text-base sm:grid-cols-[max-content_1fr] sm:gap-y-2 [&_dd]:mb-2 sm:[&_dd]:mb-0 [&_dd]:[overflow-wrap:anywhere]">
        {data.campos.map((c, i) => (
          <div key={`${c.etiqueta}-${i}`} className="contents">
            <dt className="text-tenue">{c.etiqueta}</dt>
            <dd className="datos break-words text-tinta">{formatearTextoDelServidor(c.valor)}</dd>
          </div>
        ))}
      </dl>
      <footer className="mt-3">
        <Procedencia quien={quienPuso('DetailCard', 1, 'campos')} palabra="datos del servidor" />
      </footer>
      <div className="mt-3">
        <Acciones acciones={acciones} intentId={intentId} emitir={emitir} />
      </div>
    </Tarjeta>
  );
}
