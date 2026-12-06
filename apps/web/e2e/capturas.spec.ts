import { expect, test, type Page } from '@playwright/test';
import { abrir, abrirCinta, botonConfirmar, cargarAutorizacion, comprobante, leerCredencialesDemo, elegirRecorrido } from './ayudas';

/**
 * No es una prueba: saca las capturas de referencia de la aplicacion. Solo corre con `E2E_CAPTURAS=<carpeta>`.
 *   E2E_CAPTURAS=/ruta/a/carpeta E2E_SIN_BUILD=1 npx playwright test e2e/capturas.spec.ts
 */
const CARPETA = process.env['E2E_CAPTURAS'];
test.skip(!CARPETA, 'Definí E2E_CAPTURAS para sacar capturas.');

const anchos = [
  { nombre: '1440', ancho: 1440, alto: 900 },
  { nombre: '390', ancho: 390, alto: 844 },
];

/**
 * Espera a que las animaciones en curso terminen. Solo las que siguen corriendo: en Chromium sin ventana, la promesa
 * `finished` de una transicion que ya termino puede quedar pendiente si no se dibuja otro cuadro (pasaba a 1440 px,
 * donde no hay un cambio de pestana que fuerce uno) y colgaba la captura hasta el timeout. Tope de 3 s por las dudas.
 */
async function quieta(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await new Promise((r) => requestAnimationFrame(() => r(undefined)));
    const corriendo = document.getAnimations().filter((a) => a.playState === 'running' || a.pending);
    await Promise.race([Promise.all(corriendo.map((a) => a.finished.catch(() => undefined))), new Promise((r) => setTimeout(r, 3000))]);
  });
}

for (const v of anchos) {
  test(`capturas a ${v.nombre} px`, async ({ page }) => {
    const angosto = v.ancho < 1024;
    const ir = async (pestana: 'Conversación' | 'Mesa' | 'Auditoría'): Promise<void> => {
      if (angosto) await page.getByRole('tab', { name: new RegExp(pestana) }).click();
    };
    const sacar = async (nombre: string): Promise<void> => {
      await quieta(page);
      await page.screenshot({ path: `${CARPETA}/${nombre}-${v.nombre}.png` });
    };
    await page.setViewportSize({ width: v.ancho, height: v.alto });

    await abrir(page);
    await sacar('1-inicial');

    // El parte del dia: en pantallas angostas esta en la pestana Mesa.
    await ir('Mesa');
    await expect(page.getByRole('region', { name: 'Parte del día' })).toBeVisible();
    await sacar('1a-parte-del-dia');
    // Tocar una recomendacion: el comprobante de siempre, con el parte plegado arriba.
    await page.getByRole('button', { name: /^Preparar el pago: Vence hoy la factura 0002-00002015/ }).click();
    await expect(comprobante(page)).toBeVisible();
    await sacar('1b-recomendacion-comprobante');
    await ir('Conversación');
    await sacar('1c-conversacion-desde-el-parte');

    await elegirRecorrido(page, 'egreso-con-supervisor');
    await expect(page.locator('[data-guia]')).toBeVisible();
    const { usuario, pin } = await leerCredencialesDemo(page);
    await ir('Mesa');
    await expect(comprobante(page)).toBeVisible();
    await sacar('2-comprobante-step-up');

    await cargarAutorizacion(page, usuario, '0000');
    await botonConfirmar(page).click();
    await expect(page.locator('[data-rechazo]')).toBeVisible();
    await sacar('3-rechazo');

    await page.getByLabel('Credencial del supervisor').fill(pin);
    await botonConfirmar(page).click();
    await expect(page.locator('[data-sello]')).toBeVisible();
    await sacar('4-confirmado');

    await ir('Conversación');
    await elegirRecorrido(page, 'kpis-del-dia');
    await ir('Mesa');
    await expect(page.locator('[data-componente="KpiTiles"]')).toBeVisible();
    await sacar('5-resumen-del-dia');

    if (angosto) await ir('Auditoría');
    else await abrirCinta(page);
    await expect(page.locator('[data-cinta] [data-evento]').first()).toBeVisible();
    await sacar('6-cinta-auditoria');
  });
}
