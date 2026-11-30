import { ALT_OG, imagenOg } from '@/lib/servidor/imagenOg';

export const runtime = 'nodejs';
export const alt = ALT_OG;
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

// Se genera en el build (no usa nada del pedido) y se sirve como archivo estatico.
export default function Imagen() {
  return imagenOg();
}
