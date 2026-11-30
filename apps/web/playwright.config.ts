import { defineConfig, devices } from '@playwright/test';

const PUERTO = Number(process.env['E2E_PUERTO'] ?? 3100);
const URL_BASE = `http://127.0.0.1:${PUERTO}`;

/**
 * Pruebas de punta a punta de la aplicacion en `/`. Levantan la app construida (`next build` + `next start`) y la
 * recorren como una persona. NO forman parte de `npm run check`: se corren con `npm run e2e`.
 * Con `E2E_SIN_BUILD=1` se reutiliza el build existente de `apps/web/.next`.
 */
export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.spec.ts',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: 2,
  retries: 0,
  // En CI se suma el reporte HTML, que el workflow sube como artefacto si algo falla.
  reporter: process.env['CI'] ? [['list'], ['html', { open: 'never' }]] : [['list']],
  use: { baseURL: URL_BASE, ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 }, trace: 'retain-on-failure', locale: 'es-AR', timezoneId: 'America/Argentina/Buenos_Aires' },
  projects: [{ name: 'chromium' }],
  webServer: {
    command: `${process.env['E2E_SIN_BUILD'] === '1' ? '' : 'npm run build && '}npm run start -- -p ${PUERTO} -H 127.0.0.1`,
    url: URL_BASE,
    timeout: 300_000,
    reuseExistingServer: false,
    // Nunca con el modelo real: los e2e corren siempre sobre los guiones. Sin tope de sesiones por IP: todas vienen de 127.0.0.1.
    env: { AGENTIC_WEB_MODO_REAL: '', AGENTIC_WEB_MAX_SESIONES_IP: '10000' },
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
