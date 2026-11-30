'use client';

import { motion, useReducedMotion } from 'motion/react';

/**
 * Movimiento 3 de 3: el sello "Confirmado" cae sobre el comprobante cuando el servidor aplico la confirmacion.
 * Es decorativo para lectores de pantalla: el estado ya se anuncia en el texto de la tarjeta.
 */
export function Sello() {
  const quieto = useReducedMotion();
  return (
    <motion.span
      data-sello
      aria-hidden="true"
      initial={quieto ? false : { opacity: 0, scale: 1.7, rotate: -14 }}
      animate={{ opacity: 1, scale: 1, rotate: -5 }}
      transition={{ duration: quieto ? 0 : 0.26, ease: [0.2, 0.9, 0.3, 1] }}
      className="datos mt-4 inline-block rounded-sm border-2 border-ok px-3 py-1 text-lg font-semibold tracking-widest text-ok uppercase"
    >
      Confirmado
    </motion.span>
  );
}
