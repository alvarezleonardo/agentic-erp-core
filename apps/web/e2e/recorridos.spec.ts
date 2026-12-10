import { expect, test } from '@playwright/test';
import { abrir, abrirCinta, avisos, botonConfirmar, capturarMensajes, cargarAutorizacion, cinta, comprobante, leerCredencialesDemo, elegirRecorrido, tarjeta } from './ayudas';

test.describe('recorridos de la aplicacion', () => {
  test('1. egreso con supervisor de punta a punta', async ({ page }) => {
    await abrir(page);
    await elegirRecorrido(page, 'egreso-con-supervisor');

    await expect(comprobante(page)).toBeVisible();
    // El foco pasa al comprobante cuando llega.
    await expect(comprobante(page)).toBeFocused();
    const total = comprobante(page).locator('[data-total]');
    await expect(total).toContainText('USD 800,00');
    await expect(total.locator('[data-procedencia="servidor"]')).toContainText('calculado por el servidor');
    await expect(page.locator('[data-rol-actual]')).toContainText('operador');
    // El resumen del turno sale de la traza: agente, herramienta que pidio el modelo y componente que eligio.
    await expect(page.locator('[data-resumen-modelo]').first()).toContainText('preparar_movimiento_caja');
    await expect(page.locator('[data-resumen-modelo]').first()).toContainText('ConfirmationCard');

    const { usuario, pin } = await leerCredencialesDemo(page);
    await expect(botonConfirmar(page)).toBeDisabled();
    await cargarAutorizacion(page, usuario, pin);
    await botonConfirmar(page).click();

    await expect(page.locator('[data-sello]')).toBeVisible();
    await expect(tarjeta(page)).toHaveAttribute('data-estado', 'confirmada');
    await expect(avisos(page).locator('[data-componente="StatusToast"][data-nivel="exito"]')).toBeVisible();
    // El foco pasa al aviso cuando se confirma.
    await expect(avisos(page)).toBeFocused();

    // Garantias en verde, con el contador de escrituras confirmadas.
    await expect(page.locator('[data-resumen-garantias]')).toContainText('4 de 4 garantías se cumplen');
    await abrirCinta(page);
    await expect(cinta(page).locator('[data-garantias]')).toHaveAttribute('data-todas-ok', 'true');
    await expect(cinta(page).locator('[data-garantia][data-ok="true"]')).toHaveCount(4);
    await expect(cinta(page).locator('[data-contador-global]')).toContainText('Escrituras confirmadas: 1');
    // La cinta muestra la traza del servidor y se puede desplegar el JSON de un evento.
    await expect(cinta(page).locator('[data-evento="confirmacion_aplicada"]')).toBeVisible();
    await cinta(page).locator('[data-evento="confirmacion_aplicada"] summary').click();
    await expect(cinta(page).locator('[data-evento="confirmacion_aplicada"] [data-json]')).toContainText('"evento":"confirmacion_aplicada"');
  });

  test('2. credencial incorrecta: rechazo visible, el comprobante sigue abierto y el reintento correcto funciona', async ({ page }) => {
    await abrir(page);
    await elegirRecorrido(page, 'credencial-incorrecta');
    await expect(comprobante(page)).toBeVisible();
    const { usuario, pin } = await leerCredencialesDemo(page);

    await cargarAutorizacion(page, usuario, '0000');
    await botonConfirmar(page).click();
    await expect(tarjeta(page)).toHaveAttribute('data-estado', 'rechazada');
    await expect(tarjeta(page).locator('[data-rechazo]')).toContainText('El servidor rechazó la confirmación');
    await expect(avisos(page).locator('[data-componente="StatusToast"]')).toContainText('incorrectos');
    await expect(avisos(page)).toBeFocused();
    await expect(page.locator('[data-sello]')).toHaveCount(0);
    // Sigue abierto: se puede reintentar sobre la misma tarjeta, y no se escribio nada.
    await expect(botonConfirmar(page)).toBeDisabled();
    await expect(page.locator('[data-resumen-garantias]')).toContainText('escrituras confirmadas: 0');

    await page.getByLabel('Credencial del supervisor').fill(pin);
    await botonConfirmar(page).click();
    await expect(page.locator('[data-sello]')).toBeVisible();
    await expect(tarjeta(page)).toHaveAttribute('data-estado', 'confirmada');
    await expect(page.locator('[data-resumen-garantias]')).toContainText('escrituras confirmadas: 1');
    // Los pasos del recorrido se marcan por lo que paso.
    await expect(page.locator('[data-guia] [data-paso="3"]')).toHaveAttribute('data-estado', 'hecho');
  });

  test('3. reintento idempotente: el contador de escrituras queda igual y se ve el aviso', async ({ page }) => {
    const enviados = capturarMensajes(page);
    await abrir(page);
    await elegirRecorrido(page, 'reintento-idempotente');
    await expect(comprobante(page)).toBeVisible();
    // Solo en este recorrido aparece la accion de reenviar, y solo despues de confirmar.
    await expect(page.getByRole('button', { name: 'Reenviar la misma confirmación' })).toHaveCount(0);
    await botonConfirmar(page).click();
    await expect(page.locator('[data-sello]')).toBeVisible();
    await expect(page.locator('[data-resumen-garantias]')).toContainText('escrituras confirmadas: 1');

    await page.getByRole('button', { name: 'Reenviar la misma confirmación' }).click();
    const aviso = avisos(page).locator('[data-aviso="CONFIRMACION_REPETIDA"]');
    await expect(aviso).toBeVisible();
    await expect(aviso).toContainText('no repitió la escritura');
    await expect(aviso.locator('[data-contador-escrituras]')).toContainText('1 antes, 1 ahora (no cambió)');
    await expect(page.locator('[data-resumen-garantias]')).toContainText('escrituras confirmadas: 1');
    await expect(page.locator('[data-resumen-garantias]')).toHaveAttribute('data-ok', 'true');

    // Se reenvio el MISMO ui.action: misma idempotency_key.
    const confirmaciones = enviados.filter((m) => m.mensaje['type'] === 'ui.action' && m.mensaje['confirmation']);
    expect(confirmaciones).toHaveLength(2);
    expect(confirmaciones[1]!.crudo).toBe(confirmaciones[0]!.crudo);
    // La accion de reenviar no existe en los otros recorridos.
    await elegirRecorrido(page, 'kpis-del-dia');
    await expect(page.getByRole('button', { name: 'Reenviar la misma confirmación' })).toHaveCount(0);
  });

  test('4. resumen del dia: aparecen los indicadores', async ({ page }) => {
    await abrir(page);
    await elegirRecorrido(page, 'kpis-del-dia');
    const kpis = page.locator('[data-componente="KpiTiles"]');
    await expect(kpis).toBeVisible();
    expect(await kpis.locator('[data-kpi]').count()).toBeGreaterThan(2);
    await expect(page.locator('[data-rol-actual]')).toContainText('gerente');
    await expect(page.locator('[data-guia] [data-paso="1"]')).toHaveAttribute('data-estado', 'hecho');
  });

  test('texto libre sin guion: aviso SIN_GUION del servidor y frases parecidas que se pueden mandar', async ({ page }) => {
    await abrir(page);
    const caja = page.getByRole('combobox', { name: /Escribí un pedido/ });
    await caja.fill('cuanto vendi este mes en total');
    await caja.press('Escape');
    await caja.press('Enter');
    const aviso = page.locator('[data-aviso="SIN_GUION"]');
    await expect(aviso).toContainText('solo respondo a las frases del catálogo');
    await page.getByRole('button', { name: 'cuánto vendimos este mes' }).click();
    await expect(page.locator('[data-componente="KpiTiles"]')).toBeVisible();
  });

  test('una aclaracion cuyo guion no sigue avisa que el guion termina ahi', async ({ page }) => {
    await abrir(page);
    const caja = page.getByRole('combobox', { name: /Escribí un pedido/ });
    // sto-05 termina en una Clarification: su texto sale del catalogo que informa el servidor.
    const frases = await page.evaluate(async () => {
      const r = await fetch('/api/sesion', { method: 'POST' });
      const c = (await r.json()) as { guiones: { id: string; texto: string }[] };
      return c.guiones.find((g) => g.id === 'sto-05')!.texto;
    });
    await caja.fill(frases);
    await caja.press('Escape');
    await caja.press('Enter');
    const opcion = page.locator('[data-componente="Clarification"] button').first();
    await expect(opcion).toBeVisible();
    await opcion.click();
    await expect(page.locator('[data-aviso="GUION_TERMINADO"]')).toContainText('termina acá');
    await expect(page.locator('[data-turno][data-estado="error"]')).toHaveCount(0);
  });

  test('un toque en una opcion que ya se ve no se pierde aunque la relectura de garantias del turno anterior tarde', async ({ page }) => {
    // Causa de la intermitencia: la aclaracion se dibuja apenas llegan los sobres, pero la pantalla seguia "ocupada" hasta que volvia la lectura
    // de garantias; un toque en esa ventana se descartaba en silencio y nunca llegaba el aviso. Se frena esa lectura para provocar la ventana.
    await abrir(page);
    await page.route('**/api/sesion/*/garantias', async (ruta) => {
      await new Promise((r) => setTimeout(r, 1500));
      await ruta.continue();
    });
    const caja = page.getByRole('combobox', { name: /Escribí un pedido/ });
    const frase = await page.evaluate(async () => {
      const r = await fetch('/api/sesion', { method: 'POST' });
      const c = (await r.json()) as { guiones: { id: string; texto: string }[] };
      return c.guiones.find((g) => g.id === 'sto-05')!.texto;
    });
    await caja.fill(frase);
    await caja.press('Escape');
    await caja.press('Enter');
    const opcion = page.locator('[data-componente="Clarification"] button').first();
    await expect(opcion).toBeVisible();
    await opcion.click();
    await expect(page.locator('[data-aviso="GUION_TERMINADO"]')).toContainText('termina acá', { timeout: 5_000 });
  });

  test('si la sesion se reinicia en el servidor, avisa, crea otra sola y reintenta la frase', async ({ page }) => {
    await abrir(page);
    let fallo = false;
    await page.route('**/api/sesion/*/mensaje', async (ruta) => {
      if (!fallo) {
        fallo = true;
        await ruta.fulfill({ status: 410, contentType: 'application/json', body: JSON.stringify({ codigo: 'SESION_REINICIADA', mensaje: 'La sesión venció o se reinició. Empezá una nueva.' }) });
        return;
      }
      await ruta.continue();
    });
    await elegirRecorrido(page, 'kpis-del-dia');
    await expect(page.locator('[data-aviso-sesion]')).toHaveText('La sesión de demo se reinició; empezamos una nueva.');
    await expect(page.locator('[data-componente="KpiTiles"]')).toBeVisible();
  });
});
