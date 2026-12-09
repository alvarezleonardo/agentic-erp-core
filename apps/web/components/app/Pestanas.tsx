'use client';

import { useRef, type KeyboardEvent } from 'react';
import { cn } from '@/lib/utils';

export type IdPestana = 'conversacion' | 'mesa' | 'auditoria';

const PESTANAS: { id: IdPestana; texto: string }[] = [
  { id: 'conversacion', texto: 'Conversación' },
  { id: 'mesa', texto: 'Mesa' },
  { id: 'auditoria', texto: 'Auditoría' },
];

/** Pestanas de las pantallas angostas (patron tabs con flechas). Marcan con una palabra lo que llego a una pestana que no se ve. */
export function Pestanas({ activa, novedades, alCambiar }: { activa: IdPestana; novedades: Record<IdPestana, boolean>; alCambiar: (id: IdPestana) => void }) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});

  function alTeclear(e: KeyboardEvent<HTMLButtonElement>, i: number): void {
    const paso = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      const destino = PESTANAS[e.key === 'Home' ? 0 : PESTANAS.length - 1]!;
      alCambiar(destino.id);
      refs.current[destino.id]?.focus();
      return;
    }
    if (!paso) return;
    e.preventDefault();
    const destino = PESTANAS[(i + paso + PESTANAS.length) % PESTANAS.length]!;
    alCambiar(destino.id);
    refs.current[destino.id]?.focus();
  }

  return (
    <div role="tablist" aria-label="Secciones" className="grid grid-cols-3 border-b border-trazo bg-superficie lg:hidden">
      {PESTANAS.map((p, i) => {
        const seleccionada = p.id === activa;
        return (
          <button
            key={p.id}
            ref={(el) => {
              refs.current[p.id] = el;
            }}
            role="tab"
            id={`pestana-${p.id}`}
            type="button"
            aria-selected={seleccionada}
            aria-controls={`panel-${p.id}`}
            tabIndex={seleccionada ? 0 : -1}
            data-novedad={novedades[p.id] && !seleccionada}
            onClick={() => alCambiar(p.id)}
            onKeyDown={(e) => alTeclear(e, i)}
            className={cn('min-h-12 cursor-pointer border-b-[3px] px-2 py-2 text-sm font-semibold transition-colors', seleccionada ? 'border-servidor text-tinta' : 'border-transparent text-tenue hover:text-tinta')}
          >
            {p.texto}
            {novedades[p.id] && !seleccionada ? (
              <>
                <span aria-hidden="true" className="ml-1.5 inline-block size-2 rounded-full bg-modelo align-middle" />
                <span className="sr-only"> (hay novedades)</span>
              </>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
