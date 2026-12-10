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
import type { AvisoParte, RespuestaCrearSesion } from '../lib/servidor/tipos';

// jsdom no implementa scrollIntoView.
Element.prototype.scrollIntoView = () => undefined;


const sesion = {
  recorridos: [...RECORRIDOS],
  guiones: catalogo(),
  credencialesDemo: { rol: 'supervisor', usuario: 'supervisor1', pin: 'x' },
  usuarios: [],
  modoReal: { disponible: false, activo: false },
} as unknown as RespuestaCrearSesion;

const estado = (cambios: Partial<EstadoApp> = {}): EstadoApp => ({ fase: 'lista', sesion, turnos: [], mesa: MESA_VACIA, traza: [], avisosMesa: [], ocupado: false, puedeReenviar: false, generacion: 1, parte: { estado: 'cargando' }, accionesHechas: [], especialistas: {}, especialistaActivo: 'tesoreria', especialistasOcupados: [], revisandoTodos: false, avisosEspecialista: {}, ...cambios });
const controladorFalso = () => ({ iniciarRecorrido: vi.fn().mockResolvedValue(undefined), enviarDesdeComponente: vi.fn(), accionarDesdeParte: vi.fn().mockResolvedValue(undefined), reintentarRevision: vi.fn().mockResolvedValue(undefined), reloj: Date.now }) as unknown as Controlador & { iniciarRecorrido: ReturnType<typeof vi.fn> };
const aviso = (id: string, prioridad: AvisoParte['prioridad'], area: string): AvisoParte => ({ id, prioridad, titulo: `Titulo ${id}`, porQue: 'Porque si', area, referencia: `ref-${id}`, acciones: [] });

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

describe('tesis en una linea sobre el parte', () => {
  it('el titular va en una linea y la muestra es un disclosure cerrado al abrir', () => {
    render(<Tesis />);
    expect(screen.getByRole('heading', { name: 'El modelo propone. La persona decide.' })).toBeInTheDocument();
    const d = document.querySelector('[data-muestra-desplegable]') as HTMLDetailsElement;
    expect(d).not.toBeNull();
    expect(d.open).toBe(false);
    expect(d.querySelector('summary')).toHaveTextContent('Ver el comprobante de muestra');
  });

  it('desplegar la muestra la abre (comprobante de muestra con marcadores, sin datos)', async () => {
    render(<Tesis />);
    const d = document.querySelector('[data-muestra-desplegable]') as HTMLDetailsElement;
    await userEvent.click(d.querySelector('summary')!);
    expect(d.open).toBe(true);
    expect(screen.getByRole('figure')).toHaveTextContent('MUESTRA');
  });

  it('en la mesa: tesis arriba y el parte debajo, sin el boton del recorrido', () => {
    render(<Mesa estado={estado()} controlador={controladorFalso()} visible />);
    expect(screen.getByRole('heading', { name: 'El modelo propone. La persona decide.' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Parte del día' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ver un egreso que pide supervisor' })).toBeNull();
  });

  it('en pantallas angostas la conversacion la muestra compacta con el conteo real y el boton que lleva al parte; en anchas no', async () => {
    const c = controladorFalso();
    const alVerParte = vi.fn();
    const { unmount } = render(<Conversacion estado={estado({ parte: { estado: 'listo', fecha: '31/03/2026', avisos: [aviso('a1', 'alta', 'Pagos a proveedores'), aviso('a2', 'media', 'Compras'), aviso('a3', 'media', 'Compras')] } })} controlador={c} contextoRecorrido={undefined} tesisCompacta alVerParte={alVerParte} />);
    expect(screen.getByText(/El modelo propone\./)).toBeInTheDocument();
    expect(screen.queryByRole('figure')).toBeNull();
    expect(screen.queryByRole('heading', { name: /El modelo propone/ })).toBeNull();
    expect(screen.getByText('Revisión automática: 3 avisos en 2 áreas.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Ver el parte del día' }));
    expect(alVerParte).toHaveBeenCalledTimes(1);
    unmount();
    render(<Conversacion estado={estado()} controlador={c} contextoRecorrido={undefined} />);
    expect(screen.queryByText(/El modelo propone\./)).toBeNull();
  });

  it('sin avisos o sin parte listo no hay boton para ver el parte', () => {
    render(<Conversacion estado={estado({ parte: { estado: 'listo', fecha: '31/03/2026', avisos: [] } })} controlador={controladorFalso()} contextoRecorrido={undefined} tesisCompacta alVerParte={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Ver el parte del día' })).toBeNull();
    expect(screen.getByText('Revisión automática: sin novedades.')).toBeInTheDocument();
  });

  it('la tesis desaparece cuando la mesa deja de estar vacia y el parte queda plegado arriba', () => {
    const conAviso = estado({ avisosMesa: [{ codigo: 'CONFIRMACION_REPETIDA', mensaje: 'Repetida' }], parte: { estado: 'listo', fecha: '31/03/2026', avisos: [aviso('a1', 'alta', 'Compras')] } });
    expect(mesaVacia(estado())).toBe(true);
    expect(mesaVacia(conAviso)).toBe(false);
    render(<Mesa estado={conAviso} controlador={controladorFalso()} visible />);
    expect(screen.queryByText(/El modelo propone\./)).toBeNull();
    const parte = document.querySelector('[data-parte] details') as HTMLDetailsElement;
    expect(parte.open).toBe(false);
    expect(parte.querySelector('[data-resumen-plegado]')).toHaveTextContent('1 aviso');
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

