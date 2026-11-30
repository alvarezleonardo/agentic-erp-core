/** Texto comparable: sin mayúsculas, con espacios colapsados y sin signos de apertura/cierre en los extremos. Lo usan el servidor y la pantalla. */
export const normalizarTexto = (t: string): string =>
  t
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/^[\s¿¡]+/, '')
    .replace(/[\s.!?¡¿,;:]+$/, '');
