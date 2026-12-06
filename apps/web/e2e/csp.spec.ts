import { expect, test } from '@playwright/test';
import { abrir, abrirCinta, botonConfirmar, cargarAutorizacion, comprobante, elegirRecorrido, leerCredencialesDemo } from './ayudas';

test('las cabeceras de seguridad llegan en la pagina y la CSP usa un nonce distinto por pedido', async ({ request }) => {
  const a = await request.get('/');
  const b = await request.get('/');
  for (const r of [a, b]) {
    const h = r.headers();
    expect(h['x-content-type-options']).toBe('nosniff');
    expect(h['x-frame-options']).toBe('DENY');
    expect(h['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(h['permissions-policy']).toContain('camera=()');
    expect(h['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(h['content-security-policy']).not.toContain('unsafe-eval');
  }
  const nonce = (r: typeof a): string => /'nonce-([^']+)'/.exec(r.headers()['content-security-policy']!)![1]!;
  expect(nonce(a)).not.toBe(nonce(b));
  // Los scripts del documento llevan el nonce de ESE pedido.
  expect(await a.text()).toContain(`nonce="${nonce(a)}"`);
});

test('el recorrido del supervisor no produce ninguna violacion de CSP', async ({ page }) => {
  const violaciones: string[] = [];
  page.on('console', (m) => {
    if (/content security policy|violates the following|refused to (load|execute|apply|connect|frame)/i.test(m.text())) violaciones.push(m.text());
  });
  page.on('pageerror', (e) => {
    if (/content security policy/i.test(e.message)) violaciones.push(e.message);
  });
  // Ademas del texto de la consola, el evento estandar del navegador.
  await page.addInitScript(() => {
    (window as unknown as { __csp: string[] }).__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => (window as unknown as { __csp: string[] }).__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  });

  await abrir(page);
  // El parte del dia (animacion escalonada, disclosure) y una recomendacion tampoco violan la CSP.
  await expect(page.getByRole('region', { name: 'Parte del día' })).toBeVisible();
  await page.getByRole('button', { name: /^Ver el detalle: Faltante en el arqueo de caja/ }).click();
  await expect(page.locator('[data-componente="DetailCard"]')).toBeVisible();
  await elegirRecorrido(page, 'egreso-con-supervisor');
  await expect(comprobante(page)).toBeVisible();
  const { usuario, pin } = await leerCredencialesDemo(page);
  await cargarAutorizacion(page, usuario, pin);
  await botonConfirmar(page).click();
  await expect(page.locator('[data-sello]')).toBeVisible();
  await abrirCinta(page);
  await page.goto('/componentes');
  await expect(page.getByRole('main')).toBeVisible();

  expect(violaciones).toEqual([]);
  // El init script se reinstala en cada pagina: aca se lee la de /componentes; la de `/` queda cubierta por la consola.
  expect(await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp)).toEqual([]);
});
