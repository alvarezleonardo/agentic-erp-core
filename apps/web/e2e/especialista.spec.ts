import { expect, test, type Page } from '@playwright/test';
import { abrir, abrirCinta, avisos, botonConfirmar, cinta, comprobante, sinScrollHorizontal, tarjeta } from './ayudas';

const panel = (page: Page) => page.locator('[data-especialista]');
const memoria = (page: Page) => page.locator('[data-especialista] [data-memoria]');

test.describe('especialista de tesoreria', () => {
  test('al abrir hay una recomendacion de un especialista que trabajo solo: con evidencia, inflacion con su origen y sin ejecutar nada', async ({ page }) => {
    await abrir(page);
    await expect(panel(page)).toBeVisible();
    await expect(panel(page).getByRole('heading', { name: 'Especialista de tesorería', level: 2 })).toBeVisible();
    await expect(panel(page)).toContainText('por su cuenta al abrir la sesión');
    await expect(panel(page)).toContainText('No ejecutó nada');
    await expect(panel(page)).toContainText('el modelo es un guion');
    const tarjeta = panel(page).locator('[data-componente="Recommendation"]');
    await expect(tarjeta).toBeVisible();
    await expect(tarjeta.locator('[data-bloque="consejo"]')).toContainText('Conviene reforzar la cuenta de pagos');
    await expect(tarjeta.locator('[data-evidencia]')).toHaveCount(4);
    await expect(tarjeta.locator('[data-evidencia]').filter({ hasText: 'Faltante' })).toContainText('1.314,19');
    const inflacion = tarjeta.locator('[data-evidencia]').filter({ hasText: 'Inflación mensual' });
    await expect(inflacion).toContainText('2,2%');
    await expect(inflacion.locator('[data-fuente]')).toContainText('Banco Central de la República Argentina');
    await expect(tarjeta).not.toContainText('todavía no ejecuta nada');
    // No contó como mensaje: la conversacion sigue vacia, y la ronda quedo en la cinta como corrida del servidor.
    await expect(page.locator('[data-turno]')).toHaveCount(0);
    await abrirCinta(page);
    await expect(cinta(page).locator('[data-evento="recomendacion_emitida"]')).toHaveCount(1);
    expect(await cinta(page).locator('[data-automatico]').count()).toBe(await cinta(page).locator('[data-evento]').count());
  });

  test('descartar la retira y la deja en la memoria; revisar de nuevo no la repite y la pantalla dice por que', async ({ page }) => {
    await abrir(page);
    await panel(page).getByRole('button', { name: 'Descartar' }).click();
    await expect(panel(page).locator('[data-componente="Recommendation"]')).toHaveCount(0);
    await expect(panel(page).locator('[data-especialista-sin-recomendacion]')).toContainText('Descartaste la recomendación');
    await memoria(page).locator('summary').click();
    await expect(memoria(page).locator('[data-recuerdo="pagos_sin_cobertura"]')).toContainText('Descartada');

    await panel(page).getByRole('button', { name: 'Revisar de nuevo' }).click();
    await expect(panel(page).locator('[data-silenciadas]')).toContainText('Silenciada por un rechazo reciente');
    await expect(panel(page).locator('[data-silenciadas]')).toContainText('Pagos sin cobertura');
    const tarjeta = panel(page).locator('[data-componente="Recommendation"]');
    await expect(tarjeta).toBeVisible();
    await expect(tarjeta).toContainText('Conviene revisar con el banco por qué el depósito acreditado no coincide');
    await expect(panel(page).locator('[data-rondas]')).toContainText('2');
  });

  test('aceptar con un rol con permiso muestra la tarjeta de confirmacion de la transferencia; confirmarla la hace una persona y no antes', async ({ page }) => {
    await abrir(page);
    await panel(page).getByRole('radio', { name: 'operador' }).check();
    await panel(page).getByRole('button', { name: 'Aceptar' }).click();
    await expect(tarjeta(page)).toBeVisible();
    await expect(page.locator('[data-turno="1"]')).toContainText('Aceptar la recomendación del especialista de tesorería');
    await expect(page.locator('[data-turno="1"] [data-procedencia="persona"]')).toContainText('vos como operador');
    await expect(page.locator('[data-turno="1"]')).toContainText('desde la recomendación del especialista');
    // El importe lo calculo el servidor (el faltante); no pide supervisor y todavia no se escribio nada.
    await expect(comprobante(page).locator('[data-total]')).toContainText('USD 1.314,19');
    await expect(comprobante(page)).toContainText('Banco Galicia CA USD 5678');
    await expect(comprobante(page)).toContainText('Banco Nación CC 1234');
    await expect(page.locator('[data-resumen-garantias]')).toContainText('escrituras confirmadas: 0');
    await expect(panel(page).locator('[data-componente="Recommendation"]')).toHaveCount(0);
    await expect(panel(page).locator('[data-especialista-sin-recomendacion]')).toContainText('Aceptaste la recomendación');

    await expect(botonConfirmar(page)).toBeEnabled();
    await botonConfirmar(page).click();
    await expect(page.locator('[data-sello]')).toBeVisible();
    await expect(tarjeta(page)).toHaveAttribute('data-estado', 'confirmada');
    await expect(avisos(page).locator('[data-componente="StatusToast"][data-nivel="exito"]')).toBeVisible();
    await expect(page.locator('[data-resumen-garantias]')).toContainText('escrituras confirmadas: 1');
  });

  test('aceptar con un rol sin permiso avisa y la tarjeta sigue ahi', async ({ page }) => {
    await abrir(page);
    await panel(page).getByRole('radio', { name: 'lectura' }).check();
    await panel(page).getByRole('button', { name: 'Aceptar' }).click();
    await expect(panel(page).getByText('No tenés permiso para esa operación')).toBeVisible();
    await expect(tarjeta(page)).toHaveCount(0);
    await expect(panel(page).locator('[data-componente="Recommendation"]')).toBeVisible();
  });

  test('aceptar la lectura de otra situacion muestra la conciliacion en la mesa', async ({ page }) => {
    await abrir(page);
    await panel(page).getByRole('button', { name: 'Descartar' }).click();
    await panel(page).getByRole('button', { name: 'Revisar de nuevo' }).click();
    await expect(panel(page).locator('[data-componente="Recommendation"]')).toContainText('Conviene revisar con el banco');
    await panel(page).getByRole('radio', { name: 'gerente' }).check();
    await panel(page).getByRole('button', { name: 'Aceptar' }).click();
    await expect(page.locator('[data-componente="DataTable"]')).toBeVisible();
    await expect(page.locator('[data-turno="2"] [data-procedencia="persona"]')).toContainText('vos como gerente');
    await expect(page.locator('[data-resumen-garantias]')).toContainText('escrituras confirmadas: 0');
  });

  test('borrar lo que recuerda lo deja vacio y la ronda siguiente empieza de cero', async ({ page }) => {
    await abrir(page);
    await panel(page).getByRole('button', { name: 'Descartar' }).click();
    await panel(page).getByRole('button', { name: 'Revisar de nuevo' }).click();
    await expect(panel(page).locator('[data-silenciadas]')).toBeVisible();
    await memoria(page).locator('summary').click();
    await memoria(page).getByRole('button', { name: 'Borrar lo que recuerda' }).click();
    await expect(panel(page).locator('[data-especialista-sin-recomendacion]')).toContainText('Borraste lo que recordaba');
    await expect(memoria(page).locator('[data-memoria-vacia]')).toBeVisible();
    await panel(page).getByRole('button', { name: 'Revisar de nuevo' }).click();
    await expect(panel(page).locator('[data-silenciadas]')).toHaveCount(0);
    await expect(panel(page).locator('[data-componente="Recommendation"]')).toContainText('Conviene reforzar la cuenta de pagos');
  });

  test('Aceptar y Descartar se alcanzan con el teclado', async ({ page }) => {
    await abrir(page);
    const aceptar = panel(page).getByRole('button', { name: 'Aceptar' });
    await aceptar.focus();
    await expect(aceptar).toBeFocused();
    expect(await aceptar.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe('none');
    await page.keyboard.press('Tab');
    await expect(panel(page).getByRole('button', { name: 'Descartar' })).toBeFocused();
  });
});

test.describe('especialista de tesoreria a 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('esta en la mesa, no desborda y se puede descartar desde el celular', async ({ page }) => {
    await abrir(page);
    await page.getByRole('tab', { name: /Mesa/ }).click();
    await expect(panel(page)).toBeVisible();
    await sinScrollHorizontal(page);
    await panel(page).getByRole('button', { name: 'Descartar' }).scrollIntoViewIfNeeded();
    await panel(page).getByRole('button', { name: 'Descartar' }).click();
    await expect(panel(page).locator('[data-especialista-sin-recomendacion]')).toBeVisible();
    await sinScrollHorizontal(page);
  });
});
