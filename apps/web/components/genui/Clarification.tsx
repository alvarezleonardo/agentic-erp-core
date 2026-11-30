'use client';

import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { mensajeAccion } from '@/lib/genui/mensajes';
import type { ClarificationV1Data } from '@/generado/tipos';
import { Acciones } from './Acciones';
import { Tarjeta } from './Tarjeta';
import type { PropsBase } from './tipos';

export function Clarification({ data, acciones, intentId, emitir }: PropsBase<ClarificationV1Data>) {
  const id = useId();
  const [elegida, setElegida] = useState<string | null>(null);
  const accionElegir = acciones.find((a) => a.id === 'elegir');
  return (
    <Tarjeta titulo={data.pregunta} tituloId={`${id}-t`} data-componente="Clarification">
      <ul className="flex flex-wrap gap-2" aria-labelledby={`${id}-t`}>
        {data.opciones.map((o) => (
          <li key={o.id}>
            <Button
              variant="secondary"
              disabled={elegida !== null}
              aria-pressed={elegida === o.id}
              onClick={() => {
                setElegida(o.id);
                void emitir(mensajeAccion({ intentId, accionId: accionElegir?.id ?? 'elegir', optionId: o.id })).catch(() => setElegida(null));
              }}
            >
              {o.etiqueta}
            </Button>
          </li>
        ))}
      </ul>
      <div className="mt-3">
        <Acciones acciones={acciones} intentId={intentId} emitir={emitir} omitir={['elegir']} deshabilitadas={elegida !== null} />
      </div>
    </Tarjeta>
  );
}
