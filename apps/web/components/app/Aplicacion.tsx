'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { Esqueleto } from '@/components/ui/esqueleto';
import { Controlador } from '@/lib/cliente/controlador';
import type { ContextoRecorrido } from '@/lib/cliente/recorridos';
import { useMedia } from '@/lib/cliente/useMedia';
import { cn } from '@/lib/utils';
import { Cabecera } from './Cabecera';
import { CintaAuditoria } from './CintaAuditoria';
import { Conversacion } from './Conversacion';
import { Mesa } from './Mesa';
import { Pestanas, type IdPestana } from './Pestanas';

/** Raiz de la aplicacion: arma el controlador, la cabecera, las dos columnas, la cinta de auditoria y las pestanas de las pantallas angostas. */
export function Aplicacion() {
  const [controlador] = useState(() => new Controlador());
  const estado = useSyncExternalStore(controlador.suscribir, controlador.obtener, controlador.obtener);
  const ancha = useMedia('(min-width: 1024px)', true);
  const [pestana, setPestana] = useState<IdPestana>('conversacion');

  useEffect(() => {
    void controlador.iniciar();
  }, [controlador]);

  // Novedades: lo que cambio en una pestana mientras se miraba otra.
  const versiones: Record<IdPestana, number> = { conversacion: estado.turnos.length * 10 + estado.turnos.filter((t) => t.estado !== 'en-curso').length, mesa: estado.mesa.version + (estado.parte.estado === 'cargando' ? 0 : 1), auditoria: estado.traza.length };
  const vistas = useRef<Record<IdPestana, number>>({ conversacion: 0, mesa: 0, auditoria: 0 });
  const [, forzar] = useState(0);
  useEffect(() => {
    if (vistas.current[pestana] !== versiones[pestana]) {
      vistas.current[pestana] = versiones[pestana];
      forzar((n) => n + 1);
    }
  });
  const novedades: Record<IdPestana, boolean> = {
    conversacion: vistas.current.conversacion !== versiones.conversacion,
    mesa: vistas.current.mesa !== versiones.mesa,
    auditoria: vistas.current.auditoria !== versiones.auditoria,
  };

  const contextoRecorrido = useMemo<ContextoRecorrido | undefined>(() => {
    const r = estado.recorrido;
    if (!r) return undefined;
    return { frasesEnviadas: estado.turnos.slice(r.turnosAlInicio).filter((t) => t.tipo === 'frase').length, mesa: estado.mesa, trazaDesdeInicio: estado.traza.slice(r.trazaAlInicio) };
  }, [estado.recorrido, estado.turnos, estado.mesa, estado.traza]);

  const reiniciar = (): void => {
    setPestana('conversacion');
    void controlador.reiniciar();
  };

  if (estado.fase === 'error') {
    return (
      <div className="flex min-h-dvh flex-col">
        <Cabecera estado={estado} alReiniciar={reiniciar} />
        <main className="mx-auto w-full max-w-xl p-6">
          <div role="alert" className="zona-rechazo px-3 py-2">
            <p className="font-semibold text-rechazo">No se pudo abrir la sesión de demo.</p>
            <p className="mt-1">{estado.error}</p>
          </div>
          <Button className="mt-4" variant="primary" onClick={reiniciar}>
            Reintentar
          </Button>
        </main>
      </div>
    );
  }

  const cargando = estado.fase === 'iniciando' || !estado.sesion;
  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <Cabecera estado={estado} alReiniciar={reiniciar} />
      {cargando ? (
        <main className="min-h-0 flex-1 bg-fondo lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]" aria-busy="true">
          <p role="status" className="sr-only">
            Abriendo la sesión de demo…
          </p>
          {/* Esqueleto con la forma de la pantalla: recorridos y mensajes a la izquierda, recomendacion y parte a la derecha. */}
          <div className="space-y-3 border-trazo bg-superficie p-3 sm:p-5 lg:border-r">
            <Esqueleto className="h-5 w-40" />
            <div className="panel space-y-px overflow-hidden p-0">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="space-y-2 border-b border-trazo p-3.5 last:border-b-0">
                  <Esqueleto className="h-4 w-2/3" />
                  <Esqueleto className="h-3.5 w-full" />
                </div>
              ))}
            </div>
          </div>
          <div className="hidden space-y-4 p-6 lg:block">
            <Esqueleto className="h-7 w-64" />
            <div className="panel space-y-3 p-6">
              <Esqueleto className="h-5 w-3/4" />
              <Esqueleto className="h-20 w-full" />
              <Esqueleto className="h-32 w-full" />
            </div>
            <Esqueleto className="h-14 w-full" />
          </div>
        </main>
      ) : (
        <>
          <Pestanas activa={pestana} novedades={novedades} alCambiar={setPestana} />
          <main className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
            <section id="panel-conversacion" role={ancha ? 'region' : 'tabpanel'} aria-label={ancha ? 'Conversación' : undefined} aria-labelledby={ancha ? undefined : 'pestana-conversacion'} className={cn('min-h-0 flex-1 flex-col lg:flex lg:flex-none lg:border-r lg:border-trazo', pestana === 'conversacion' ? 'flex' : 'hidden')}>
              <Conversacion estado={estado} controlador={controlador} contextoRecorrido={contextoRecorrido} tesisCompacta={!ancha} alVerParte={() => setPestana('mesa')} />
            </section>
            <section id="panel-mesa" role={ancha ? 'region' : 'tabpanel'} aria-label={ancha ? 'Mesa' : undefined} aria-labelledby={ancha ? undefined : 'pestana-mesa'} className={cn('min-h-0 flex-1 flex-col lg:flex lg:flex-none', pestana === 'mesa' ? 'flex' : 'hidden')}>
              <Mesa estado={estado} controlador={controlador} visible={ancha || pestana === 'mesa'} />
            </section>
            {!ancha ? (
              <section id="panel-auditoria" role="tabpanel" aria-labelledby="pestana-auditoria" className={cn('min-h-0 flex-1 flex-col', pestana === 'auditoria' ? 'flex' : 'hidden')}>
                <CintaAuditoria estado={estado} modo="panel" />
              </section>
            ) : null}
          </main>
          {ancha ? <CintaAuditoria estado={estado} modo="cinta" /> : null}
        </>
      )}
    </div>
  );
}
