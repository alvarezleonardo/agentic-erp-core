import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CintaAuditoria } from '../components/app/CintaAuditoria';
import { Conversacion } from '../components/app/Conversacion';
import { Mesa } from '../components/app/Mesa';
import { ComprobanteDeMuestra, mesaVacia, Tesis } from '../components/app/Tesis';
import type { Controlador, EstadoApp } from '../lib/cliente/controlador';
import { MESA_VACIA } from '../lib/cliente/mesa';
import { catalogo, RECORRIDOS } from '../lib/servidor/catalogo';
import type { RespuestaCrearSesion } from '../lib/servidor/tipos';

// jsdom no implementa scrollIntoView.
Element.prototype.scrollIntoView = () => undefined;

const principal = RECORRIDOS.find((r) => r.id === 'egreso-con-supervisor')!;

const sesion = {
  recorridos: [...RECORRIDOS],
  guiones: catalogo(),
  credencialesDemo: { rol: 'supervisor', usuario: 'supervisor1', pin: 'x' },
  usuarios: [],
  modoReal: { disponible: false, activo: false },
} as unknown as RespuestaCrearSesion;

const estado = (cambios: Partial<EstadoApp> = {}): EstadoApp => ({ fase: 'lista', sesion, turnos: [], mesa: MESA_VACIA, traza: [], avisosMesa: [], ocupado: false, puedeReenviar: false, generacion: 1, ...cambios });
const controladorFalso = () => ({ iniciarRecorrido: vi.fn().mockResolvedValue(undefined), enviarDesdeComponente: vi.fn(), reloj: Date.now }) as unknown as Controlador & { iniciarRecorrido: ReturnType<typeof vi.fn> };

describe('comprobante de muestra', () => {
  it('no muestra ninguna cifra ni dato inventado: solo marcadores, y se declara muestra', () => {
    render(<ComprobanteDeMuestra />);
    const fig = screen.getByRole('figure');
    expect(fig.textContent).not.toMatch(/\d/);
    expect(fig).toHaveTextContent('USD ···,··');
    expect(fig).toHaveTextContent('prop_····');
    expect(fig).toHaveTextContent('MUESTRA');
    expect(fig).toHaveTextContent('calculado por el servidor');
    expect(fig).toHaveTextContent('escrita por vos');
    expect(fig).toHaveTextContent('el modelo no ve el token ni la credencial');
    expect(fig.querySelector('figcaption')).not.toBeNull();
    expect(fig.closest('[aria-hidden="true"]')).toBeNull();
  });

  it('no tiene nada operable: ni botones, ni campos, ni enlaces', () => {
    render(<ComprobanteDeMuestra />);
    const fig = screen.getByRole('figure');
    expect(screen.queryByRole('button')).toBeNull();
    expect(fig.querySelectorAll('button, input, textarea, select, a, [tabindex], [role="button"]')).toHaveLength(0);
    expect(fig).toHaveTextContent('Confirmar');
  });
});

describe('tesis de la mesa vacia', () => {
  it('la accion principal inicia el recorrido del egreso con supervisor', async () => {
    const alIniciar = vi.fn();
    render(<Tesis recorrido={principal} ocupado={false} alIniciar={alIniciar} />);
    await userEvent.click(screen.getByRole('button', { name: 'Ver un egreso que pide supervisor' }));
    expect(alIniciar).toHaveBeenCalledWith(principal);
  });

  it('en la mesa, la accion llama al mismo camino del controlador que el boton de la lista', async () => {
    const c = controladorFalso();
    render(<Mesa estado={estado()} controlador={c} visible />);
    expect(screen.getByRole('heading', { name: /El modelo propone\.\s*La persona decide\./ })).toBeInTheDocument();
    expect(screen.getByRole('figure')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Ver un egreso que pide supervisor' }));
    expect(c.iniciarRecorrido).toHaveBeenCalledWith(principal);
  });

  it('la accion se deshabilita mientras hay un turno en curso', () => {
    render(<Tesis recorrido={principal} ocupado alIniciar={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Ver un egreso que pide supervisor' })).toBeDisabled();
  });

  it('en pantallas angostas la conversacion la muestra compacta, sin muestra ni segundo titular; en anchas no', async () => {
    const c = controladorFalso();
    const { unmount } = render(<Conversacion estado={estado()} controlador={c} contextoRecorrido={undefined} tesisCompacta />);
    expect(screen.getByText(/El modelo propone\./)).toBeInTheDocument();
    expect(screen.queryByRole('figure')).toBeNull();
    expect(screen.queryByRole('heading', { name: /El modelo propone/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Ver un egreso que pide supervisor' }));
    expect(c.iniciarRecorrido).toHaveBeenCalledWith(principal);
    unmount();
    render(<Conversacion estado={estado()} controlador={c} contextoRecorrido={undefined} />);
    expect(screen.queryByText(/El modelo propone\./)).toBeNull();
  });

  it('desaparece cuando la mesa deja de estar vacia', () => {
    const conAviso = estado({ avisosMesa: [{ codigo: 'CONFIRMACION_REPETIDA', mensaje: 'Repetida' }] });
    expect(mesaVacia(estado())).toBe(true);
    expect(mesaVacia(conAviso)).toBe(false);
    render(<Mesa estado={conAviso} controlador={controladorFalso()} visible />);
    expect(screen.queryByRole('figure')).toBeNull();
    expect(screen.queryByText(/El modelo propone\./)).toBeNull();
  });
});

describe('recorridos guiados', () => {
  it('cada boton lleva titulo, una linea de que demuestra y el rol, y su nombre empieza con el titulo', () => {
    render(<Conversacion estado={estado()} controlador={controladorFalso()} contextoRecorrido={undefined} />);
    for (const r of RECORRIDOS) {
      const boton = screen.getByRole('button', { name: new RegExp(`^${r.titulo}`) });
      expect(boton).toHaveTextContent(r.demuestra);
      expect(boton).toHaveTextContent(`rol: ${r.rol}`);
      expect(r.demuestra.length).toBeLessThan(70);
    }
  });
});

describe('garantias en la cinta de auditoria', () => {
  const resumen = (e: EstadoApp) => {
    const { unmount } = render(<CintaAuditoria estado={e} modo="panel" />);
    return { el: document.querySelector('[data-resumen-garantias]') as HTMLElement, unmount };
  };

  it('sin verificar todavia va en tenue, nunca en verde', () => {
    const { el } = resumen(estado());
    expect(el).toHaveTextContent('Garantías sin verificar todavía');
    expect(el).toHaveClass('text-tenue');
    expect(el).not.toHaveClass('text-ok');
    expect(el).not.toHaveClass('text-rechazo');
  });

  it('verde solo cuando se verificaron y se cumplen; rojo si alguna falla', () => {
    const g = (todasOk: boolean) => estado({ garantias: { todasOk, escriturasConfirmadas: 0, llamadasAlModelo: 0, turnos: 1, garantias: [{ id: 'a', texto: 'Una garantía', ok: todasOk }] } as EstadoApp['garantias'] });
    const ok = resumen(g(true));
    expect(ok.el).toHaveClass('text-ok');
    ok.unmount();
    expect(resumen(g(false)).el).toHaveClass('text-rechazo');
  });
});

