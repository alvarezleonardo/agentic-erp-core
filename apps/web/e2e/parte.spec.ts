import { expect, test, type Page } from '@playwright/test';
import { abrir, abrirCinta, botonConfirmar, cargarAutorizacion, cinta, comprobante, sinScrollHorizontal } from './ayudas';

const parte = (page: Page) => page.getByRole('region', { name: 'Parte del día' });
const aviso = (page: Page, id: string) => page.locator(`[data-aviso-parte="${id}"]`);

/** Lee el PIN de demo de la respuesta de /api/sesion (dato del ERP sintetico) sin abrir el recuadro de la pantalla. */
function leerPin(page: Page): { pin: () => string } {
  let pin = '';
  page.on('response', async (r) => {
    if (r.request().method() === 'POST' && r.url().endsWith('/api/sesion')) pin = ((await r.json()) as { credencialesDemo: { pin: string } }).credencialesDemo.pin;
  });
  return { pin: () => pin };
}

test.describe('parte del dia', () => {
  test('al abrir ya hay avisos armados por el servidor, agrupados por prioridad y sin escribir nada', async ({ page }) => {
    await abrir(page);
    await expect(parte(page)).toBeVisible();
    await expect(parte(page)).toContainText('31/03/2026');
    await expect(page.locator('[data-parte-resumen]')).toContainText(/Revisión automática: \d+ avisos en \d+ áreas\./);
    await expect(page.locator('[data-parte-resumen]')).toContainText('La revisión no escribió nada.');
    // Una sola etiqueta de procedencia, en el encabezado.
    await expect(parte(page).locator('[data-procedencia]')).toHaveCount(1);
    await expect(parte(page).locator('[data-procedencia="servidor"]')).toContainText('calculado por el servidor');
    // Grupos con su conteo; baja no se muestra porque hoy no hay avisos de baja.
    await expect(page.getByRole('heading', { name: /^Prioridad alta \(\d+\)$/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: /^Prioridad media \(\d+\)$/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Prioridad baja/ })).toHaveCount(0);
    // El conteo del encabezado coincide con los asientos dibujados.
    const total = await page.locator('[data-aviso-parte]').count();
    expect(total).toBeGreaterThan(10);
    await expect(page.locator('[data-parte-resumen]')).toContainText(`${total} avisos`);
    // La prioridad esta escrita en cada asiento.
    await expect(aviso(page, 'alerta_vencimiento_fpr_0008').locator('[data-margen]')).toContainText('Alta');
    // Ya no se muestra el comprobante de muestra por defecto: queda detras de un enlace.
    await expect(page.locator('[data-muestra]')).toBeHidden();
    await page.getByText('Ver el comprobante de muestra').click();
    await expect(page.locator('[data-muestra]')).toBeVisible();
    // No se escribio nada y la revision quedo en la cinta como corrida iniciada sin persona.
    await abrirCinta(page);
    const eventos = cinta(page).locator('[data-evento]');
    expect(await eventos.count()).toBeGreaterThan(3);
    expect(await cinta(page).locator('[data-automatico]').count()).toBe(await eventos.count());
    await cinta(page).locator('[data-evento="comando_directo"] summary').click();
    await expect(cinta(page).locator('[data-evento="comando_directo"] [data-json]')).toContainText('"iniciada_por":"servidor"');
    await expect(cinta(page).locator('[data-evento="comando_directo"] [data-json]')).toContainText('"tool":"alertas_del_dia"');
  });

  test('recomendacion de pago: lleva al comprobante con el monto del servidor, se confirma con la credencial y el asiento queda Hecho', async ({ page }) => {
    const { pin } = leerPin(page);
    await abrir(page);
    const id = 'alerta_vencimiento_fpr_0008';
    const boton = page.getByRole('button', { name: /^Preparar el pago: Vence hoy la factura 0002-00002015/ });
    await expect(boton).toBeVisible();
    await expect(aviso(page, id)).toContainText('como gerente');
    await boton.click();

    // La conversacion cuenta que lo pidio la persona desde el parte, con su rol.
    const turno = page.locator('[data-turno="1"]');
    await expect(turno).toContainText('Preparar el pago: Vence hoy la factura 0002-00002015');
    await expect(turno.locator('[data-procedencia="persona"]')).toContainText('vos como gerente');
    await expect(turno).toContainText('desde el parte del día');
    // En la mesa: el comprobante de siempre, con el monto que calculo el servidor.
    await expect(comprobante(page)).toBeVisible();
    await expect(comprobante(page)).toBeFocused();
    await expect(comprobante(page).locator('[data-total]')).toContainText('USD 312,50');
    await expect(comprobante(page).locator('[data-total] [data-procedencia="servidor"]')).toContainText('calculado por el servidor');
    // El parte queda plegado arriba con su conteo.
    await expect(page.locator('[data-resumen-plegado]')).toContainText(/\d+ avisos/);
    // Todavia no se escribio nada ni el aviso esta hecho.
    await expect(aviso(page, id)).toHaveAttribute('data-hecho', 'false');

    if (await page.getByLabel('Credencial del supervisor').count()) await cargarAutorizacion(page, 'supervisor1', pin());
    await botonConfirmar(page).click();
    await expect(page.locator('[data-sello]')).toBeVisible();
    await expect(page.locator('[data-resumen-garantias]')).toContainText('escrituras confirmadas: 1');
    await expect(page.locator('[data-resumen-garantias]')).toContainText('4 de 4 garantías se cumplen');

    // Se vuelve al parte: el asiento esta hecho, con texto.
    await page.getByText('Volver al parte').click();
    await expect(aviso(page, id)).toHaveAttribute('data-hecho', 'true');
    await expect(aviso(page, id)).toContainText('Hecho');
    await expect(aviso(page, id).getByRole('button')).toHaveCount(0);
    await expect(page.locator('[data-resumen-plegado]')).toContainText('1 hecho');
  });

  test('una recomendacion de lectura abre el detalle y el parte sigue accesible', async ({ page }) => {
    await abrir(page);
    await page.getByRole('button', { name: /^Ver el detalle: Distribuidora Norte SRL excedió su límite de crédito/ }).click();
    await expect(page.locator('[data-componente="DetailCard"]')).toBeVisible();
    await expect(page.locator('[data-turno="1"]')).toContainText('vos como lectura');
    await expect(page.locator('[data-resumen-garantias]')).toContainText('escrituras confirmadas: 0');
    await page.getByText('Volver al parte').click();
    await expect(aviso(page, 'alerta_limite_cli_07')).toBeVisible();
    await expect(aviso(page, 'alerta_limite_cli_07')).toHaveAttribute('data-hecho', 'false');
  });

  test('revision fallida: dice que paso, la app sigue usable y se puede reintentar', async ({ page }) => {
    await page.route('**/api/sesion', async (ruta) => {
      const r = await ruta.fetch();
      const c = (await r.json()) as Record<string, unknown>;
      await ruta.fulfill({ response: r, json: { ...c, parte: { estado: 'error', mensaje: 'No se pudo completar la revisión automática.' } } });
    });
    await abrir(page);
    await expect(page.locator('[data-parte-error]')).toContainText('No se pudo hacer la revisión automática.');
    // La aplicacion sigue usable: se puede pedir un resumen.
    await page.locator('[data-recorrido="kpis-del-dia"]').click();
    await expect(page.locator('[data-componente="KpiTiles"]')).toBeVisible();
    await page.getByText('Volver al parte').click();
    await page.getByRole('button', { name: 'Reintentar la revisión' }).click();
    await expect(page.locator('[data-aviso-parte]').first()).toBeVisible();
    await expect(page.locator('[data-parte-error]')).toHaveCount(0);
  });

  test('foco visible y todo operable con teclado: Tab llega a una recomendacion y Enter la ejecuta', async ({ page }) => {
    await abrir(page);
    const boton = page.getByRole('button', { name: /^Ver el detalle: Faltante en el arqueo de caja/ });
    await boton.focus();
    await expect(boton).toBeFocused();
    expect(await boton.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe('none');
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-componente="DetailCard"]')).toBeVisible();
  });
});

test.describe('parte del dia a 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('el arranque avisa en la pestana Mesa, la conversacion trae el conteo y el boton lleva al parte', async ({ page }) => {
    await abrir(page);
    await sinScrollHorizontal(page);
    await expect(page.getByRole('tab', { name: /Mesa/ })).toHaveAttribute('data-novedad', 'true');
    await expect(page.locator('[data-tesis-parte]')).toContainText(/Revisión automática: \d+ avisos en \d+ áreas\./);
    await page.getByRole('button', { name: 'Ver el parte del día' }).click();
    await expect(page.getByRole('tab', { name: /Mesa/ })).toHaveAttribute('aria-selected', 'true');
    await expect(parte(page)).toBeVisible();
    await expect(page.getByRole('tab', { name: /Mesa/ })).toHaveAttribute('data-novedad', 'false');
    await sinScrollHorizontal(page);
    // Los asientos apilan la accion debajo del texto (el boton queda debajo del titulo, no a su derecha).
    const a = aviso(page, 'alerta_vencimiento_fpr_0008');
    const titulo = await a.getByRole('heading').boundingBox();
    const boton = await a.getByRole('button').boundingBox();
    expect(boton!.y).toBeGreaterThan(titulo!.y + titulo!.height - 1);
    // Y se puede ejecutar desde el celular.
    await a.getByRole('button').click();
    await expect(comprobante(page)).toBeVisible();
    await sinScrollHorizontal(page);
  });
});
