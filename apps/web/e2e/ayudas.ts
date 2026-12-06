import { expect, type Locator, type Page, type Request } from '@playwright/test';

export const FRASE_EGRESO = 'sacá 800 de la caja para pagarle a un flete';

/** Abre la aplicacion y espera a que la sesion de demo este lista (recorridos habilitados). */
export async function abrir(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.locator('[data-recorrido="egreso-con-supervisor"]')).toBeEnabled();
}

export const recorrido = (page: Page, id: string): Locator => page.locator(`[data-recorrido="${id}"]`);

/** Elige un recorrido guiado. Con uno en marcha la lista esta plegada: se abre con "Cambiar de recorrido". */
export async function elegirRecorrido(page: Page, id: string): Promise<void> {
  const boton = recorrido(page, id);
  if (!(await boton.isVisible())) await page.getByText('Cambiar de recorrido').click();
  await boton.click();
}
export const comprobante = (page: Page): Locator => page.locator('[data-comprobante]');
export const tarjeta = (page: Page): Locator => page.locator('[data-componente="ConfirmationCard"]');
export const avisos = (page: Page): Locator => page.locator('[data-avisos]');
export const cinta = (page: Page): Locator => page.locator('[data-cinta]');

/** Abre la cinta de auditoria si esta cerrada (en pantallas anchas). */
export async function abrirCinta(page: Page): Promise<void> {
  const boton = page.getByRole('button', { name: /cinta de auditoría/ });
  if ((await boton.count()) > 0 && (await boton.getAttribute('aria-expanded')) === 'false') await boton.click();
  await expect(cinta(page).locator('[data-traza]')).toBeVisible();
}

/** Lee del recuadro de credenciales de demo (lo que haria una persona: abrirlo y leerlo). */
export async function leerCredencialesDemo(page: Page): Promise<{ usuario: string; pin: string }> {
  await page.getByRole('button', { name: 'Mostrar credenciales de demo' }).click();
  const dd = page.locator('[data-credenciales-demo] dd');
  const usuario = (await dd.nth(0).textContent()) ?? '';
  const pin = (await dd.nth(1).textContent()) ?? '';
  expect(usuario).not.toBe('');
  expect(pin).not.toBe('');
  return { usuario, pin };
}

export async function cargarAutorizacion(page: Page, usuario: string, pin: string): Promise<void> {
  await page.getByLabel('Usuario del supervisor').fill(usuario);
  await page.getByLabel('Credencial del supervisor').fill(pin);
}

export const botonConfirmar = (page: Page): Locator => comprobante(page).getByRole('button', { name: 'Confirmar', exact: true });

/** Cuerpo de los POST a /mensaje, ya parseados. */
export interface MensajeCapturado {
  rol: string;
  mensaje: Record<string, unknown>;
  crudo: string;
}

export function capturarMensajes(page: Page): MensajeCapturado[] {
  const lista: MensajeCapturado[] = [];
  page.on('request', (r: Request) => {
    if (r.method() === 'POST' && /\/api\/sesion\/[^/]+\/mensaje$/.test(r.url())) {
      const crudo = r.postData() ?? '';
      const c = JSON.parse(crudo) as { rol: string; mensaje: Record<string, unknown> };
      lista.push({ rol: c.rol, mensaje: c.mensaje, crudo });
    }
  });
  return lista;
}

/** Que el documento no tenga scroll horizontal. */
export async function sinScrollHorizontal(page: Page): Promise<void> {
  const [ancho, visible] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(ancho, `scrollWidth ${ancho} > innerWidth ${visible}`).toBeLessThanOrEqual(visible!);
}
