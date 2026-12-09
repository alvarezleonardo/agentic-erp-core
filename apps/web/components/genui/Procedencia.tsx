import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import type { Quien } from '@/lib/genui/procedencia';

const PALABRA: Record<Quien, string> = {
  servidor: 'servidor',
  modelo: 'propuesta del modelo',
  persona: 'escrito por vos',
};

/**
 * Marca de procedencia de un dato: una pastilla con color, forma y palabra. Nunca solo color.
 *   servidor = relleno azul, punto cuadrado        (lo calculo o lo leyo el servidor)
 *   modelo   = borde punteado ambar, punto hueco   (es una propuesta del modelo, no un hecho)
 *   persona  = relleno verde, punto redondo        (lo escribio quien usa la pantalla)
 * Los colores salen de los tokens de globals.css, asi que cambian solos con el tema.
 */
export function Procedencia({ quien, palabra, children, className }: { quien: Quien; palabra?: string; children?: ReactNode; className?: string }) {
  const marca = (
    <span
      data-marca
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-[0.6875rem] leading-none font-semibold',
        quien === 'servidor' && 'border-servidor/40 bg-servidor-f text-servidor',
        quien === 'modelo' && 'border-dashed border-modelo bg-modelo-f text-modelo',
        quien === 'persona' && 'border-persona/40 bg-persona-f text-persona',
      )}
    >
      <span
        aria-hidden="true"
        className={cn('inline-block size-1.5 shrink-0', quien === 'servidor' && 'rounded-[1px] bg-servidor', quien === 'modelo' && 'rounded-full border border-modelo', quien === 'persona' && 'rounded-full bg-persona')}
      />
      {palabra ?? PALABRA[quien]}
    </span>
  );
  return (
    <span data-procedencia={quien} className={cn('inline-flex flex-wrap items-center gap-x-2.5 gap-y-1', className)}>
      {children ? <span>{children}</span> : null}
      {marca}
    </span>
  );
}
