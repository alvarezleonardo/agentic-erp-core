import type { NextConfig } from 'next';
import { resolve } from 'node:path';
import { CABECERAS_ESTATICAS } from './lib/servidor/csp';

const raiz = resolve(import.meta.dirname, '../..');
const CONTRATOS = ['../../contracts/**/*', '../../packages/mcp-contract/schema/**/*'];

const config: NextConfig = {
  // No generar AGENTS.md en el workspace.
  agentRules: false,
  poweredByHeader: false,
  // Los paquetes del workspace exportan .ts directo: Next debe transpilarlos.
  transpilePackages: ['@agentic-erp/core', '@agentic-erp/llm', '@agentic-erp/mcp-client', '@agentic-erp/mcp-contract'],
  // Raiz del monorepo para el trazado de archivos del build (incluye contracts/ y el schema del contrato).
  outputFileTracingRoot: raiz,
  // evals/frases.json se importa (queda dentro del bundle), asi que no hace falta trazarlo.
  outputFileTracingIncludes: {
    '/api/sesion': CONTRATOS,
    '/api/sesion/[id]/mensaje': CONTRATOS,
    '/api/sesion/[id]/garantias': CONTRATOS,
  },
  // Cabeceras de seguridad fijas, en todas las rutas. La CSP (con nonce por pedido) la pone `proxy.ts`.
  async headers() {
    return [{ source: '/:path*', headers: [...CABECERAS_ESTATICAS] }];
  },
  // Imports estilo NodeNext (`./x.js` que en disco es `./x.ts`): se usa webpack (--webpack) con extensionAlias.
  // Turbopack solo lo resuelve si el tsconfig es NodeNext, lo que choca con moduleResolution bundler.
  webpack(cfg) {
    cfg.resolve.extensionAlias = { ...cfg.resolve.extensionAlias, '.js': ['.ts', '.tsx', '.js'] };
    return cfg;
  },
};

export default config;
