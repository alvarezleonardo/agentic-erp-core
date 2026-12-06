'use client';

import { useSyncExternalStore } from 'react';

/** Suscripcion a una media query. En el servidor (y antes de hidratar) devuelve `inicial`. */
export function useMedia(consulta: string, inicial: boolean): boolean {
  return useSyncExternalStore(
    (alCambiar) => {
      const m = window.matchMedia(consulta);
      m.addEventListener('change', alCambiar);
      return () => m.removeEventListener('change', alCambiar);
    },
    () => window.matchMedia(consulta).matches,
    () => inicial,
  );
}
