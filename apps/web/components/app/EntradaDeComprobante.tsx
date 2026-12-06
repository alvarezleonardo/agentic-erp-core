'use client';

import { useReducedMotion } from 'motion/react';
import type { ReactNode } from 'react';
import { BlurFade } from '@/components/ui/blur-fade';

/**
 * Movimiento 1 de 3: el comprobante entra a la mesa con un desenfoque que se aclara y un desplazamiento corto.
 * Con prefers-reduced-motion se dibuja directo, sin animar.
 */
export function EntradaDeComprobante({ children }: { children: ReactNode }) {
  const quieto = useReducedMotion();
  if (quieto) return <>{children}</>;
  return (
    <BlurFade direction="up" offset={14} blur="6px" duration={0.45}>
      {children}
    </BlurFade>
  );
}
