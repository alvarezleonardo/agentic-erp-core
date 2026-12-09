import { cn } from '@/lib/utils';

/** Forma gris que ocupa el lugar del contenido que esta por llegar. Decorativa: el estado de carga se anuncia aparte con `role="status"`. */
export function Esqueleto({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn('skeleton', className)} />;
}
