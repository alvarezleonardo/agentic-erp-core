import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it, vi, type Mock } from 'vitest';
import { Especialistas } from '../components/app/Especialistas';
import { MESA_VACIA } from '../lib/cliente/mesa';
import type { Controlador, EstadoApp } from '../lib/cliente/controlador';
import { generarEjemplosCompletos } from '../lib/servidor/ejemplos';
import type { VistaEspecialista } from '../lib/servidor/tipos';

type Obj = Record<string, unknown>;

let sobre: Obj = {};
beforeAll(async () => {
  sobre = (await generarEjemplosCompletos()).find((e) => e.componente === 'Recommendation')!.sobre;
});

const memoria = (recuerdos: VistaEspecialista['memoria']['recuerdos'] = []): VistaEspecialista['memoria'] => ({
  recuerdos,
  preferencias: [{ clave: 'silencio_tras_rechazo_dias', etiqueta: 'Días sin repetir una recomendación descartada', valor: '14', porDefecto: true }],
});
const vista = (cambios: Partial<VistaEspecialista> = {}): VistaEspecialista => ({ nombre: 'tesoreria', titulo: 'Tesorería', estado: 'recomendacion', rondas: 1, modelo: 'guionado', silenciadas: [], silencioDias: 14, memoria: memoria(), recomendacion: { sobre, intentId: String(sobre['intent_id']), id: 'rec_1' }, ...cambios });
const LISTA = [
  { nombre: 'tesoreria', titulo: 'Tesorería' },
  { nombre: 'compras', titulo: 'Compras' },
  { nombre: 'gestion', titulo: 'Gestión' },
];
const sinRevisar = (e: { nombre: string; titulo: string }): VistaEspecialista => ({ nombre: e.nombre, titulo: e.titulo, estado: 'sin_revisar', rondas: 0, modelo: 'guionado', silenciadas: [], silencioDias: 0, memoria: memoria() });
/** `v` es la vista de tesoreria (el especialista abierto); los demas figuran sin revisar. `undefined`: la sesion todavia no informo nada. */
const estado = (v: VistaEspecialista | undefined, cambios: Partial<EstadoApp> = {}): EstadoApp =>
  ({
    fase: 'lista',
    sesion: { roles: ['lectura', 'operador', 'supervisor', 'gerente'], especialistas: LISTA },
    turnos: [],
    mesa: MESA_VACIA,
    traza: [],
    avisosMesa: [],
    ocupado: false,
    puedeReenviar: false,
    generacion: 1,
    parte: { estado: 'cargando' },
    accionesHechas: [],
    especialistas: v ? { tesoreria: v, ...Object.fromEntries(LISTA.slice(1).map((e) => [e.nombre, sinRevisar(e)])) } : {},
    especialistaActivo: 'tesoreria',
    especialistasOcupados: [],
    revisandoTodos: false,
    avisosEspecialista: {},
    ...cambios,
  }) as EstadoApp;
type Falso = Record<'accionarRecomendacion' | 'revisarEspecialista' | 'revisarTodos' | 'elegirEspecialista' | 'borrarMemoriaEspecialista' | 'elegirRolEspecialista', Mock>;
const controlador = (): Controlador & Falso =>
  ({ accionarRecomendacion: vi.fn().mockResolvedValue(undefined), revisarEspecialista: vi.fn().mockResolvedValue(undefined), revisarTodos: vi.fn().mockResolvedValue(undefined), elegirEspecialista: vi.fn().mockResolvedValue(undefined), borrarMemoriaEspecialista: vi.fn().mockResolvedValue(undefined), elegirRolEspecialista: vi.fn() }) as unknown as Controlador & Falso;

describe('especialistas en pantalla', () => {
  it('no dibuja nada hasta que el servidor informa su estado', () => {
    const { container } = render(<Especialistas estado={estado(undefined)} controlador={controlador()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('dice que trabajo solo, con rol de solo lectura y que no ejecuto nada, y rotula el modelo guionado', () => {
    render(<Especialistas estado={estado(vista())} controlador={controlador()} />);
    const region = screen.getByRole('region', { name: 'Especialistas' });
    expect(region).toHaveTextContent('Tesorería revisó al abrir la sesión');
    expect(region).toHaveTextContent('rol de solo lectura');
    expect(region).toHaveTextContent('No ejecuta nada');
    expect(region).toHaveTextContent('el modelo es un guion');
    expect(within(region).getAllByText('rondas iniciadas por el servidor, sin persona').length).toBeGreaterThan(0);
    // La recomendacion se dibuja con el componente de siempre, con la inflacion y su origen.
    expect(region.querySelector('[data-componente="Recommendation"]')).not.toBeNull();
    expect(region).toHaveTextContent('Inflación mensual');
    expect(region).toHaveTextContent('Banco Central de la República Argentina');
    expect(screen.queryByText(/todavía no ejecuta nada/)).toBeNull();
  });

  it('con un modelo real lo dice y no habla de guion', () => {
    render(<Especialistas estado={estado(vista({ modelo: 'real' }))} controlador={controlador()} />);
    expect(screen.getByRole('region', { name: 'Especialistas' })).toHaveTextContent('lo redactó un modelo real');
    expect(screen.queryByText(/es un guion/)).toBeNull();
  });

  it('Aceptar y Descartar mandan solo el recomendacion_id, con el rol elegido en el selector', async () => {
    const c = controlador();
    render(<Especialistas estado={estado(vista(), { rolEspecialista: 'gerente' })} controlador={c} />);
    const grupo = screen.getByRole('group', { name: 'Aceptar o descartar como' });
    expect(within(grupo).getByRole('radio', { name: 'gerente' })).toBeChecked();
    expect(within(grupo).getAllByRole('radio').map((r) => r.getAttribute('value'))).toEqual(['lectura', 'operador', 'supervisor', 'gerente']);
    await userEvent.click(within(grupo).getByRole('radio', { name: 'supervisor' }));
    expect(c.elegirRolEspecialista).toHaveBeenCalledWith('supervisor');
    await userEvent.click(screen.getByRole('button', { name: 'Aceptar' }));
    await userEvent.click(screen.getByRole('button', { name: 'Descartar' }));
    const enviados = c.accionarRecomendacion.mock.calls.map((x) => x[0] as Obj);
    expect(enviados.map((m) => m['action_id'])).toEqual(['aceptar', 'descartar']);
    for (const m of enviados) {
      expect(m['recomendacion_id']).toBe((sobre['data'] as Obj)['recomendacion_id']);
      expect(JSON.stringify(m)).not.toMatch(/"(tool|args|rol|role)"/);
    }
  });

  it('muestra el aviso del servidor cuando el rol no tiene permiso y la tarjeta sigue ahi', () => {
    render(<Especialistas estado={estado(vista(), { avisosEspecialista: { tesoreria: 'No tenés permiso para esa operación. No se hizo ningún cambio.' } })} controlador={controlador()} />);
    expect(document.querySelector('[data-aviso-especialista]')).toHaveTextContent('No tenés permiso para esa operación');
    expect(screen.getByRole('button', { name: 'Aceptar' })).toBeInTheDocument();
  });

  it('dice que una situacion quedo silenciada por un rechazo reciente, con el plazo que informo el servidor', () => {
    render(<Especialistas estado={estado(vista({ silenciadas: [{ situacion: 'deposito_con_diferencia', etiqueta: 'Depósito con diferencia' }], silencioDias: 7 }))} controlador={controlador()} />);
    expect(document.querySelector('[data-silenciadas]')).toHaveTextContent('Silenciada por un rechazo reciente (menos de 7 días), no se repite: Depósito con diferencia');
  });

  it('con todo silenciado explica que no consulto al modelo y deja revisar de nuevo', async () => {
    const c = controlador();
    render(<Especialistas estado={estado(vista({ estado: 'silenciadas', recomendacion: undefined, silenciadas: [{ situacion: 'pesos_sin_uso', etiqueta: 'Pesos sin uso' }] }))} controlador={c} />);
    expect(screen.getByText(/Todo lo que detectó el servidor lo descartaste hace menos de 14 días/)).toHaveTextContent('no consultó al modelo');
    expect(screen.queryByRole('button', { name: 'Aceptar' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Revisar de nuevo' }));
    expect(c.revisarEspecialista).toHaveBeenCalledWith('tesoreria');
  });

  it('mientras revisa en segundo plano avisa y no deja pedir otra revision', () => {
    render(<Especialistas estado={estado(vista({ estado: 'revisando', recomendacion: undefined }))} controlador={controlador()} />);
    expect(screen.getByRole('status')).toHaveTextContent('de tesorería está revisando');
    expect(screen.getByRole('button', { name: 'Revisar de nuevo' })).toBeDisabled();
  });

  it('lo que recuerda: situacion, fecha y desenlace, preferencias, y un boton que borra', async () => {
    const c = controlador();
    const recuerdos = [{ situacion: 'deposito_con_diferencia', etiqueta: 'Depósito con diferencia', fecha: '31/03/2026', desenlace: 'rechazada' as const, tool: 'conciliar_depositos' }];
    render(<Especialistas estado={estado(vista({ memoria: memoria(recuerdos) }))} controlador={c} />);
    const detalle = document.querySelector('[data-memoria]') as HTMLElement;
    expect(detalle).toHaveTextContent('Lo que recuerda el especialista (1)');
    const fila = detalle.querySelector('[data-recuerdo="deposito_con_diferencia"]')!;
    expect(fila).toHaveTextContent('Depósito con diferencia');
    expect(fila).toHaveTextContent('31/03/2026');
    expect(fila).toHaveTextContent('Descartada');
    expect(detalle.querySelector('[data-preferencia="silencio_tras_rechazo_dias"]')).toHaveTextContent('14 (por defecto)');
    expect(detalle).toHaveTextContent('No guarda texto libre ni montos');
    await userEvent.click(screen.getByRole('button', { name: 'Borrar lo que recuerda' }));
    expect(c.borrarMemoriaEspecialista).toHaveBeenCalledTimes(1);
  });

  it('sin nada que recordar lo dice', () => {
    render(<Especialistas estado={estado(vista({ estado: 'memoria_borrada', recomendacion: undefined }))} controlador={controlador()} />);
    expect(document.querySelector('[data-memoria-vacia]')).toHaveTextContent('Todavía no recuerda nada.');
    expect(screen.getByRole('button', { name: 'Borrar lo que recuerda' })).toBeDisabled();
  });

  it('el selector lista a todos los del catalogo con su estado en palabras, marca el abierto y abre el que se toca', async () => {
    const c = controlador();
    render(<Especialistas estado={estado(vista({ prioridad: 'alta' }))} controlador={c} />);
    const opciones = document.querySelectorAll('[data-especialista-opcion]');
    expect([...opciones].map((o) => o.getAttribute('data-especialista-opcion'))).toEqual(['tesoreria', 'compras', 'gestion']);
    const tesoreria = screen.getByRole('button', { name: /Tesorería/ });
    expect(tesoreria).toHaveAttribute('aria-current', 'true');
    expect(tesoreria).toHaveTextContent('Prioridad alta');
    const compras = screen.getByRole('button', { name: /Compras/ });
    expect(compras).not.toHaveAttribute('aria-current');
    expect(compras).toHaveTextContent('Sin revisar');
    await userEvent.click(compras);
    expect(c.elegirEspecialista).toHaveBeenCalledWith('compras');
  });

  it('un especialista sin revisar se abre con su texto y un Revisar; Revisar todos corre los que faltan y queda inactivo si no falta ninguno', async () => {
    const c = controlador();
    const { rerender } = render(<Especialistas estado={estado(vista(), { especialistaActivo: 'compras' })} controlador={c} />);
    expect(document.querySelector('[data-especialista-nombre="compras"]')).toHaveTextContent('Todavía no se revisó compras en esta sesión');
    await userEvent.click(screen.getByRole('button', { name: /^Revisar$/ }));
    expect(c.revisarEspecialista).toHaveBeenCalledWith('compras');
    expect(document.querySelector('[data-sin-revisar]')).toHaveTextContent('Sin revisar: 2');
    await userEvent.click(screen.getByRole('button', { name: 'Revisar todos' }));
    expect(c.revisarTodos).toHaveBeenCalledTimes(1);
    const todos = estado(vista());
    for (const e of LISTA.slice(1)) todos.especialistas[e.nombre] = { ...sinRevisar(e), estado: 'sin_novedades' };
    rerender(<Especialistas estado={todos} controlador={c} />);
    expect(screen.getByRole('button', { name: 'Revisar todos' })).toBeDisabled();
  });

  it('cada estado se dice con una palabra en el selector, no solo con color', () => {
    const casos: [Partial<VistaEspecialista>, string][] = [
      [{ estado: 'revisando' }, 'Revisando'],
      [{ estado: 'sin_situaciones' }, 'Sin novedades'],
      [{ estado: 'silenciadas' }, 'Silenciado por la memoria'],
      [{ estado: 'resuelta', desenlace: 'aceptada' }, 'Aceptada'],
      [{ estado: 'error' }, 'No se pudo revisar'],
    ];
    for (const [cambios, palabra] of casos) {
      const { unmount } = render(<Especialistas estado={estado(vista({ ...cambios, recomendacion: undefined }))} controlador={controlador()} />);
      expect(screen.getByRole('button', { name: /Tesorería/ })).toHaveTextContent(palabra);
      unmount();
    }
  });
});
