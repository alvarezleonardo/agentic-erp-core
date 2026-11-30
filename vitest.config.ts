import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Proyectos: el raiz (Node) y apps/web (jsdom, con su propia config).
    projects: [
      {
        extends: true,
        test: {
          name: 'raiz',
          include: ['packages/*/tests/**/*.test.ts', 'examples/*/tests/**/*.test.ts', 'tests/**/*.test.ts', 'evals/**/*.test.ts'],
          testTimeout: 20_000,
        },
      },
      'apps/web',
    ],
  },
});
