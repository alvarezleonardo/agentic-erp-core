'use client';

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { agruparPorArea, filtrarCatalogo } from '@/lib/cliente/frases';
import type { EntradaCatalogo } from '@/lib/servidor/catalogo';
import { cn } from '@/lib/utils';

/**
 * Entrada de la conversacion: un cuadro de texto con catalogo de frases buscable, agrupado por area y operable con
 * teclado (patron combobox con lista: flechas para moverse, Enter para mandar, Esc para cerrar).
 * El texto libre tambien se manda: si no coincide con una frase, el servidor avisa y se sugieren frases parecidas.
 */
export function EntradaFrase({ catalogo, deshabilitada, alEnviar }: { catalogo: readonly EntradaCatalogo[]; deshabilitada: boolean; alEnviar: (texto: string) => void }) {
  const id = useId();
  const [texto, setTexto] = useState('');
  const [abierta, setAbierta] = useState(false);
  const [activa, setActiva] = useState(-1);
  const entrada = useRef<HTMLInputElement>(null);
  const lista = useRef<HTMLUListElement>(null);

  const visibles = useMemo(() => filtrarCatalogo(catalogo, texto), [catalogo, texto]);
  const grupos = useMemo(() => agruparPorArea(visibles), [visibles]);
  const planas = useMemo(() => grupos.flatMap((g) => g.entradas), [grupos]);
  const listaId = `${id}-lista`;
  const opcionId = (i: number): string => `${id}-op-${i}`;

  useEffect(() => {
    setActiva(-1);
  }, [texto]);

  // La opcion activa siempre queda a la vista dentro de la lista con scroll.
  useEffect(() => {
    if (activa >= 0) document.getElementById(opcionId(activa))?.scrollIntoView({ block: 'nearest' });
  }, [activa]);

  function mandar(t: string): void {
    const limpio = t.trim();
    if (!limpio || deshabilitada) return;
    alEnviar(limpio);
    setTexto('');
    setAbierta(false);
    setActiva(-1);
  }

  function alTeclear(e: KeyboardEvent<HTMLInputElement>): void {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!abierta) setAbierta(true);
      setActiva((a) => (planas.length === 0 ? -1 : (a + 1) % planas.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!abierta) setAbierta(true);
      setActiva((a) => (planas.length === 0 ? -1 : a <= 0 ? planas.length - 1 : a - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const elegida = abierta && activa >= 0 ? planas[activa] : undefined;
      mandar(elegida ? elegida.texto : texto);
    } else if (e.key === 'Escape' && abierta) {
      e.preventDefault();
      setAbierta(false);
      setActiva(-1);
    }
  }

  let indice = -1;
  return (
    <form
      className="relative"
      onSubmit={(e) => {
        e.preventDefault();
        mandar(texto);
      }}
    >
      {abierta ? (
        <div className="absolute right-0 bottom-full left-0 z-20 mb-2 overflow-hidden rounded-lg border border-trazo bg-superficie shadow-elevada">
          {planas.length === 0 ? (
            <p className="p-3 text-sm text-tenue" role="status">
              Ninguna frase del catálogo coincide con lo que escribiste. Con Enter la mando igual y el servidor te dice si la entiende.
            </p>
          ) : (
            <ul id={listaId} ref={lista} role="listbox" aria-label="Frases del catálogo" className="max-h-72 overflow-y-auto p-1.5">
              {grupos.map((g) => (
                <li key={g.area} role="presentation">
                  <p id={`${id}-g-${g.area}`} className="px-2.5 pt-2.5 pb-1 text-xs font-semibold tracking-wide text-tenue uppercase">
                    {g.etiqueta}
                  </p>
                  <ul role="group" aria-labelledby={`${id}-g-${g.area}`}>
                    {g.entradas.map((e) => {
                      indice++;
                      const i = indice;
                      return (
                        <li
                          key={e.id}
                          id={opcionId(i)}
                          role="option"
                          aria-selected={i === activa}
                          data-frase-id={e.id}
                          // mousedown no le saca el foco al cuadro de texto.
                          onMouseDown={(ev) => ev.preventDefault()}
                          onClick={() => mandar(e.texto)}
                          onMouseMove={() => setActiva(i)}
                          className={cn('flex cursor-pointer flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md px-2.5 py-2 text-sm', i === activa ? 'bg-servidor-f text-tinta' : 'transition-colors hover:bg-hundido active:bg-trazo')}
                        >
                          <span>{e.texto}</span>
                          <span className="chip text-micro">
                            {e.rol}
                            {e.stepUp ? ' · pide supervisor' : ''}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
      <Label htmlFor={`${id}-texto`} className="mb-1.5 block text-sm text-tenue">
        Escribí un pedido o elegí una frase del catálogo
      </Label>
      <div className="flex gap-2">
        <input
          ref={entrada}
          id={`${id}-texto`}
          role="combobox"
          data-composer-texto
          aria-expanded={abierta}
          aria-controls={abierta && planas.length > 0 ? listaId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={abierta && activa >= 0 ? opcionId(activa) : undefined}
          autoComplete="off"
          spellCheck={false}
          disabled={deshabilitada}
          value={texto}
          placeholder="Por ejemplo: resumen del día"
          onChange={(e) => {
            setTexto(e.target.value);
            setAbierta(true);
          }}
          onFocus={() => setAbierta(true)}
          onBlur={() => setAbierta(false)}
          onKeyDown={alTeclear}
          className="min-h-11 min-w-0 flex-1 rounded-md border border-borde bg-superficie px-3.5 py-2 text-base text-tinta shadow-tarjeta transition-colors placeholder:text-tenue hover:border-tinta/60 disabled:cursor-not-allowed disabled:opacity-50"
        />
        <Button variant="secondary" className="min-h-11" aria-expanded={abierta} aria-label="Ver catálogo de frases" aria-controls={listaId} onMouseDown={(e) => e.preventDefault()} onClick={() => (abierta ? setAbierta(false) : (setAbierta(true), entrada.current?.focus()))}>
          Frases
        </Button>
        <Button type="submit" variant="primary" className="min-h-11 px-5" disabled={deshabilitada || texto.trim() === ''}>
          Enviar
        </Button>
      </div>
    </form>
  );
}
