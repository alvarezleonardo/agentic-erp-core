import { cva, type VariantProps } from 'class-variance-authority';
import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

/**
 * Etiqueta: la pastilla de una palabra (prioridad, estado de un paso, garantia). Una sola definicion con variantes;
 * la procedencia tiene la suya (`Procedencia`) porque suma forma y palabra obligatoria.
 */
export const etiquetaVariantes = cva('inline-block rounded-full border px-2.5 py-1 text-micro font-bold whitespace-nowrap', {
  variants: {
    tono: {
      neutra: 'border-borde bg-hundido text-tenue',
      tinta: 'border-tinta/40 bg-hundido text-tinta',
      invertida: 'border-tinta bg-tinta text-superficie',
      ok: 'border-ok/40 bg-ok-f text-ok',
      rechazo: 'border-rechazo/50 bg-rechazo-f text-rechazo',
    },
    estilo: { solido: 'border-solid', punteado: 'border-dashed', puntos: 'border-dotted' },
  },
  defaultVariants: { tono: 'neutra', estilo: 'solido' },
});

export function Etiqueta({ tono, estilo, className, ...props }: HTMLAttributes<HTMLSpanElement> & VariantProps<typeof etiquetaVariantes>) {
  return <span className={cn(etiquetaVariantes({ tono, estilo }), className)} {...props} />;
}
