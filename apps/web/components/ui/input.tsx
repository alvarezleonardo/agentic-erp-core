import type { InputHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

/** Borde de `tenue` (no `trazo`): delimita un control y tiene que superar 3:1 contra el fondo. */
export const claseCampo =
  'block w-full rounded-md border border-tenue bg-transparent px-3 py-2 text-base text-papel placeholder:text-tenue disabled:opacity-60 aria-[invalid=true]:border-rechazo in-[.papel]:border-tinta/70 in-[.papel]:text-tinta';

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(claseCampo, 'min-h-10', className)} {...props} />;
}
