import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

const aqui = import.meta.dirname;

export default defineConfig({
  plugins: [react()],
  resolve: {
    // Los mismos alias que apps/web/tsconfig.json (Next los toma de ahi; vitest no).
    alias: {
      '@/': `${aqui}/`,
      '@ejemplo/erp-sintetico': resolve(aqui, '../../examples/erp-sintetico/src/index.ts'),
      '@evals/': `${resolve(aqui, '../../evals')}/`,
    },
  },
  // Los tests de servidor declaran `// @vitest-environment node`; el resto corre en jsdom.
  test: { environment: 'jsdom', setupFiles: ['tests/setup.ts'], include: ['tests/**/*.test.{ts,tsx}'], testTimeout: 20_000 },
});
