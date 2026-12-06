/** Politica de seguridad de contenido de la aplicacion. Se arma por pedido, con un nonce nuevo cada vez. */
export function politicaCsp(nonce: string, desarrollo: boolean): string {
  const directivas = [
    "default-src 'self'",
    // 'strict-dynamic': los scripts que cargan los scripts con nonce heredan la confianza; sin eval en produccion
    // (los validadores de GenUI estan precompilados). 'unsafe-eval' solo en desarrollo: React lo usa para sus trazas.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${desarrollo ? " 'unsafe-eval'" : ''}`,
    // Las hojas de estilo son archivos propios o <style> de Next con nonce. Los atributos `style` (animaciones y
    // medidas calculadas) no admiten nonce: se habilitan solo como atributo, nunca como elemento.
    // En desarrollo el HMR inyecta <style> sin nonce (style-loader): solo ahi se permite inline en elementos.
    desarrollo ? "style-src-elem 'self' 'unsafe-inline'" : `style-src-elem 'self' 'nonce-${nonce}'`,
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    // La unica red que usa la pagina es su propio origen (la API de la demo). El HMR de `next dev` usa websocket.
    `connect-src 'self'${desarrollo ? ' ws: wss:' : ''}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(desarrollo ? [] : ['upgrade-insecure-requests']),
  ];
  return directivas.join('; ');
}

/** Cabeceras que no dependen del pedido; van en todas las rutas desde `next.config.ts`. */
export const CABECERAS_ESTATICAS: readonly { key: string; value: string }[] = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
];
