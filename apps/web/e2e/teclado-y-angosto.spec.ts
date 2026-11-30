import { expect, test, type Page } from '@playwright/test';
import { abrir, avisos, botonConfirmar, comprobante, leerCredencialesDemo, elegirRecorrido, sinScrollHorizontal, tarjeta } from './ayudas';

/** Presiona Tab hasta que el elemento con ese rol y nombre tenga el foco. Falla si no llega en `max` pasos. */
async function tabHasta(page: Page, localizador: ReturnType<Page['getByLabel']>, max = 40): Promise<void> {
  for (let i = 0; i < max; i++) {
    if (await localizador.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error('El foco no llego al elemento con Tab.');
}

test('6. teclado: el recorrido 1 completo sin mouse', async ({ page }) => {
  await abrir(page);
  // La credencial de demo se toma de la respuesta de la API: leerla del recuadro exigiria un clic.
  const pin = await page.evaluate(async () => ((await (await fetch('/api/sesion', { method: 'POST' })).json()) as { credencialesDemo: { pin: string } }).credencialesDemo.pin);

  // Desde el comienzo de la pagina, solo con Tab y teclas.
  const caja = page.getByRole('combobox', { name: /Escribí un pedido/ });
  await tabHasta(page, caja);
  await page.keyboard.type('flete');
  await expect(page.getByRole('option')).toHaveCount(1);
  await page.keyboard.press('ArrowDown');
  await expect(caja).toHaveAttribute('aria-activedescendant', /.+/);
  await page.keyboard.press('Enter');

  // El foco pasa al comprobante cuando llega.
  await expect(comprobante(page)).toBeFocused();
  await expect(page.getByLabel('Usuario del supervisor')).toBeVisible();

  await tabHasta(page, page.getByLabel('Usuario del supervisor'));
  await page.keyboard.type('supervisor1');
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Credencial del supervisor')).toBeFocused();
  await page.keyboard.type(pin);
  await tabHasta(page, botonConfirmar(page));
  await expect(botonConfirmar(page)).toBeEnabled();
  await page.keyboard.press('Enter');

  await expect(page.locator('[data-sello]')).toBeVisible();
  await expect(tarjeta(page)).toHaveAttribute('data-estado', 'confirmada');
  // El foco pasa al aviso cuando se confirma.
  await expect(avisos(page)).toBeFocused();
  await expect(avisos(page).locator('[data-componente="StatusToast"][data-nivel="exito"]')).toBeVisible();

  // Y la cinta de auditoria se abre y se cierra con teclado.
  const boton = page.getByRole('button', { name: /cinta de auditoría/ });
  await boton.focus();
  await page.keyboard.press('Enter');
  await expect(boton).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Space');
  await expect(boton).toHaveAttribute('aria-expanded', 'false');
});

test.describe('a 390 px de ancho', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('7. sin scroll horizontal y el recorrido 1 funciona con las pestanas', async ({ page }) => {
    await abrir(page);
    await sinScrollHorizontal(page);
    const tabs = page.getByRole('tablist', { name: 'Secciones' });
    await expect(tabs).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Conversación' })).toHaveAttribute('aria-selected', 'true');
    // Solo se ve el panel activo.
    await expect(page.locator('#panel-mesa')).toBeHidden();

    await elegirRecorrido(page, 'egreso-con-supervisor');
    // Llego algo a una pestana que no se esta viendo: se marca.
    await expect(page.getByRole('tab', { name: /Mesa/ })).toHaveAttribute('data-novedad', 'true');
    await expect(page.getByRole('tab', { name: /Auditoría/ })).toHaveAttribute('data-novedad', 'true');
    const { usuario, pin } = await leerCredencialesDemo(page);
    await sinScrollHorizontal(page);

    await page.getByRole('tab', { name: /Mesa/ }).click();
    await expect(comprobante(page)).toBeVisible();
    // El foco esperaba a que la mesa se viera.
    await expect(comprobante(page)).toBeFocused();
    await expect(page.getByRole('tab', { name: /Mesa/ })).toHaveAttribute('data-novedad', 'false');
    await sinScrollHorizontal(page);
    await page.getByLabel('Usuario del supervisor').fill(usuario);
    await page.getByLabel('Credencial del supervisor').fill(pin);
    await botonConfirmar(page).click();
    await expect(page.locator('[data-sello]')).toBeVisible();
    await expect(avisos(page)).toBeFocused();
    await sinScrollHorizontal(page);

    await page.getByRole('tab', { name: /Auditoría/ }).click();
    await expect(page.locator('[data-cinta]').locator('[data-garantias]')).toHaveAttribute('data-todas-ok', 'true');
    await expect(page.locator('[data-cinta] [data-evento]').first()).toBeVisible();
    await sinScrollHorizontal(page);

    // Las pestanas se manejan con flechas.
    await page.getByRole('tab', { name: 'Auditoría' }).focus();
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByRole('tab', { name: /Mesa/ })).toHaveAttribute('aria-selected', 'true');
  });

  test('a 360 px tampoco hay scroll horizontal en ninguna pestana', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await abrir(page);
    await elegirRecorrido(page, 'kpis-del-dia');
    for (const nombre of ['Conversación', 'Mesa', 'Auditoría']) {
      await page.getByRole('tab', { name: new RegExp(nombre) }).click();
      await sinScrollHorizontal(page);
    }
  });
});

test.describe('con movimiento reducido', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('8. mismo contenido y sin animaciones: el sello y el monto estan completos desde el primer cuadro', async ({ page }) => {
    await abrir(page);
    await elegirRecorrido(page, 'egreso-con-supervisor');
    await expect(comprobante(page)).toBeVisible();
    // Sin BlurFade: el comprobante nunca pasa por opacidad 0.
    expect(await comprobante(page).evaluate((el) => getComputedStyle(el.firstElementChild!).opacity)).toBe('1');
    const monto = comprobante(page).locator('[data-monto]');
    await expect(monto).toHaveText('USD 800,00');
    expect(await monto.evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
    const { usuario, pin } = await leerCredencialesDemo(page);
    await page.getByLabel('Usuario del supervisor').fill(usuario);
    await page.getByLabel('Credencial del supervisor').fill(pin);
    await botonConfirmar(page).click();
    const sello = page.locator('[data-sello]');
    await expect(sello).toBeVisible();
    expect(await sello.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
  });
});
