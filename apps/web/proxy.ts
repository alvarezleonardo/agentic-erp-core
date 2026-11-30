import { NextResponse, type NextRequest } from 'next/server';
import { politicaCsp } from '@/lib/servidor/csp';

/**
 * Content-Security-Policy con nonce por pedido (mecanismo vigente en Next 16: `proxy.ts`). Next lee el nonce de la
 * cabecera del pedido y lo pone en sus scripts y estilos; por eso las paginas se renderizan por pedido (layout dinamico).
 */
export function proxy(req: NextRequest): NextResponse {
  const nonce = btoa(crypto.randomUUID());
  const csp = politicaCsp(nonce, process.env.NODE_ENV === 'development');
  const cabeceras = new Headers(req.headers);
  cabeceras.set('x-nonce', nonce);
  cabeceras.set('Content-Security-Policy', csp);
  const res = NextResponse.next({ request: { headers: cabeceras } });
  res.headers.set('Content-Security-Policy', csp);
  return res;
}

// Todo salvo los archivos estaticos de Next, que no son documentos (las cabeceras estaticas igual los cubren).
export const config = { matcher: ['/((?!_next/static|_next/image).*)'] };
