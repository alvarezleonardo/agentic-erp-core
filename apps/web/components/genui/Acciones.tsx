'use client';

import { Button, type VarianteBoton } from '@/components/ui/button';
import { mensajeAccion } from '@/lib/genui/mensajes';
import type { Accion, Emitir } from './tipos';

const VARIANTE: Record<Accion['kind'], VarianteBoton> = { primary: 'primary', secondary: 'secondary', ghost: 'ghost', danger: 'danger' };

/** Botones de las acciones del servidor, con su `label` y `kind`. Cada una emite un `ui.action`. */
export function Acciones({
  acciones,
  intentId,
  proposalId,
  recomendacionId,
  emitir,
  omitir = [],
  deshabilitadas = false,
  alAccionar,
}: {
  acciones: Accion[];
  intentId: string;
  proposalId?: string;
  /** Para una Recommendation: la pantalla devuelve solo este id, nunca tool ni args. */
  recomendacionId?: string;
  emitir: Emitir;
  /** Acciones que el componente maneja por su cuenta (p. ej. `confirmar`, `elegir`). */
  omitir?: string[];
  deshabilitadas?: boolean;
  alAccionar?: (accion: Accion) => void;
}) {
  const visibles = acciones.filter((a) => !omitir.includes(a.id));
  if (visibles.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" data-acciones>
      {visibles.map((a) => (
        <Button
          key={a.id}
          variant={VARIANTE[a.kind]}
          disabled={deshabilitadas}
          onClick={() => {
            void emitir(mensajeAccion({ intentId, accionId: a.id, ...(proposalId ? { proposalId } : {}), ...(recomendacionId ? { recomendacionId } : {}) }));
            alAccionar?.(a);
          }}
        >
          {a.label}
        </Button>
      ))}
    </div>
  );
}
