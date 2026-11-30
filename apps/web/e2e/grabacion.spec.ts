import { mkdir } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { abrirCinta, botonConfirmar, comprobante } from './ayudas';

/**
 * No es una prueba: graba el recorrido "egreso de caja que pide supervisor" para el GIF del README (docs/demo/web.gif).
 * Solo corre con `E2E_GRABACION=<carpeta>`. Las esperas fijas son a proposito: es una grabacion a ritmo humano.
 *
 * Como regenerarlo (desde la raiz del repo, con ffmpeg instalado):
 *   npm run web:build
 *   E2E_GRABACION=/ruta/a/carpeta E2E_SIN_BUILD=1 npm run e2e -w @agentic-erp/web -- e2e/grabacion.spec.ts
 *   # deja <carpeta>/web.webm. Conversion a GIF con paleta propia (ancho 1200, 6 cuadros por segundo):
 *   ffmpeg -i <carpeta>/web.webm -vf "fps=6,scale=1200:-1:flags=lanczos,palettegen=max_colors=48:stats_mode=diff" -y <carpeta>/paleta.png
 *   ffmpeg -i <carpeta>/web.webm -i <carpeta>/paleta.png -lavfi "fps=6,scale=1200:-1:flags=lanczos [x]; [x][1:v] paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle" -y docs/demo/web.gif
 * Si el GIF pasa de unos 5 MB, bajar fps, max_colors o el ancho.
 */
const CARPETA = process.env['E2E_GRABACION'];
test.skip(!CARPETA, 'Definí E2E_GRABACION para grabar el GIF.');

const ANCHO = 1200;
const ALTO = 760;
test.use({ viewport: { width: ANCHO, height: ALTO }, video: { mode: 'on', size: { width: ANCHO, height: ALTO } } });

const pausa = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

test('grabacion: egreso de caja que pide supervisor', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/');
  await expect(page.locator('[data-recorrido="egreso-con-supervisor"]')).toBeEnabled();
  await pausa(2500);

  // 1) El recorrido guiado: manda la frase "sacá 800 de la caja para pagarle a un flete" y deja a la vista la guia con los
  // datos de demo del supervisor (sin el recorrido la pantalla no tiene de donde mostrar la credencial).
  await page.locator('[data-recorrido="egreso-con-supervisor"]').click();
  await pausa(2500);

  // 2) El comprobante, con el total marcado como calculado por el servidor.
  await expect(comprobante(page)).toBeVisible();
  await pausa(1500);
  await comprobante(page).locator('[data-total]').hover();
  await pausa(4000);

  // 3) La credencial del supervisor: se muestran los datos de demo y se cargan.
  await page.getByRole('button', { name: 'Mostrar credenciales de demo' }).click();
  await pausa(2500);
  const dd = page.locator('[data-credenciales-demo] dd');
  const usuario = ((await dd.nth(0).textContent()) ?? '').trim();
  const pin = ((await dd.nth(1).textContent()) ?? '').trim();
  await page.getByLabel('Usuario del supervisor').click();
  await page.getByLabel('Usuario del supervisor').pressSequentially(usuario, { delay: 90 });
  await page.getByLabel('Credencial del supervisor').click();
  await page.getByLabel('Credencial del supervisor').pressSequentially(pin, { delay: 120 });
  await pausa(1800);

  // 4) Confirmar: aparece el sello.
  await botonConfirmar(page).hover();
  await pausa(900);
  await botonConfirmar(page).click();
  await expect(page.locator('[data-sello]')).toBeVisible();
  await pausa(4000);

  // 5) Las garantias, verificadas en la cinta de auditoria.
  await abrirCinta(page);
  await expect(page.locator('[data-cinta] [data-garantias]')).toHaveAttribute('data-todas-ok', 'true');
  await page.locator('[data-cinta] [data-garantias]').scrollIntoViewIfNeeded();
  await pausa(6000);

  const video = page.video();
  await page.close();
  await mkdir(CARPETA!, { recursive: true });
  // saveAs espera a que el video termine de escribirse (path() solo da la ruta, y el archivo puede estar incompleto).
  await video!.saveAs(`${CARPETA}/web.webm`);
});
