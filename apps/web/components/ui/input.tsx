import type { InputHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

/** Borde de `borde` (>= 3:1 contra la superficie): delimita un control. El foco lo da el anillo global. */
export const claseCampo =
  'block w-full rounded-md border border-borde bg-superficie px-3 py-2 text-base text-tinta shadow-tarjeta placeholder:text-tenue hover:border-tinta/60 disabled:opacity-60 aria-[invalid=true]:border-rechazo';

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(claseCampo, 'min-h-10', className)} {...props} />;
}
