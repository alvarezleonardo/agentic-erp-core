'use client';

import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { pasoActual, pasosCumplidos, type ContextoRecorrido } from '@/lib/cliente/recorridos';
import type { Recorrido } from '@/lib/servidor/catalogo';
import type { RespuestaCrearSesion } from '@/lib/servidor/tipos';
import { cn } from '@/lib/utils';

/**
 * Pistas paso a paso de un recorrido. Acompanan sin bloquear: los pasos se marcan segun lo que paso de verdad (mesa y
 * traza), y la persona puede hacer cualquier cosa en cualquier momento.
 */
export function GuiaRecorrido({
  recorrido,
  contexto,
  credenciales,
  puedeReenviar,
  ocupado,
  alReenviar,
  alSalir,
}: {
  recorrido: Recorrido;
  contexto: ContextoRecorrido;
  credenciales: RespuestaCrearSesion['credencialesDemo'];
  puedeReenviar: boolean;
  ocupado: boolean;
  alReenviar: () => void;
  alSalir: () => void;
}) {
  const id = useId();
  const [verCredenciales, setVerCredenciales] = useState(false);
  const cumplidos = pasosCumplidos(recorrido, contexto);
  const actual = pasoActual(cumplidos);
  const pideCredencial = recorrido.pasos.some((p) => p.credencial !== undefined);

  return (
    <section aria-labelledby={`${id}-t`} data-guia={recorrido.id} className="rounded-lg border border-servidor/40 bg-servidor-f p-3.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id={`${id}-t`} className="text-base font-bold tracking-tight">
          {recorrido.titulo}
        </h3>
        <Button variant="ghost" className="min-h-8 px-2 py-1" onClick={alSalir}>
          Salir del recorrido
        </Button>
      </div>
      <p className="mt-1 text-sm text-tinta/80">{recorrido.pista}</p>
      <ol className="mt-3 space-y-1.5 text-sm">
        {recorrido.pasos.map((p, i) => {
          const hecho = cumplidos[i] === true;
          const ahora = i === actual;
          return (
            <li key={i} aria-current={ahora ? 'step' : undefined} data-paso={i + 1} data-estado={hecho ? 'hecho' : ahora ? 'ahora' : 'pendiente'} className={cn('rounded-md px-2.5 py-1.5', hecho ? 'bg-superficie/70' : ahora ? 'border border-tinta/30 bg-superficie shadow-tarjeta' : 'text-tenue')}>
              <span className={cn('mr-2 inline-block rounded-full px-2 py-0.5 text-[0.6875rem] leading-none font-bold uppercase', hecho ? 'bg-ok-f text-ok' : ahora ? 'bg-tinta text-superficie' : 'bg-hundido text-tenue')}>{hecho ? 'Hecho' : ahora ? 'Ahora' : 'Después'}</span>
              {p.pista}
            </li>
          );
        })}
      </ol>
      {pideCredencial ? (
        <div className="mt-3 text-sm">
          <Button variant="secondary" className="min-h-9 px-3 py-1" aria-expanded={verCredenciales} aria-controls={`${id}-cred`} onClick={() => setVerCredenciales((v) => !v)}>
            {verCredenciales ? 'Ocultar credenciales de demo' : 'Mostrar credenciales de demo'}
          </Button>
          {verCredenciales ? (
            <div id={`${id}-cred`} data-credenciales-demo className="mt-2 rounded-md border border-dashed border-borde bg-superficie p-2.5">
              <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
                <dt className="text-tenue">Usuario del {credenciales.rol}</dt>
                <dd className="id">{credenciales.usuario}</dd>
                <dt className="text-tenue">Credencial</dt>
                <dd className="id">{credenciales.pin}</dd>
              </dl>
              <p className="mt-2 text-xs text-tenue">Son datos de demostración del ERP sintético, no credenciales reales.</p>
            </div>
          ) : null}
        </div>
      ) : null}
      {recorrido.id === 'reintento-idempotente' && puedeReenviar ? (
        <div className="mt-3">
          <Button variant="primary" disabled={ocupado} onClick={alReenviar}>
            Reenviar la misma confirmación
          </Button>
        </div>
      ) : null}
    </section>
  );
}
