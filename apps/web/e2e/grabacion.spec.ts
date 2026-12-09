import { mkdir } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { abrir, botonConfirmar, comprobante, tarjeta } from './ayudas';

/**
 * No es una prueba: graba el recorrido "especialista de tesoreria: recomienda, la persona acepta y confirma" para el GIF del README (docs/demo/web.gif).
 * Solo corre con `E2E_GRABACION=<carpeta>`. Las esperas fijas son a proposito: es una grabacion a ritmo humano.
 *
 * Como regenerarlo (desde la raiz del repo, con ffmpeg instalado):
 *   npm run web:build
 *   E2E_GRABACION=/ruta/a/carpeta E2E_SIN_BUILD=1 npm run e2e -w @agentic-erp/web -- e2e/grabacion.spec.ts
 *   # deja <carpeta>/web.webm. Conversion a GIF con paleta propia (ancho 1000, 6 cuadros por segundo, 32 colores, sin dithering):
 *   ffmpeg -i <carpeta>/web.webm -vf "fps=6,scale=1000:-1:flags=lanczos,palettegen=max_colors=32:stats_mode=diff" -y <carpeta>/paleta.png
 *   ffmpeg -i <carpeta>/web.webm -i <carpeta>/paleta.png -lavfi "fps=6,scale=1000:-1:flags=lanczos [x]; [x][1:v] paletteuse=dither=none:diff_mode=rectangle" -y docs/demo/web.gif
 * Se graba en tema claro. El resultado dura unos 25 s y pesa unos 3 MB. Si pasa de unos 5 MB, bajar fps, max_colors o el ancho.
 */
const CARPETA = process.env['E2E_GRABACION'];
test.skip(!CARPETA, 'Definí E2E_GRABACION para grabar el GIF.');

const ANCHO = 1200;
const ALTO = 760;
test.use({ viewport: { width: ANCHO, height: ALTO }, colorScheme: 'light', video: { mode: 'on', size: { width: ANCHO, height: ALTO } } });

const pausa = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

test('grabacion: el especialista de tesoreria recomienda, la persona acepta y confirma', async ({ page }) => {
  test.setTimeout(180_000);
  await abrir(page);
  const panel = page.locator('[data-especialista]');
  await expect(panel.locator('[data-componente="Recommendation"]')).toBeVisible();
  await pausa(3500);

  // 1) El especialista trabajo solo: consejo, motivo y evidencia con su origen. La inflacion trae su fuente.
  const inflacion = panel.locator('[data-evidencia]').filter({ hasText: 'Inflación mensual' });
  await inflacion.scrollIntoViewIfNeeded();
  await inflacion.hover();
  await pausa(4500);

  // 2) La persona acepta con un rol con permiso. Todavia no se escribio nada.
  await panel.getByRole('radio', { name: 'operador' }).check();
  await pausa(1200);
  await panel.getByRole('button', { name: 'Aceptar' }).hover();
  await pausa(900);
  await panel.getByRole('button', { name: 'Aceptar' }).click();

  // 3) La tarjeta de confirmacion, con el importe que calculo el servidor.
  await expect(tarjeta(page)).toBeVisible();
  await expect(comprobante(page).locator('[data-total]')).toContainText('USD 1.314,19');
  await pausa(1500);
  await comprobante(page).locator('[data-total]').hover();
  await pausa(4500);

  // 4) Confirmar: aparece el sello.
  await botonConfirmar(page).hover();
  await pausa(900);
  await botonConfirmar(page).click();
  await expect(page.locator('[data-sello]')).toBeVisible();
  await pausa(3500);
  // Queda hecho: el comprobante lleva el sello de confirmado.
  await page.locator('[data-sello]').scrollIntoViewIfNeeded();
  await pausa(4000);

  const video = page.video();
  await page.close();
  await mkdir(CARPETA!, { recursive: true });
  // saveAs espera a que el video termine de escribirse (path() solo da la ruta, y el archivo puede estar incompleto).
  await video!.saveAs(`${CARPETA}/web.webm`);
});
