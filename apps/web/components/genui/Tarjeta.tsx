import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Tarjeta de la mesa: superficie blanca con borde suave y elevacion minima, para todo lo que no es el comprobante. */
export function Tarjeta({ titulo, tituloId, marca, children, className, ...resto }: { titulo?: ReactNode; tituloId?: string; marca?: ReactNode; children: ReactNode; className?: string } & Record<`data-${string}`, string | undefined>) {
  return (
    <section aria-labelledby={titulo ? tituloId : undefined} className={cn('gu-entrada rounded-lg border border-trazo bg-superficie p-4 shadow-tarjeta sm:p-6', className)} {...resto}>
      {titulo ? (
        <header className="mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <h2 id={tituloId} className="text-lg font-bold tracking-tight text-tinta">
            {titulo}
          </h2>
          {marca}
        </header>
      ) : null}
      {children}
    </section>
  );
}
