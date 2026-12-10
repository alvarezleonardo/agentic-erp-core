import { expect, test, type Page } from '@playwright/test';
import { abrir, abrirCinta, avisos, botonConfirmar, cinta, comprobante, sinScrollHorizontal, tarjeta } from './ayudas';

const panel = (page: Page) => page.locator('[data-especialista]');
const memoria = (page: Page) => page.locator('[data-especialista] [data-memoria]');

test.describe('especialista de tesoreria (abierto al crear la sesion)', () => {
  test('al abrir hay una recomendacion de un especialista que trabajo solo: con evidencia, inflacion con su origen y sin ejecutar nada', async ({ page }) => {
    await abrir(page);
    await expect(panel(page)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Especialistas', level: 2 })).toBeVisible();
    await expect(panel(page).getByRole('heading', { name: 'Especialista de tesorería', level: 3 })).toBeVisible();
    await expect(page.locator('[data-especialista-intro]')).toContainText('Tesorería revisó al abrir la sesión');
    await expect(page.locator('[data-especialista-intro]')).toContainText('No ejecuta nada');
    await expect(page.locator('[data-especialista-intro]')).toContainText('el modelo es un guion');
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

test.describe('especialistas a 390 px', () => {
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

/** Abre "Lo que recuerda" si esta cerrado (el detalle conserva su estado al cambiar de especialista). */
async function abrirMemoria(page: Page): Promise<void> {
  if (!(await memoria(page).evaluate((el) => (el as HTMLDetailsElement).open))) await memoria(page).locator('summary').click();
}
const opcion = (page: Page, nombre: string) => page.locator(`[data-especialista-opcion="${nombre}"]`);
const DIEZ = ['tesoreria', 'caja', 'cobranzas', 'pagos', 'facturacion', 'compras', 'stock', 'precios', 'ventas', 'gestion'];

test.describe('los diez especialistas', () => {
  test('el selector lista los diez; al abrir solo tesoreria reviso y los otros nueve esperan', async ({ page }) => {
    await abrir(page);
    await expect(page.locator('[data-especialista-opcion]')).toHaveCount(10);
    expect(await page.locator('[data-especialista-opcion]').evaluateAll((els) => els.map((e) => e.getAttribute('data-especialista-opcion')))).toEqual(DIEZ);
    await expect(opcion(page, 'tesoreria')).toHaveAttribute('aria-current', 'true');
    await expect(opcion(page, 'tesoreria')).toContainText('Prioridad');
    for (const n of DIEZ.slice(1)) {
      await expect(opcion(page, n)).toHaveAttribute('data-estado-especialista', 'sin_revisar');
      await expect(opcion(page, n)).toContainText('Sin revisar');
    }
    await expect(page.locator('[data-sin-revisar]')).toContainText('Sin revisar: 9');
  });

  test('compras de punta a punta: abrir revisa, muestra la recomendacion con evidencia y aceptar lleva a la tarjeta de la orden de compra sin escribir nada', async ({ page }) => {
    await abrir(page);
    await opcion(page, 'compras').click();
    await expect(opcion(page, 'compras')).toHaveAttribute('aria-current', 'true');
    await expect(panel(page).getByRole('heading', { name: 'Especialista de compras', level: 3 })).toBeVisible();
    const rec = panel(page).locator('[data-componente="Recommendation"]');
    await expect(rec).toBeVisible();
    await expect(rec.locator('[data-bloque="consejo"]')).toContainText('Conviene preparar una orden de compra');
    expect(await rec.locator('[data-evidencia]').count()).toBeGreaterThan(2);
    await expect(rec.locator('[data-evidencia]').filter({ hasText: 'Cantidad sugerida' })).toBeVisible();
    await expect(rec.locator('[data-fuente]').first()).toBeVisible();
    await expect(opcion(page, 'compras')).toContainText('Prioridad');
    // Todavia no hay tarjeta de confirmacion ni escrituras.
    await expect(tarjeta(page)).toHaveCount(0);
    await expect(page.locator('[data-turno]')).toHaveCount(0);

    // La orden de compra la puede preparar un supervisor o un gerente: con operador el servidor avisa y la tarjeta sigue ahi.
    await panel(page).getByRole('radio', { name: 'operador' }).check();
    await panel(page).getByRole('button', { name: 'Aceptar' }).click();
    await expect(panel(page).locator('[data-aviso-especialista]')).toContainText('No tenés permiso para esa operación');
    await expect(tarjeta(page)).toHaveCount(0);
    await expect(panel(page).locator('[data-componente="Recommendation"]')).toBeVisible();
    await panel(page).getByRole('radio', { name: 'supervisor' }).check();
    await panel(page).getByRole('button', { name: 'Aceptar' }).click();
    await expect(page.locator('[data-turno="2"]')).toContainText('Aceptar la recomendación del especialista de compras');
    await expect(tarjeta(page)).toBeVisible();
    await expect(comprobante(page)).toContainText(/orden de compra/i);
    await expect(page.locator('[data-resumen-garantias]')).toContainText('escrituras confirmadas: 0');
    await expect(tarjeta(page)).not.toHaveAttribute('data-estado', 'confirmada');
    await expect(panel(page).locator('[data-especialista-sin-recomendacion]')).toContainText('Aceptaste la recomendación');
    await expect(opcion(page, 'compras')).toContainText('Aceptada');
    // Tesoreria no se enteró.
    await expect(opcion(page, 'tesoreria')).toHaveAttribute('data-estado-especialista', 'recomendacion');
  });

  test('descartar en un especialista no afecta a otro, y borrar la memoria de uno no toca la de los otros', async ({ page }) => {
    await abrir(page);
    await opcion(page, 'stock').click();
    await expect(panel(page).locator('[data-componente="Recommendation"]')).toBeVisible();
    await panel(page).getByRole('button', { name: 'Descartar' }).click();
    await expect(panel(page).locator('[data-especialista-sin-recomendacion]')).toContainText('Descartaste la recomendación');
    await expect(opcion(page, 'stock')).toHaveAttribute('data-estado-especialista', 'resuelta');
    await expect(opcion(page, 'tesoreria')).toHaveAttribute('data-estado-especialista', 'recomendacion');
    // Tesoreria sigue con su recomendacion y su memoria (una pendiente).
    await opcion(page, 'tesoreria').click();
    await expect(panel(page).locator('[data-componente="Recommendation"]')).toBeVisible();
    await abrirMemoria(page);
    await expect(memoria(page).locator('[data-recuerdo]')).toHaveCount(1);
    // Borrar la memoria de stock deja la de tesoreria como estaba.
    await opcion(page, 'stock').click();
    await abrirMemoria(page);
    await memoria(page).getByRole('button', { name: 'Borrar lo que recuerda' }).click();
    await expect(panel(page).locator('[data-especialista-sin-recomendacion]')).toContainText('Borraste lo que recordaba');
    await expect(opcion(page, 'tesoreria')).toHaveAttribute('data-estado-especialista', 'recomendacion');
    await opcion(page, 'tesoreria').click();
    await expect(panel(page).locator('[data-componente="Recommendation"]')).toBeVisible();
  });

  test('Revisar todos corre en serie los que faltan, muestra esqueleto mientras tanto y despues no queda ninguno sin revisar', async ({ page }) => {
    await abrir(page);
    // Se frena la respuesta de la primera ronda para ver el estado intermedio.
    await page.route('**/api/sesion/*/especialista/*/ronda', async (ruta) => {
      await new Promise((r) => setTimeout(r, 400));
      await ruta.continue();
    });
    await page.getByRole('button', { name: 'Revisar todos' }).click();
    await expect(page.getByRole('button', { name: 'Revisando todos…' })).toBeDisabled();
    await expect(page.locator('[data-especialista-opcion][data-estado-especialista="revisando"]').first()).toBeVisible();
    await opcion(page, 'caja').click();
    await expect(panel(page).locator('[data-especialista-revisando] .skeleton').first()).toBeVisible();
    await expect(page.locator('[data-especialista-opcion][data-estado-especialista="sin_revisar"]')).toHaveCount(0, { timeout: 30_000 });
    await expect(page.locator('[data-especialista-opcion][data-estado-especialista="revisando"]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Revisar todos' })).toBeDisabled();
    await expect(page.locator('[data-sin-revisar]')).toContainText('Sin revisar: 0');
    for (const n of DIEZ) await expect(opcion(page, n)).toContainText(/Prioridad|Sin novedades|Silenciado/);
  });

  test('el selector se alcanza con el teclado y abre el especialista con Enter', async ({ page }) => {
    await abrir(page);
    await opcion(page, 'pagos').focus();
    await expect(opcion(page, 'pagos')).toBeFocused();
    expect(await opcion(page, 'pagos').evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe('none');
    await page.keyboard.press('Enter');
    await expect(opcion(page, 'pagos')).toHaveAttribute('aria-current', 'true');
    await expect(panel(page).locator('[data-componente="Recommendation"]')).toBeVisible();
  });
});

test.describe('los diez especialistas a 390 y 360 px', () => {
  for (const ancho of [390, 360]) {
    test(`el selector no desborda a ${ancho} px y sus botones son tocables`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: 844 });
      await abrir(page);
      await page.getByRole('tab', { name: /Mesa/ }).click();
      await expect(page.locator('[data-especialista-opcion]')).toHaveCount(10);
      await sinScrollHorizontal(page);
      for (const n of DIEZ) {
        const caja = await opcion(page, n).boundingBox();
        expect(caja!.height, `alto de ${n}`).toBeGreaterThanOrEqual(44);
        expect(caja!.x, `${n} dentro de la pantalla`).toBeGreaterThanOrEqual(0);
        expect(caja!.x + caja!.width, `${n} dentro de la pantalla`).toBeLessThanOrEqual(ancho);
      }
      await opcion(page, 'ventas').scrollIntoViewIfNeeded();
      await opcion(page, 'ventas').click();
      await expect(panel(page).locator('[data-componente="Recommendation"], [data-especialista-sin-recomendacion]').first()).toBeVisible();
      await sinScrollHorizontal(page);
    });
  }
});
