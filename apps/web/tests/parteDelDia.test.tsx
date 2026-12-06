import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { contarParte, estaHecho, ParteDelDia } from '../components/app/ParteDelDia';
import type { EstadoParte } from '../lib/cliente/controlador';
import type { AccionAviso, AvisoParte } from '../lib/servidor/tipos';

const pagar = (id: string): AccionAviso => ({ id: `${id}#0`, tipo: 'preparar', etiqueta: 'Preparar el pago', tool: 'preparar_pago_proveedor', args: { proveedor_id: 'prv_03', facturas: ['0002-1'], medio: 'transferencia' }, rol: 'gerente', detalle: 'a Papelera Central, por transferencia' });
const ver = (id: string): AccionAviso => ({ id: `${id}#0`, tipo: 'ver', etiqueta: 'Ver el detalle', tool: 'estado_cuenta_cliente', args: { cliente_id: 'cli_07' }, rol: 'lectura' });
const aviso = (id: string, prioridad: AvisoParte['prioridad'], area: string, acciones: AccionAviso[]): AvisoParte => ({ id, prioridad, titulo: `Aviso ${id}`, porQue: `Porque ${id}`, area, referencia: `ref-${id}`, acciones });

const AVISOS: AvisoParte[] = [
  aviso('p1', 'alta', 'Pagos a proveedores', [pagar('p1')]),
  aviso('p2', 'alta', 'Clientes y cobranzas', [ver('p2')]),
  aviso('p3', 'media', 'Pagos a proveedores', [pagar('p3')]),
];
const listo = (avisos: AvisoParte[]): EstadoParte => ({ estado: 'listo', fecha: '31/03/2026', avisos });

function pintar(parte: EstadoParte, extra: Partial<Parameters<typeof ParteDelDia>[0]> = {}) {
  const alAccionar = vi.fn();
  const alReintentar = vi.fn();
  render(<ParteDelDia parte={parte} hechas={[]} ocupado={false} accionEnCurso={undefined} plegado={false} alAccionar={alAccionar} alReintentar={alReintentar} {...extra} />);
  return { alAccionar, alReintentar };
}

describe('parte del dia: encabezado, grupos y conteos', () => {
  it('es una region con nombre, con la fecha del servidor y una oracion con conteos reales', () => {
    pintar(listo(AVISOS));
    const region = screen.getByRole('region', { name: 'Parte del día' });
    expect(region).toHaveTextContent('31/03/2026');
    expect(screen.getByText(/Revisión automática: 3 avisos en 2 áreas\./)).toHaveTextContent('La revisión no escribió nada.');
  });

  it('lleva UNA sola etiqueta de procedencia, "calculado por el servidor", en el encabezado y no en cada fila', () => {
    pintar(listo(AVISOS));
    const marcas = document.querySelectorAll('[data-procedencia]');
    expect(marcas).toHaveLength(1);
    expect(marcas[0]).toHaveAttribute('data-procedencia', 'servidor');
    expect(marcas[0]).toHaveTextContent('calculado por el servidor');
  });

  it('agrupa por prioridad con su conteo, cada grupo es una lista con encabezado y los vacios no se muestran', () => {
    pintar(listo(AVISOS));
    const alta = screen.getByRole('list', { name: /Prioridad alta/ });
    expect(within(alta).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByRole('heading', { name: 'Prioridad alta (2)' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Prioridad media (1)' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Prioridad baja/ })).toBeNull();
    expect(screen.queryByRole('list', { name: /Prioridad baja/ })).toBeNull();
  });

  it('la prioridad esta escrita como texto en el margen de cada aviso', () => {
    pintar(listo(AVISOS));
    const margenes = [...document.querySelectorAll('[data-margen]')].map((m) => m.textContent);
    expect(margenes).toEqual(['Alta prioridad', 'Alta prioridad', 'Media prioridad']);
    // La regla usa rechazo / papel / tenue, nunca los colores de procedencia.
    const clases = [...document.querySelectorAll('[data-margen]')].map((m) => m.className).join(' ');
    expect(clases).toMatch(/border-rechazo/);
    expect(clases).toMatch(/border-papel/);
    expect(clases).not.toMatch(/servidor|persona|modelo/);
  });

  it('cada aviso trae titulo, el porque y una linea con referencia y area', () => {
    pintar(listo(AVISOS));
    const fila = document.querySelector('[data-aviso-parte="p1"]') as HTMLElement;
    expect(within(fila).getByRole('heading', { name: 'Aviso p1' })).toBeInTheDocument();
    expect(fila).toHaveTextContent('Porque p1');
    expect(fila).toHaveTextContent('ref-p1 · Pagos a proveedores');
  });

  it('contarParte deriva todo de los avisos recibidos', () => {
    expect(contarParte(AVISOS)).toEqual({ avisos: 3, areas: 2, hechos: 0 });
    expect(contarParte(AVISOS, ['p1#0'])).toEqual({ avisos: 3, areas: 2, hechos: 1 });
  });
});

describe('parte del dia: acciones', () => {
  it('el nombre accesible de cada boton incluye el titulo del aviso, y el verbo es el exacto', () => {
    pintar(listo(AVISOS));
    expect(screen.getByRole('button', { name: 'Preparar el pago: Aviso p1' })).toHaveTextContent('Preparar el pago');
    expect(screen.getByRole('button', { name: 'Ver el detalle: Aviso p2' })).toHaveTextContent('Ver el detalle');
  });

  it('las que preparan dicen con que rol corren; las de lectura no', () => {
    pintar(listo(AVISOS));
    const fila = document.querySelector('[data-aviso-parte="p1"]') as HTMLElement;
    expect(fila).toHaveTextContent('a Papelera Central, por transferencia · como gerente');
    expect(document.querySelector('[data-aviso-parte="p2"]')).not.toHaveTextContent(/como /);
  });

  it('tocar el boton manda la accion y el aviso tal como los dio el servidor', async () => {
    const { alAccionar } = pintar(listo(AVISOS));
    await userEvent.click(screen.getByRole('button', { name: 'Preparar el pago: Aviso p1' }));
    expect(alAccionar).toHaveBeenCalledWith(AVISOS[0]!.acciones[0], AVISOS[0]);
  });

  it('con una accion en curso ese asiento queda ocupado y todos los botones se deshabilitan', () => {
    pintar(listo(AVISOS), { ocupado: true, accionEnCurso: 'p1#0' });
    const fila = document.querySelector('[data-aviso-parte="p1"]') as HTMLElement;
    expect(fila).toHaveAttribute('aria-busy', 'true');
    expect(fila).toHaveTextContent('Preparando…');
    expect(document.querySelector('[data-aviso-parte="p3"]')).not.toHaveAttribute('aria-busy');
    for (const b of screen.getAllByRole('button')) if (b.hasAttribute('data-accion')) expect(b).toBeDisabled();
  });

  it('con varias acciones en un aviso el nombre accesible suma el detalle para distinguirlas', () => {
    const a = pagar('s');
    const b = { ...pagar('s'), id: 's#1', detalle: 'a Otra SA, por transferencia' };
    pintar(listo([aviso('s', 'alta', 'Compras', [a, b])]));
    expect(screen.getByRole('button', { name: 'Preparar el pago: Aviso s (a Papelera Central, por transferencia)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Preparar el pago: Aviso s (a Otra SA, por transferencia)' })).toBeInTheDocument();
  });
});

describe('parte del dia: Hecho', () => {
  it('no aparece sin una confirmacion real: el boton sigue ahi', () => {
    pintar(listo(AVISOS));
    expect(screen.queryByText('Hecho')).toBeNull();
    expect(document.querySelector('[data-hecho="true"]')).toBeNull();
  });

  it('con la accion confirmada muestra "Hecho" como texto en lugar del boton y cuenta en el resumen plegado', () => {
    pintar(listo(AVISOS), { hechas: ['p1#0'], plegado: true });
    const fila = document.querySelector('[data-aviso-parte="p1"]') as HTMLElement;
    expect(fila).toHaveAttribute('data-hecho', 'true');
    expect(within(fila).getByText('Hecho', { exact: false })).toBeInTheDocument();
    expect(within(fila).queryByRole('button')).toBeNull();
    expect(document.querySelector('[data-resumen-plegado]')).toHaveTextContent('3 avisos · 1 hecho');
    expect(estaHecho(AVISOS[0]!, ['p1#0'])).toBe(true);
    // Una lectura nunca cuenta como hecha.
    expect(estaHecho(AVISOS[1]!, ['p2#0'])).toBe(false);
  });

  it('plegado muestra solo el encabezado con el conteo y se vuelve a abrir con un toque', async () => {
    pintar(listo(AVISOS), { plegado: true });
    const detalles = document.querySelector('[data-parte] details') as HTMLDetailsElement;
    expect(detalles.open).toBe(false);
    await userEvent.click(screen.getByText('Volver al parte'));
    expect(detalles.open).toBe(true);
  });
});

describe('parte del dia: estados', () => {
  it('cargando: texto de estado, sin esqueletos', () => {
    pintar({ estado: 'cargando' });
    expect(screen.getByRole('status')).toHaveTextContent('Revisando las áreas…');
    expect(document.querySelector('[class*="animate-pulse"]')).toBeNull();
  });

  it('error: dice que paso y ofrece "Reintentar la revision"', async () => {
    const { alReintentar } = pintar({ estado: 'error', mensaje: 'No se pudo conectar con el servidor.' });
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudo hacer la revisión automática.');
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudo conectar con el servidor.');
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar la revisión' }));
    expect(alReintentar).toHaveBeenCalledTimes(1);
  });

  it('cero avisos: "Sin novedades"', () => {
    pintar(listo([]));
    expect(screen.getByText('Sin novedades: la revisión no encontró nada para atender.')).toBeInTheDocument();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('nunca atribuye los avisos a un modelo ni a la IA', () => {
    pintar(listo(AVISOS));
    const t = screen.getByRole('region', { name: 'Parte del día' }).textContent ?? '';
    expect(t).not.toMatch(/razon|analiz|decidi|inteligencia|\bIA\b/i);
    expect(t).toMatch(/no interviene ningún modelo/);
  });
});
