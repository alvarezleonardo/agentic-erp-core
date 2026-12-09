import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PIN_SUPERVISOR_DE_PRUEBA } from '@ejemplo/erp-sintetico';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { Catalogo } from '../app/componentes/Catalogo';
import { GenUiRenderer } from '../components/genui/GenUiRenderer';
import type { ResultadoConfirmacion } from '../components/genui/tipos';
import type { MensajeCliente } from '../generado/tipos';
import { validarMensajeCliente } from '../lib/genui/validar';
import { generarEjemplosCompletos, type Ejemplo } from '../lib/servidor/ejemplos';

type Obj = Record<string, unknown>;

let ejemplos: Ejemplo[] = [];
beforeAll(async () => {
  ejemplos = await generarEjemplosCompletos();
});

const de = (componente: string, fraseId?: string): Obj => {
  const e = ejemplos.find((x) => x.componente === componente && (!fraseId || x.fraseId === fraseId));
  if (!e) throw new Error(`sin ejemplo de ${componente}`);
  return JSON.parse(JSON.stringify(e.sobre)) as Obj;
};
const tokenDe = (sobre: Obj): string => String((sobre['data'] as Obj)['confirmation_token']);
const conData = (sobre: Obj, cambios: Obj): Obj => ({ ...sobre, data: { ...(sobre['data'] as Obj), ...cambios } });
const conAcciones = (sobre: Obj, step: string | undefined): Obj => ({
  ...sobre,
  actions: (sobre['actions'] as Obj[]).map((a) => (a['confirms'] ? { ...a, ...(step ? { step_up: step } : {}) } : a)),
});

function montar(sobre: unknown, extra: { resultado?: ResultadoConfirmacion; reloj?: () => number } = {}) {
  const enviados: MensajeCliente[] = [];
  const onMensaje = vi.fn((m: MensajeCliente) => {
    enviados.push(m);
  });
  const r = render(<GenUiRenderer sobre={sobre} onMensaje={onMensaje} {...extra} />);
  return { ...r, enviados, onMensaje };
}

// El ERP sintetico tiene un reloj fijo: la tarjeta vence a las 12:10 del 31/03/2026.
const RELOJ_ABIERTA = () => Date.parse('2026-03-31T12:00:30.000Z');
const RELOJ_VENCIDA = () => Date.parse('2026-03-31T12:11:00.000Z');

describe('cada componente dibuja un sobre real del catalogo', () => {
  it('hay un ejemplo de cada uno de los 10 componentes; solo Recommendation sale de la ronda del especialista', () => {
    expect(new Set(ejemplos.map((e) => e.componente)).size).toBe(10);
    expect(ejemplos.filter((e) => e.origen === 'ronda').map((e) => e.componente)).toEqual(['Recommendation']);
    expect(ejemplos.filter((e) => e.origen === 'corrida')).toHaveLength(10);
  });

  it('KpiTiles: valores formateados y la variacion se juzga por sentido_favorable, con palabras', () => {
    const { container } = montar(de('KpiTiles'));
    expect(container.querySelector('[data-componente="KpiTiles"]')).not.toBeNull();
    expect(screen.getByText('USD 59.618,50')).toBeInTheDocument();
    expect(screen.getByText('1.163')).toBeInTheDocument();
    expect(screen.getByText('44,8%')).toBeInTheDocument();
    const unidades = container.querySelector('[data-kpi="unidades_vendidas"] [data-juicio]')!;
    // Baja con "mayor es mejor": desfavorable, dicho con palabras ademas del color.
    expect(unidades).toHaveTextContent('-2,1%');
    expect(unidades).toHaveTextContent('Baja');
    expect(unidades).toHaveTextContent('Desfavorable');
    expect(container.querySelector('[data-procedencia="servidor"]')).toHaveTextContent('valores calculados por el servidor');
  });

  it('KpiTiles: bajar es favorable si el indicador es de menor_es_mejor', () => {
    const s = de('KpiTiles');
    const kpis = ((s['data'] as Obj)['kpis'] as Obj[]).map((k) => ({ ...k, sentido_favorable: 'menor_es_mejor' }));
    const { container } = montar(conData(s, { kpis }));
    expect(container.querySelector('[data-kpi="unidades_vendidas"] [data-juicio]')).toHaveAttribute('data-juicio', 'favorable');
  });

  it('TrendChart: svg con descripcion y una tabla equivalente con todos los puntos', () => {
    const { container } = montar(de('TrendChart'));
    const svg = container.querySelector('svg[role="img"]')!;
    expect(svg.getAttribute('aria-label')).toMatch(/31 puntos de 01\/03\/2026 a 31\/03\/2026/);
    expect(container.querySelector('polyline')).not.toBeNull();
    const tabla = screen.getByRole('table', { name: /valores por punto/i });
    expect(within(tabla).getAllByRole('row')).toHaveLength(32);
    expect(within(tabla).getByText('1.350,00')).toBeInTheDocument();
  });

  it('TrendChart: barras', () => {
    const { container } = montar({ ...de('TrendChart'), data: { ...(de('TrendChart')['data'] as Obj), tipo: 'barras' } });
    expect(container.querySelectorAll('svg[data-grafico="barras"] rect').length).toBe(31);
  });

  it('TrendChart: series de distinto largo no se dibujan a medias', () => {
    const s = de('TrendChart');
    const d = s['data'] as { series: Obj[] };
    const rota = conData(s, { series: [{ ...d.series[0], valores: ['1.00'] }] });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { container } = montar(rota);
    spy.mockRestore();
    expect(container.querySelector('[data-aviso-contrato]')).not.toBeNull();
    expect(container.querySelector('svg[role="img"]')).toBeNull();
  });

  it('DataTable: numericos a la derecha, dinero y porcentaje formateados, region con scroll', () => {
    const { container } = montar(de('DataTable'));
    const tabla = screen.getByRole('table');
    expect(within(tabla).getByText('USD 39.501,00')).toBeInTheDocument();
    expect(within(tabla).getByText('34,4%')).toBeInTheDocument();
    const celdas = container.querySelectorAll('tbody tr:first-child td');
    expect(celdas[2]).toHaveClass('text-right'); // unidades
    expect(celdas[3]).toHaveClass('text-right'); // ingresos
    expect(celdas[1]).not.toHaveClass('text-right'); // articulo
    expect(container.querySelector('[role="region"]')).toHaveAttribute('tabindex', '0');
    expect(container.querySelector('[data-truncada]')).toBeNull();
    expect(container.querySelector('[data-procedencia="modelo"]')).toHaveTextContent('título elegido por el modelo');
  });

  it('DataTable: avisa si esta truncada', () => {
    const { container } = montar(conData(de('DataTable'), { truncada: true, total_filas: 1500 }));
    expect(container.querySelector('[data-truncada]')).toHaveTextContent(/Se muestran 5 filas de 1\.500/);
  });

  it('DetailCard: pares etiqueta/valor, importes y fechas con el formato de la interfaz', () => {
    montar(de('DetailCard'));
    expect(screen.getByText('Teclado mecánico')).toBeInTheDocument();
    expect(screen.getByText('USD 89,00')).toBeInTheDocument();
    expect(screen.getByText('Bajo el mínimo')).toBeInTheDocument();
  });

  it('Clarification: las opciones son botones y emiten ui.action con option_id', async () => {
    const { enviados } = montar(de('Clarification'));
    await userEvent.click(screen.getByRole('button', { name: 'Mochila urbana' }));
    expect(enviados).toHaveLength(1);
    expect(enviados[0]).toMatchObject({ type: 'ui.action', action_id: 'elegir', option_id: 'art_011' });
    expect(validarMensajeCliente(enviados[0]).ok).toBe(true);
  });

  it('ErrorNotice: codigo, mensaje y accion de cierre del servidor', async () => {
    const { enviados } = montar(de('ErrorNotice'));
    expect(screen.getByRole('alert')).toHaveTextContent('AGENTE_SIN_RESOLUCION');
    expect(screen.getByText('No encontré un artículo que se llame así.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Entendido' }));
    expect(enviados[0]).toMatchObject({ type: 'ui.action', action_id: 'cerrar' });
  });

  it('ErrorNotice: accion sugerida y reintentable', () => {
    montar(conData(de('ErrorNotice'), { accion_sugerida: 'Revisá el nombre del artículo.', reintentable: true }));
    expect(screen.getByText(/Revisá el nombre del artículo/)).toBeInTheDocument();
    expect(screen.getByText('Podés volver a intentarlo.')).toBeInTheDocument();
  });

  it('StatusToast: nivel, aria-live y monto del servidor con su marca', () => {
    const { container } = montar(de('StatusToast'));
    const toast = screen.getByRole('status');
    expect(toast).toHaveAttribute('aria-live', 'polite');
    expect(toast).toHaveAttribute('data-nivel', 'exito');
    expect(container.querySelector('[data-procedencia="servidor"]')).toHaveTextContent(/USD 85,00.*calculado por el servidor/);
  });

  it('StatusToast: un error se anuncia como alert', () => {
    montar({ ...de('StatusToast'), data: { nivel: 'error', mensaje: 'No se pudo.' } });
    expect(screen.getByRole('alert')).toHaveAttribute('aria-live', 'assertive');
  });

  it('FormCard: valida requeridos y emite lo que espera el orquestador (user.input con el contexto del formulario)', async () => {
    const { enviados } = montar(de('FormCard'));
    await userEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    expect(enviados).toHaveLength(0);
    expect(screen.getByRole('alert')).toHaveTextContent(/Falta corregir un campo/);
    expect(screen.getByRole('textbox', { name: /Motivo del ajuste/ })).toHaveAttribute('aria-invalid', 'true');
    await userEvent.type(screen.getByRole('textbox', { name: /Motivo del ajuste/ }), 'Conteo físico');
    await userEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    expect(enviados).toHaveLength(1);
    expect(enviados[0]).toMatchObject({ type: 'user.input', text: 'Motivo del ajuste: Conteo físico', context: { respuesta_formulario: { valores: { motivo: 'Conteo físico' } } } });
    expect(validarMensajeCliente(enviados[0]).ok).toBe(true);
  });

  it('FormCard: todos los tipos de campo', async () => {
    const s = de('FormCard');
    const rico = conData(s, {
      campos: [
        { id: 'monto', etiqueta: 'Cantidad', tipo: 'numero', requerido: true },
        { id: 'fecha', etiqueta: 'Fecha', tipo: 'fecha' },
        { id: 'cuenta', etiqueta: 'Cuenta', tipo: 'seleccion', opciones: [{ id: 'gal', etiqueta: 'Galicia' }, { id: 'nac', etiqueta: 'Nación' }] },
        { id: 'urgente', etiqueta: 'Urgente', tipo: 'si_no' },
      ],
    });
    const { enviados } = montar(rico);
    await userEvent.type(screen.getByLabelText(/Cantidad/), 'abc');
    await userEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    expect(screen.getByText(/escribí un número/)).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText(/Cantidad/));
    await userEvent.type(screen.getByLabelText(/Cantidad/), '12,5');
    await userEvent.selectOptions(screen.getByLabelText('Cuenta'), 'nac');
    await userEvent.click(screen.getByRole('radio', { name: 'Sí' }));
    await userEvent.click(screen.getByRole('button', { name: 'Continuar' }));
    expect(enviados[0]).toMatchObject({ context: { respuesta_formulario: { valores: { monto: 12.5, fecha: null, cuenta: 'nac', urgente: true } } } });
    expect(validarMensajeCliente(enviados[0]).ok).toBe(true);
  });
});

describe('sobre invalido, componente o version desconocidos: aviso local y nada a medias', () => {
  const casos: [string, (s: Obj) => unknown][] = [
    ['campo inventado en el sobre', (s) => ({ ...s, inventado: true })],
    ['data que no cumple el schema', (s) => conData(s, { campo_inventado: 'x' })],
    ['falta un campo obligatorio de la data', (s) => ({ ...s, data: {} })],
    ['componente desconocido', (s) => ({ ...s, component: 'GraficoTorta' })],
    ['version desconocida', (s) => ({ ...s, component_version: 2 })],
    ['no es un objeto', () => 'hola'],
    ['null', () => null],
  ];
  for (const [nombre, romper] of casos) {
    it(nombre, () => {
      const { container } = montar(romper(de('DetailCard')));
      const aviso = screen.getByRole('alert');
      expect(aviso).toHaveTextContent('La pantalla recibió algo que no cumple el contrato.');
      expect(container.querySelector('[data-aviso-contrato]')).not.toBeNull();
      expect(screen.getByText('Detalle técnico')).toBeInTheDocument();
      // Nada a medias: no hay ficha ni titulo del componente.
      expect(container.querySelector('[data-componente]')).toBeNull();
      expect(screen.queryByText('Teclado mecánico')).toBeNull();
    });
  }

  it('el detalle tecnico no filtra el token aunque el sobre sea invalido', () => {
    const s = de('ConfirmationCard', 'caj-05');
    const { container } = montar({ ...s, inventado: true });
    expect(container.innerHTML).not.toContain(tokenDe(s));
  });

  it('ui.dismiss y agent.status son validos y no dibujan nada', () => {
    const { container } = montar({ v: '1.0', type: 'agent.status', message_id: 'm_12345678', session_id: 's', intent_id: 'i', status: 'pensando' });
    expect(container).toBeEmptyDOMElement();
  });
});

describe('ConfirmationCard', () => {
  const tarjeta = (fraseId = 'caj-05'): Obj => de('ConfirmationCard', fraseId);

  it('el confirmation_token no aparece en el HTML (texto ni atributos), con ningun paso de la interaccion', async () => {
    const s = tarjeta();
    const token = tokenDe(s);
    const { container } = montar(s, { reloj: RELOJ_ABIERTA });
    expect(container.innerHTML).not.toContain(token);
    expect(container.innerHTML).not.toContain('confirmation_token');
    await userEvent.type(screen.getByLabelText('Usuario del supervisor'), 'supervisor1');
    await userEvent.type(screen.getByLabelText('Credencial del supervisor'), PIN_SUPERVISOR_DE_PRUEBA);
    expect(container.innerHTML).not.toContain(token);
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    expect(container.innerHTML).not.toContain(token);
    expect(document.body.innerHTML).not.toContain(token);
  });

  it('dibuja titulo, resumen, advertencias, vencimiento y el total marcado como calculado por el servidor', () => {
    const { container } = montar(tarjeta(), { reloj: RELOJ_ABIERTA });
    expect(screen.getByRole('heading', { name: 'Egreso de caja: Pago de flete' })).toBeInTheDocument();
    expect(screen.getByText('Pago de flete', { selector: 'dd' })).toBeInTheDocument();
    expect(screen.getByText('31/03/2026')).toBeInTheDocument();
    expect(screen.getByText(/Los egresos de 500\.00 o más necesitan/)).toBeInTheDocument();
    const total = container.querySelector('[data-total] [data-procedencia]')!;
    expect(total).toHaveAttribute('data-procedencia', 'servidor');
    expect(total).toHaveTextContent('USD 800,00');
    expect(total).toHaveTextContent('calculado por el servidor');
    expect(container.querySelector('.gu-monto-revelado')).toHaveTextContent('USD 800,00');
    expect(container.querySelector('.gu-entrada')).not.toBeNull();
    expect(container.querySelector('article')).toHaveClass('papel');
    // Cuenta regresiva accesible: timer + anuncio polite.
    expect(screen.getByRole('timer')).toHaveTextContent('Vence en 9:30');
    expect(container.querySelector('[data-anuncio]')).toHaveAttribute('aria-live', 'polite');
  });

  it('dibuja las lineas con cantidad, precio e importe', () => {
    montar(tarjeta('sto-03'), { reloj: RELOJ_ABIERTA });
    const tabla = screen.getByRole('table', { name: 'Líneas de la propuesta' });
    expect(within(tabla).getByText('Teclado mecánico (entra)')).toBeInTheDocument();
    expect(within(tabla).getByText('USD 47,00')).toBeInTheDocument();
    expect(within(tabla).getByText('USD 470,00')).toBeInTheDocument();
  });

  it('procedencia: lo del servidor sale del schema, un campo sin x-source seria del modelo', () => {
    // El total tiene x-source; el titulo del DataTable no: la marca la decide el schema, no el componente.
    const { container } = montar(tarjeta(), { reloj: RELOJ_ABIERTA });
    expect(container.querySelector('[data-procedencia="modelo"]')).toBeNull();
    expect(container.querySelector('[data-procedencia="persona"]')).not.toBeNull(); // lo que tipea la persona
  });

  it('sin step_up alcanza con confirmar y no se piden credenciales', async () => {
    const s = tarjeta('sto-03');
    const { enviados } = montar(s, { reloj: RELOJ_ABIERTA });
    expect(screen.queryByLabelText('Credencial del supervisor')).toBeNull();
    expect(screen.queryByLabelText('Motivo')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    expect(enviados).toHaveLength(1);
    const m = enviados[0] as Obj;
    expect(m['confirmation']).toEqual({ confirmation_token: tokenDe(s), idempotency_key: expect.stringMatching(/^idk_/) });
    expect(validarMensajeCliente(m).ok).toBe(true);
  });

  it('supervisor: no deja confirmar sin usuario y credencial; el mensaje lleva la credencial SOLO dentro de confirmation.step_up', async () => {
    const s = tarjeta();
    const { enviados } = montar(s, { reloj: RELOJ_ABIERTA });
    const boton = screen.getByRole('button', { name: 'Confirmar' });
    expect(boton).toBeDisabled();
    expect(screen.getByText(/Para confirmar falta: el usuario del supervisor, la credencial del supervisor/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Usuario del supervisor'), 'supervisor1');
    expect(boton).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Credencial del supervisor'), PIN_SUPERVISOR_DE_PRUEBA);
    expect(boton).toBeEnabled();
    await userEvent.click(boton);
    expect(enviados).toHaveLength(1);
    const m = enviados[0] as Obj;
    expect(validarMensajeCliente(m).ok).toBe(true);
    expect((m['confirmation'] as Obj)['step_up']).toEqual({ usuario: 'supervisor1', pin: PIN_SUPERVISOR_DE_PRUEBA });
    expect(m).toMatchObject({ type: 'ui.action', action_id: 'confirmar', proposal_id: 'prop_0001', intent_id: s['intent_id'] });
    // La credencial no esta en ningun otro lugar del mensaje.
    const { confirmation, ...resto } = m;
    expect(JSON.stringify(resto)).not.toContain(PIN_SUPERVISOR_DE_PRUEBA);
    expect(JSON.stringify({ ...(confirmation as Obj), step_up: undefined })).not.toContain(PIN_SUPERVISOR_DE_PRUEBA);
  });

  it('la credencial es un input password sin autocompletado y queda vacio despues de enviar', async () => {
    montar(tarjeta(), { reloj: RELOJ_ABIERTA });
    const cred = screen.getByLabelText('Credencial del supervisor');
    expect(cred).toHaveAttribute('type', 'password');
    expect(cred).toHaveAttribute('autocomplete', 'off');
    await userEvent.type(screen.getByLabelText('Usuario del supervisor'), 'supervisor1');
    await userEvent.type(cred, PIN_SUPERVISOR_DE_PRUEBA);
    expect(cred).toHaveValue(PIN_SUPERVISOR_DE_PRUEBA);
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    expect(screen.getByLabelText('Credencial del supervisor')).toHaveValue('');
    expect(document.body.innerHTML).not.toContain(PIN_SUPERVISOR_DE_PRUEBA);
  });

  it('motivo: obligatorio, con contador y tope de 200 caracteres', async () => {
    const s = conAcciones(conData(tarjeta('sto-03'), { step_up: 'motivo' }), undefined);
    const { enviados } = montar(s, { reloj: RELOJ_ABIERTA });
    const boton = screen.getByRole('button', { name: 'Confirmar' });
    const motivo = screen.getByLabelText('Motivo');
    expect(motivo).toHaveAttribute('maxlength', '200');
    expect(screen.getByText('0/200')).toBeInTheDocument();
    expect(boton).toBeDisabled();
    await userEvent.type(motivo, '   ');
    expect(boton).toBeDisabled(); // solo espacios no cuenta
    await userEvent.type(motivo, 'Conteo físico de marzo');
    expect(screen.getByText('25/200')).toBeInTheDocument();
    await userEvent.click(boton);
    const m = enviados[0] as Obj;
    expect((m['confirmation'] as Obj)['step_up']).toEqual({ motivo: 'Conteo físico de marzo' });
    expect(validarMensajeCliente(m).ok).toBe(true);
  });

  it('supervisor_y_motivo: pide los tres y los manda juntos, solo en step_up', async () => {
    const s = conData(tarjeta(), { step_up: 'supervisor_y_motivo' });
    const { enviados } = montar(s, { reloj: RELOJ_ABIERTA });
    await userEvent.type(screen.getByLabelText('Usuario del supervisor'), 'supervisor1');
    await userEvent.type(screen.getByLabelText('Credencial del supervisor'), PIN_SUPERVISOR_DE_PRUEBA);
    expect(screen.getByRole('button', { name: 'Confirmar' })).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Motivo'), 'Flete urgente');
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    const m = enviados[0] as Obj;
    expect((m['confirmation'] as Obj)['step_up']).toEqual({ usuario: 'supervisor1', pin: PIN_SUPERVISOR_DE_PRUEBA, motivo: 'Flete urgente' });
    expect(validarMensajeCliente(m).ok).toBe(true);
  });

  it('la idempotency_key se conserva entre reintentos y cuando un rechazo deja la tarjeta abierta', async () => {
    const s = tarjeta();
    const enviados: MensajeCliente[] = [];
    const onMensaje = (m: MensajeCliente) => {
      enviados.push(m);
    };
    const { rerender } = render(<GenUiRenderer sobre={s} onMensaje={onMensaje} reloj={RELOJ_ABIERTA} />);
    const escribir = async (pin: string): Promise<void> => {
      const u = screen.getByLabelText('Usuario del supervisor');
      if ((u as HTMLInputElement).value === '') await userEvent.type(u, 'supervisor1');
      await userEvent.type(screen.getByLabelText('Credencial del supervisor'), pin);
      await userEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    };
    await escribir('0000');
    // El servidor rechazo: la tarjeta sigue abierta (mismo sobre, ahora con el resultado) y se puede reintentar.
    rerender(<GenUiRenderer sobre={s} onMensaje={onMensaje} reloj={RELOJ_ABIERTA} resultado={{ tipo: 'rechazada', mensaje: 'Usuario o credencial incorrectos.' }} />);
    expect(screen.getByRole('alert')).toHaveTextContent('El servidor rechazó la confirmación');
    expect(screen.getByRole('alert')).toHaveTextContent('Usuario o credencial incorrectos.');
    expect(screen.getByLabelText('Credencial del supervisor')).toHaveValue('');
    await escribir(PIN_SUPERVISOR_DE_PRUEBA);
    expect(enviados).toHaveLength(2);
    const claves = enviados.map((m) => ((m as Obj)['confirmation'] as Obj)['idempotency_key']);
    expect(claves[0]).toBe(claves[1]);
    expect(String(claves[0])).toMatch(/^idk_[0-9a-f]{32}$/);
    // Una propuesta distinta tiene otra clave.
    const otra = tarjeta('sto-03');
    rerender(<GenUiRenderer sobre={otra} onMensaje={onMensaje} reloj={RELOJ_ABIERTA} />);
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    expect(((enviados[2] as Obj)['confirmation'] as Obj)['idempotency_key']).not.toBe(claves[0]);
  });

  it('estados: enviando mientras espera, confirmada, cancelada y vencida', async () => {
    let liberar: () => void = () => undefined;
    const espera = new Promise<void>((r) => {
      liberar = r;
    });
    const { container, rerender } = render(<GenUiRenderer sobre={tarjeta('sto-03')} onMensaje={() => espera} reloj={RELOJ_ABIERTA} />);
    expect(container.querySelector('article')).toHaveAttribute('data-estado', 'abierta');
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    expect(container.querySelector('article')).toHaveAttribute('data-estado', 'enviando');
    expect(screen.getByRole('button', { name: 'Confirmando…' })).toBeDisabled();
    liberar();
    await screen.findByRole('button', { name: 'Confirmar' });
    expect(container.querySelector('article')).toHaveAttribute('data-estado', 'abierta');

    rerender(<GenUiRenderer sobre={tarjeta('sto-03')} onMensaje={() => undefined} reloj={RELOJ_ABIERTA} resultado={{ tipo: 'confirmada' }} />);
    expect(container.querySelector('article')).toHaveAttribute('data-estado', 'confirmada');
    expect(screen.getByRole('status')).toHaveTextContent('Confirmada.');
    expect(screen.queryByRole('button', { name: 'Confirmar' })).toBeNull();

    rerender(<GenUiRenderer sobre={tarjeta('sto-03')} onMensaje={() => undefined} reloj={RELOJ_ABIERTA} resultado={{ tipo: 'cancelada' }} />);
    expect(container.querySelector('article')).toHaveAttribute('data-estado', 'cancelada');
    expect(container).toHaveTextContent('Cancelaste esta propuesta.');
  });

  it('cancelar emite ui.action cancelar con la propuesta y deja la tarjeta cancelada', async () => {
    const { enviados, container } = montar(tarjeta('sto-03'), { reloj: RELOJ_ABIERTA });
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(enviados[0]).toMatchObject({ type: 'ui.action', action_id: 'cancelar', proposal_id: 'prop_0002' });
    expect(validarMensajeCliente(enviados[0]).ok).toBe(true);
    expect(container.querySelector('article')).toHaveAttribute('data-estado', 'cancelada');
  });

  it('vencida: no se puede confirmar y lo dice', () => {
    const { container, enviados } = montar(tarjeta('sto-03'), { reloj: RELOJ_VENCIDA });
    expect(container.querySelector('article')).toHaveAttribute('data-estado', 'vencida');
    expect(screen.queryByRole('button', { name: 'Confirmar' })).toBeNull();
    expect(container).toHaveTextContent('Esta propuesta venció');
    expect(container).toHaveTextContent('Venció el 31/03/2026 09:10');
    expect(enviados).toHaveLength(0);
  });
});

describe('Recommendation', () => {
  const tarjeta = (): Obj => de('Recommendation');

  it('muestra el consejo con su evidencia al lado: cada valor con su origen y su fecha (incluida la inflación), y cada texto con su procedencia', () => {
    const { container } = montar(tarjeta());
    expect(container.querySelector('[data-componente="Recommendation"]')).not.toBeNull();
    expect(screen.getByRole('heading', { name: /Banco Nación CC 1234 no cubre lo vencido y lo de la semana/ })).toBeInTheDocument();
    expect(container.querySelector('[data-bloque="consejo"]')).toHaveTextContent('Conviene reforzar la cuenta de pagos');
    expect(container.querySelector('[data-bloque="consejo"] [data-motivo]')).toHaveTextContent('no cubre lo que vence');
    expect(container.querySelector('[data-bloque="consejo"] [data-procedencia="modelo"]')).toHaveTextContent('redactado por el modelo');
    expect(container.querySelector('[data-bloque="evidencia"] [data-procedencia="servidor"]')).toHaveTextContent('cifras del servidor');
    const filas = container.querySelectorAll('[data-bloque="evidencia"] [data-evidencia]');
    expect(filas).toHaveLength(4);
    expect(filas[0]).toHaveTextContent('Saldo de la cuenta de pagos, neto de débitos pendientes');
    expect(filas[0]).toHaveTextContent('USD 7.456,31');
    expect(filas[1]).toHaveTextContent('USD 8.770,50');
    expect(filas[2]).toHaveTextContent('Faltante');
    expect(filas[2]).toHaveTextContent('USD 1.314,19');
    expect(filas[3]).toHaveTextContent('Inflación mensual (octubre de 2026)');
    expect(filas[3]).toHaveTextContent('2,2%');
    expect(filas[3]).toHaveTextContent('Banco Central de la República Argentina');
    for (const f of filas) expect(f.querySelector('[data-fuente]')).toHaveTextContent(/Fuente: .+ · actualizado \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/);
    expect(container.querySelector('[data-prioridad="alta"]')).toHaveTextContent('Prioridad alta');
  });

  it('dice qué se ofrece y que el especialista no ejecutó nada; en el sobre no hay tool ni args', () => {
    const s = tarjeta();
    montar(s);
    expect(screen.getByText(/Preparar la transferencia entre mis cuentas/)).toBeInTheDocument();
    expect(screen.getByText(/El especialista no ejecutó nada/)).toBeInTheDocument();
    expect(screen.queryByText(/todavía no ejecuta nada/)).toBeNull();
    expect(JSON.stringify(s)).not.toMatch(/"(tool|args)"/);
    expect(((s['actions'] as Obj[]) ?? []).some((a) => a['confirms'])).toBe(false);
  });

  it('se maneja con el teclado: Aceptar y Descartar son botones alcanzables y emiten solo el recomendacion_id', async () => {
    const s = tarjeta();
    const { enviados } = montar(s);
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Aceptar' })).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Descartar' })).toHaveFocus();
    await userEvent.keyboard(' ');
    expect(enviados.map((m) => (m.type === 'ui.action' ? m.action_id : m.type))).toEqual(['aceptar', 'descartar']);
    for (const m of enviados) {
      expect(m).toMatchObject({ type: 'ui.action', intent_id: s['intent_id'], recomendacion_id: (s['data'] as Obj)['recomendacion_id'] });
      expect(Object.keys(m)).not.toEqual(expect.arrayContaining(['tool']));
      expect(JSON.stringify(m)).not.toMatch(/"(tool|args|confirmation)"/);
      expect(validarMensajeCliente(m).ok).toBe(true);
    }
  });

  it('un sobre con consejo que lleva dígitos no se dibuja: el contrato lo rechaza', () => {
    const { container } = montar(conData(tarjeta(), { consejo: 'Esperá 3 días.' }));
    expect(container.querySelector('[data-componente="Recommendation"]')).toBeNull();
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('sin evidencia el sobre no es válido y no se dibuja', () => {
    const { container } = montar(conData(tarjeta(), { evidencia: [] }));
    expect(container.querySelector('[data-componente="Recommendation"]')).toBeNull();
  });
});

describe('catalogo /componentes', () => {
  it('dibuja los diez componentes y rotula el que sale de la ronda del especialista', () => {
    const { container } = render(<Catalogo ejemplos={ejemplos.map((e) => ({ ...e, sobre: JSON.parse(JSON.stringify(e.sobre)) as Obj }))} />);
    expect(screen.getByText(/Los diez componentes del contrato/)).toBeInTheDocument();
    const rotulos = container.querySelectorAll('[data-origen="ronda"]');
    expect(rotulos).toHaveLength(1);
    expect(rotulos[0]).toHaveTextContent('Ronda del especialista de tesorería, iniciada por el servidor');
    expect(container.querySelector('[data-ejemplo="Recommendation"] [data-origen="ronda"]')).not.toBeNull();
    expect(container.querySelector('[data-origen="fuente_de_prueba"]')).toBeNull();
  });
});
