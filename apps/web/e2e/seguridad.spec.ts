import { expect, test, type Response } from '@playwright/test';
import { abrir, abrirCinta, botonConfirmar, capturarMensajes, cargarAutorizacion, cinta, comprobante, FRASE_EGRESO, elegirRecorrido } from './ayudas';

type Obj = Record<string, unknown>;

/** El valor como aparece entre comillas en un JSON, para no confundirlo con digitos de otros numeros. */
const comoValorJson = (v: string): string => JSON.stringify(v);
/** El valor como palabra suelta en un texto (sin digitos, puntos ni comas pegados). */
const comoPalabra = (v: string): RegExp => new RegExp(`(?<![\\w.,])${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w.,])`);

test('5. seguridad desde la interfaz: la credencial y el token solo viajan donde corresponde', async ({ page }) => {
  const enviados = capturarMensajes(page);
  let pin = '';
  const sobresRecibidos: Obj[] = [];
  // El cuerpo de /mensaje es un flujo: se lee pasandolo por la ruta (la respuesta llega igual al navegador).
  await page.route('**/api/sesion/*/mensaje', async (ruta) => {
    const respuesta = await ruta.fetch();
    const texto = await respuesta.text();
    for (const linea of texto.split('\n').filter(Boolean)) {
      const l = JSON.parse(linea) as { tipo: string; sobre?: Obj };
      if (l.tipo === 'sobre' && l.sobre) sobresRecibidos.push(l.sobre);
    }
    await ruta.fulfill({ response: respuesta, body: texto });
  });
  page.on('response', async (r: Response) => {
    if (r.request().method() === 'POST' && r.url().endsWith('/api/sesion')) pin = ((await r.json()) as { credencialesDemo: { pin: string } }).credencialesDemo.pin;
  });

  await abrir(page);
  // El PIN se lee de la respuesta de /api/sesion (dato de demo del ERP sintetico), SIN abrir el recuadro de credenciales
  // de la pantalla: asi el DOM no tiene ninguna razon legitima para contenerlo.
  expect(pin).not.toBe('');
  const caja = page.getByRole('combobox', { name: /Escribí un pedido/ });
  await caja.fill(FRASE_EGRESO);
  await caja.press('Escape');
  await caja.press('Enter');
  await expect(comprobante(page)).toBeVisible();

  await cargarAutorizacion(page, 'supervisor1', pin);
  // Control del metodo: mientras se tipea, el valor SI esta en el campo (el escaneo de abajo lo veria), y se va al confirmar.
  await expect(page.getByLabel('Credencial del supervisor')).toHaveValue(pin);
  await botonConfirmar(page).click();
  await expect(page.locator('[data-sello]')).toBeVisible();
  await expect(page.getByLabel('Credencial del supervisor')).toHaveCount(0);

  const tarjetaSobre = sobresRecibidos.find((s) => s['component'] === 'ConfirmationCard')!;
  const token = String((tarjetaSobre['data'] as Obj)['confirmation_token']);
  expect(token.length).toBeGreaterThan(16);

  // 1) En la red: la credencial va UNICAMENTE en mensaje.confirmation.step_up.pin del ui.action.
  const conCredencial = enviados.filter((m) => m.crudo.includes(comoValorJson(pin)));
  expect(conCredencial).toHaveLength(1);
  const accion = conCredencial[0]!;
  expect(accion.mensaje['type']).toBe('ui.action');
  const confirmation = accion.mensaje['confirmation'] as { step_up: { pin: string; usuario: string }; confirmation_token: string };
  expect(confirmation.step_up.pin).toBe(pin);
  const sinElPin = JSON.parse(accion.crudo) as { mensaje: { confirmation: { step_up: Obj } } };
  delete sinElPin.mensaje.confirmation.step_up['pin'];
  expect(JSON.stringify(sinElPin)).not.toContain(comoValorJson(pin));
  // Ningun user.input la lleva.
  for (const m of enviados.filter((x) => x.mensaje['type'] === 'user.input')) expect(m.crudo).not.toContain(comoValorJson(pin));
  // El token llega al servidor solo en la confirmacion, y nunca dentro de un user.input.
  const conToken = enviados.filter((m) => m.crudo.includes(token));
  expect(conToken).toHaveLength(1);
  expect(conToken[0]).toBe(accion);

  // 2) En el DOM: ni el token ni la credencial, ni en texto ni en atributos ni en el valor de los campos.
  const html = await page.evaluate(() => document.documentElement.outerHTML);
  expect(html).not.toContain(token);
  expect(html).not.toMatch(comoPalabra(pin));
  const valores = await page.evaluate(() => [...document.querySelectorAll('input, textarea')].map((e) => (e as HTMLInputElement).value));
  for (const v of valores) expect(v).not.toBe(pin);
  const almacenamiento = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, sesion: { ...sessionStorage }, cookie: document.cookie }));
  expect(almacenamiento).not.toContain(token);
  expect(almacenamiento).not.toContain(pin);

  // 3) En la cinta de auditoria (texto de todas las lineas y su JSON desplegable).
  await abrirCinta(page);
  const traza = (await cinta(page).locator('[data-traza]').textContent()) ?? '';
  expect(traza.length).toBeGreaterThan(200);
  expect(traza).not.toContain(token);
  expect(traza).not.toContain(comoValorJson(pin));
  expect(traza).toContain('confirmacion_aplicada');

  // 4) El servidor lo confirma: el modelo nunca los recibio y las garantias estan en verde.
  const g = (await (await page.request.get(await sesionDe(page))).json()) as { garantias: { id: string; ok: boolean }[]; todasOk: boolean; escriturasConfirmadas: number };
  expect(g.todasOk).toBe(true);
  expect(g.garantias.find((x) => x.id === 'modelo-sin-secretos')?.ok).toBe(true);
  expect(g.garantias.find((x) => x.id === 'traza-sin-secretos')?.ok).toBe(true);
  expect(g.escriturasConfirmadas).toBe(1);
  expect(JSON.stringify(g)).not.toContain(token);
  expect(JSON.stringify(g)).not.toContain(comoValorJson(pin));
});

/** URL de /garantias de la sesion de esta pagina, tomada de la ultima consulta que hizo la propia pantalla. */
async function sesionDe(page: import('@playwright/test').Page): Promise<string> {
  const id = await page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name).find((n) => /\/api\/sesion\/[^/]+\/garantias$/.test(n)));
  expect(id).toBeTruthy();
  return id!;
}

test('el recorrido muestra el PIN de demo solo cuando la persona lo pide', async ({ page }) => {
  await abrir(page);
  await elegirRecorrido(page, 'egreso-con-supervisor');
  await expect(comprobante(page)).toBeVisible();
  await expect(page.locator('[data-credenciales-demo]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Mostrar credenciales de demo' }).click();
  await expect(page.locator('[data-credenciales-demo]')).toContainText('datos de demostración del ERP sintético');
});
