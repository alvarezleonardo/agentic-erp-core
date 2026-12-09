import { formatearDinero } from '@/lib/genui/formato';
import { quienPuso } from '@/lib/genui/procedencia';
import type { StatusToastV1Data } from '@/generado/tipos';
import { cn } from '@/lib/utils';
import { Procedencia } from './Procedencia';
import type { PropsBase } from './tipos';

const NIVELES = {
  info: { palabra: 'Información', borde: 'border-trazo bg-superficie', texto: 'text-tenue' },
  exito: { palabra: 'Listo', borde: 'border-ok/40 bg-ok-f', texto: 'text-ok' },
  aviso: { palabra: 'Aviso', borde: 'border-modelo/40 bg-modelo-f', texto: 'text-modelo' },
  error: { palabra: 'Error', borde: 'border-rechazo/40 bg-rechazo-f', texto: 'text-rechazo' },
} as const;

export function StatusToast({ data }: PropsBase<StatusToastV1Data>) {
  const n = NIVELES[data.nivel];
  return (
    // Un error se anuncia de inmediato (alert); lo demas, con calma (status, aria-live polite).
    <div role={data.nivel === 'error' ? 'alert' : 'status'} aria-live={data.nivel === 'error' ? 'assertive' : 'polite'} data-componente="StatusToast" data-nivel={data.nivel} className={cn('gu-entrada rounded-lg border p-4 shadow-tarjeta', n.borde)}>
      <p className="text-sm">
        <span className={cn('font-semibold', n.texto)}>{n.palabra}</span>
        {data.titulo ? <span className="tracking-tight ml-2 font-semibold text-tinta">{data.titulo}</span> : null}
      </p>
      <p className="mt-1 text-base text-tinta">{data.mensaje}</p>
      {data.monto ? (
        <p className="mt-2">
          <Procedencia quien={quienPuso('StatusToast', 1, 'monto')} palabra="calculado por el servidor">
            <span className="datos text-lg font-bold text-tinta">{formatearDinero(data.monto)}</span>
          </Procedencia>
        </p>
      ) : null}
    </div>
  );
}
