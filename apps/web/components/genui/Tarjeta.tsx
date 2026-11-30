import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Superficie discreta (carbon-2) para todo lo que no es el comprobante. */
export function Tarjeta({ titulo, tituloId, marca, children, className, ...resto }: { titulo?: ReactNode; tituloId?: string; marca?: ReactNode; children: ReactNode; className?: string } & Record<`data-${string}`, string | undefined>) {
  return (
    <section aria-labelledby={titulo ? tituloId : undefined} className={cn('gu-entrada rounded-lg border border-trazo bg-carbon-2 p-4 sm:p-5', className)} {...resto}>
      {titulo ? (
        <header className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-2">
          <h2 id={tituloId} className="font-display text-lg font-semibold text-papel">
            {titulo}
          </h2>
          {marca}
        </header>
      ) : null}
      {children}
    </section>
  );
}
