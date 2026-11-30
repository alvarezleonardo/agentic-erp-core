import type { Metadata } from 'next';
import type { ReactNode } from 'react';
// Tipografias empaquetadas (OFL): nada de fuentes por red en runtime.
import '@fontsource/bricolage-grotesque/600.css';
import '@fontsource/atkinson-hyperlegible-next/400.css';
import '@fontsource/atkinson-hyperlegible-next/600.css';
import '@fontsource/atkinson-hyperlegible-mono/400.css';
import '@fontsource/atkinson-hyperlegible-mono/600.css';
import './globals.css';

export const metadata: Metadata = { title: 'agentic-erp-core' };

// Tema oscuro unico: la interfaz es una mesa oscura y el comprobante es la unica superficie clara.
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es" className="dark">
      <body>{children}</body>
    </html>
  );
}
