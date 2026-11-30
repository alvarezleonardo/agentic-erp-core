import { cva, type VariantProps } from 'class-variance-authority';
import type { ButtonHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

/** Las variantes coinciden con el `kind` de las acciones del contrato (primary, secondary, ghost, danger). */
export const botonVariantes = cva(
  'inline-flex min-h-10 items-center justify-center gap-2 rounded-md border px-4 py-2 text-sm font-semibold whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50',
  {
    variants: {
      variant: {
        primary: 'border-papel bg-papel text-tinta hover:bg-papel/90 in-[.papel]:border-tinta in-[.papel]:bg-tinta in-[.papel]:text-papel in-[.papel]:hover:bg-tinta/90',
        secondary: 'border-tenue bg-transparent text-papel hover:bg-trazo in-[.papel]:border-tinta in-[.papel]:text-tinta in-[.papel]:hover:bg-tinta/10',
        ghost: 'border-transparent bg-transparent text-papel underline-offset-4 hover:underline in-[.papel]:text-tinta',
        danger: 'border-rechazo bg-transparent text-rechazo hover:bg-rechazo/15',
      },
    },
    defaultVariants: { variant: 'secondary' },
  },
);

export type VarianteBoton = NonNullable<VariantProps<typeof botonVariantes>['variant']>;

export function Button({ className, variant, type = 'button', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof botonVariantes>) {
  return <button type={type} className={cn(botonVariantes({ variant }), className)} {...props} />;
}
