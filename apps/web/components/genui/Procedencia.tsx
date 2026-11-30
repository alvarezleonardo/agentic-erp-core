import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import type { Quien } from '@/lib/genui/procedencia';

const PALABRA: Record<Quien, string> = {
  servidor: 'servidor',
  modelo: 'propuesta del modelo',
  persona: 'escrito por vos',
};

/**
 * Marca de procedencia de un dato. Nunca solo color: cada una lleva su palabra y su forma.
 *   servidor = sello de borde solido     (lo calculo o lo leyo el servidor)
 *   modelo   = borde punteado            (es una propuesta del modelo, no un hecho)
 *   persona  = linea de firma (subrayado) (lo escribio quien usa la pantalla)
 * Sobre papel claro los colores se redefinen solos (clase `.papel`, ver globals.css).
 */
export function Procedencia({ quien, palabra, children, className }: { quien: Quien; palabra?: string; children?: ReactNode; className?: string }) {
  const marca = (
    <span
      data-marca
      className={cn(
        'text-[0.6875rem] leading-none font-semibold tracking-wider uppercase',
        quien === 'servidor' && 'text-servidor',
        quien === 'modelo' && 'text-modelo',
        quien === 'persona' && 'text-persona',
      )}
    >
      {palabra ?? PALABRA[quien]}
    </span>
  );
  return (
    <span
      data-procedencia={quien}
      className={cn(
        'inline-flex flex-wrap items-baseline gap-x-2 gap-y-1 rounded-sm px-1.5 py-1',
        quien === 'servidor' && 'border border-solid border-servidor',
        quien === 'modelo' && 'border border-dashed border-modelo',
        quien === 'persona' && 'border-b-2 border-solid border-persona px-0.5',
        className,
      )}
    >
      {children ? <span>{children}</span> : null}
      {marca}
    </span>
  );
}
