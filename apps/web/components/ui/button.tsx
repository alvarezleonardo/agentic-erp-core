import { cva, type VariantProps } from 'class-variance-authority';
import type { ButtonHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

/**
 * Las variantes coinciden con el `kind` de las acciones del contrato (primary, secondary, ghost, danger).
 * `decision` es la accion que una persona toma sobre algo que el servidor va a escribir (confirmar): va en el verde de la persona.
 * Estados: hover (relleno), foco (anillo global de globals.css), deshabilitado (apagado, sin sombra) y `aria-busy` (cargando).
 */
export const botonVariantes = cva(
  'inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-md border px-4 py-2 text-sm font-semibold whitespace-nowrap transition-[background-color,box-shadow,transform] duration-150 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none aria-busy:cursor-progress aria-busy:opacity-80',
  {
    variants: {
      variant: {
        primary: 'border-tinta bg-tinta text-superficie shadow-tarjeta hover:bg-tinta/85',
        decision: 'border-persona bg-persona text-superficie shadow-tarjeta hover:bg-persona/85',
        secondary: 'border-borde bg-superficie text-tinta hover:bg-hundido',
        ghost: 'border-transparent bg-transparent text-tinta underline-offset-4 hover:bg-hundido hover:underline',
        danger: 'border-rechazo bg-superficie text-rechazo hover:bg-rechazo-f',
      },
    },
    defaultVariants: { variant: 'secondary' },
  },
);

export type VarianteBoton = NonNullable<VariantProps<typeof botonVariantes>['variant']>;

export function Button({ className, variant, type = 'button', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof botonVariantes>) {
  return <button type={type} className={cn(botonVariantes({ variant }), className)} {...props} />;
}
