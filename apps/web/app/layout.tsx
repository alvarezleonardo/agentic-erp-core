import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

// El nonce de la CSP cambia en cada pedido (ver proxy.ts), asi que las paginas se renderizan por pedido.
export const dynamic = 'force-dynamic';

const TITULO = 'agentic-erp-core: AI agents that propose, people who decide';
const DESCRIPCION_OG = 'Demo of an AI agent over an ERP that only proposes. The server sets the amounts and a person confirms every write.';
const DESCRIPCION = 'Demo of agentic-erp-core: an AI agent over an ERP that only proposes. The server sets the amounts and a person confirms every write.';

// URL absoluta para las imagenes de vista previa: la que da Vercel si esta; en local, localhost. No hay que configurar nada.
const anfitrion = process.env['VERCEL_PROJECT_PRODUCTION_URL'] ?? process.env['VERCEL_URL'];

export const metadata: Metadata = {
  metadataBase: new URL(anfitrion ? `https://${anfitrion}` : 'http://localhost:3000'),
  title: { default: TITULO, template: '%s' },
  description: DESCRIPCION,
  robots: { index: true, follow: true },
  openGraph: { type: 'website', title: TITULO, description: DESCRIPCION_OG, siteName: 'agentic-erp-core' },
  twitter: { card: 'summary_large_image', title: TITULO, description: DESCRIPCION_OG },
};

// Tema claro por defecto; el oscuro llega por prefers-color-scheme a traves de los tokens de globals.css. Tipografia: la del sistema (sin fuentes por red).
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es">
      <body>{children}</body>
    </html>
  );
}
