import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { EntradaFrase } from '../components/app/EntradaFrase';
import { Pestanas } from '../components/app/Pestanas';
import { textoModoReal } from '../components/app/Cabecera';
import { catalogo } from '../lib/servidor/catalogo';

// jsdom no implementa scrollIntoView.
Element.prototype.scrollIntoView = () => undefined;

describe('EntradaFrase (combobox del catalogo)', () => {
  const montar = (deshabilitada = false) => {
    const alEnviar = vi.fn();
    render(<EntradaFrase catalogo={catalogo()} deshabilitada={deshabilitada} alEnviar={alEnviar} />);
    return { alEnviar, caja: screen.getByRole('combobox', { name: /Escribí un pedido/ }) };
  };

  it('al enfocar muestra el catalogo agrupado por area, con grupos con nombre', async () => {
    const { caja } = montar();
    await userEvent.click(caja);
    expect(caja).toHaveAttribute('aria-expanded', 'true');
    const lista = screen.getByRole('listbox', { name: 'Frases del catálogo' });
    expect(within(lista).getAllByRole('group').length).toBeGreaterThan(5);
    expect(within(lista).getAllByRole('option').length).toBe(catalogo().length);
  });

  it('escribir filtra, y flechas + Enter mandan la frase elegida', async () => {
    const { caja, alEnviar } = montar();
    await userEvent.type(caja, 'cuanto vendimos');
    const opciones = screen.getAllByRole('option');
    expect(opciones.length).toBeLessThan(5);
    await userEvent.keyboard('{ArrowDown}');
    expect(caja).toHaveAttribute('aria-activedescendant', opciones[0]!.id);
    await userEvent.keyboard('{Enter}');
    expect(alEnviar).toHaveBeenCalledWith('cuánto vendimos este mes');
    expect(caja).toHaveValue('');
  });

  it('Enter sin opcion activa manda el texto libre; Escape cierra la lista; sin coincidencias lo dice', async () => {
    const { caja, alEnviar } = montar();
    await userEvent.type(caja, 'frase inventada');
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByRole('status')).toHaveTextContent('Ninguna frase del catálogo coincide');
    await userEvent.keyboard('{Escape}');
    expect(caja).toHaveAttribute('aria-expanded', 'false');
    await userEvent.keyboard('{Enter}');
    expect(alEnviar).toHaveBeenCalledWith('frase inventada');
  });

  it('con un turno en curso no deja mandar', async () => {
    const { caja, alEnviar } = montar(true);
    expect(caja).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Enviar' })).toBeDisabled();
    expect(alEnviar).not.toHaveBeenCalled();
  });
});

describe('Pestanas', () => {
  it('marca con una palabra lo que llego a una pestana que no se ve y navega con flechas', async () => {
    const alCambiar = vi.fn();
    render(<Pestanas activa="conversacion" novedades={{ conversacion: true, mesa: true, auditoria: false }} alCambiar={alCambiar} />);
    expect(screen.getByRole('tab', { name: /Mesa.*hay novedades/ })).toBeInTheDocument();
    // La pestana que se esta viendo no se marca aunque tenga cambios.
    expect(screen.getByRole('tab', { name: 'Conversación' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Auditoría' })).toBeInTheDocument();
    screen.getByRole('tab', { name: 'Conversación' }).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(alCambiar).toHaveBeenCalledWith('mesa');
  });
});

describe('indicador de modo real', () => {
  it('sin modo real dice que esta deshabilitado en la demo publica y no ofrece ningun control', () => {
    expect(textoModoReal({ disponible: false, activo: false })).toBe('LLM real: deshabilitado en la demo pública');
    expect(textoModoReal(undefined)).toBe('LLM real: deshabilitado en la demo pública');
    expect(textoModoReal({ disponible: true, activo: true })).toContain('activo');
  });
});
