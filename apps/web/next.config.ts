import type { NextConfig } from 'next';
import { resolve } from 'node:path';

const raiz = resolve(import.meta.dirname, '../..');

const config: NextConfig = {
  // No generar AGENTS.md en el workspace.
  agentRules: false,
  // Los paquetes del workspace exportan .ts directo: Next debe transpilarlos.
  transpilePackages: ['@agentic-erp/core', '@agentic-erp/llm', '@agentic-erp/mcp-client', '@agentic-erp/mcp-contract'],
  // Raiz del monorepo para el trazado de archivos del build (incluye contracts/ y el schema del contrato).
  outputFileTracingRoot: raiz,
  outputFileTracingIncludes: {
    '/api/spike': ['../../contracts/**/*', '../../packages/mcp-contract/schema/**/*'],
  },
  // Imports estilo NodeNext (`./x.js` que en disco es `./x.ts`): se usa webpack (--webpack) con extensionAlias.
  // Turbopack solo lo resuelve si el tsconfig es NodeNext, lo que choca con moduleResolution bundler.
  webpack(cfg) {
    cfg.resolve.extensionAlias = { ...cfg.resolve.extensionAlias, '.js': ['.ts', '.tsx', '.js'] };
    return cfg;
  },
};

export default config;
