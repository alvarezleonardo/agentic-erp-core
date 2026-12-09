'use client';

import { useId, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Procedencia } from '@/components/genui/Procedencia';
import type { EstadoApp } from '@/lib/cliente/controlador';

export const URL_REPOSITORIO = 'https://github.com/alvarezleonardo/agentic-erp-core';

/** Texto del indicador de modo real, tal como lo informa el servidor. Sin ningun control para activarlo desde el navegador. */
export function textoModoReal(m: { disponible: boolean; activo: boolean } | undefined): string {
  if (!m || !m.disponible) return 'LLM real: deshabilitado en la demo pública';
  return m.activo ? 'LLM real: activo en este equipo' : 'LLM real: disponible en este equipo, apagado en esta sesión';
}

/**
 * Barra superior. En escritorio, una fila: marca, rol, estado de la demo (chips), enlaces y "Empezar de nuevo".
 * En pantallas angostas queda en dos filas bajas: marca y "Empezar de nuevo"; rol y un "Menu" que despliega el estado de la demo y los enlaces.
 */
export function Cabecera({ estado, alReiniciar }: { estado: EstadoApp; alReiniciar: () => void }) {
  const id = useId();
  const [abierto, setAbierto] = useState(false);
  const sesion = estado.sesion;
  const usuario = sesion?.usuarios.find((u) => u.rol === estado.rol)?.usuario;
  const real = sesion?.modoReal.activo === true;
  return (
    <header className="border-b border-trazo bg-superficie">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5 sm:gap-y-2 sm:px-5 sm:py-2.5 lg:flex-nowrap lg:gap-x-2">
        <div className="order-1 flex min-w-0 flex-1 items-center gap-2.5 lg:flex-none">
          <span aria-hidden="true" className="flex shrink-0 items-center gap-0.5">
            <span className="size-2.5 rounded-xs bg-servidor" />
            <span className="size-2.5 rounded-full border border-dashed border-modelo bg-modelo-f" />
            <span className="size-2.5 rounded-full bg-persona" />
          </span>
          <h1 className="truncate text-lg font-bold tracking-tight">agentic-erp-core</h1>
        </div>
        <div aria-hidden="true" className="order-3 basis-full sm:hidden" />
        <p data-rol-actual className="order-4 min-w-0 flex-1 sm:order-2 sm:flex-none">
          {estado.rol ? (
            <Procedencia quien="persona" palabra="actuando como" className="flex-nowrap">
              <span className="text-sm font-semibold">
                {estado.rol}
                {usuario ? <span className="max-2xl:hidden">{` (usuario ${usuario})`}</span> : null}
              </span>
            </Procedencia>
          ) : (
            <span className="chip max-w-full truncate">Sin rol todavía: lo define la frase que elijas</span>
          )}
        </p>
        <Button variant="ghost" className="order-5 px-3 sm:hidden" aria-expanded={abierto} aria-controls={`${id}-menu`} onClick={() => setAbierto((a) => !a)}>
          {abierto ? 'Cerrar menú' : 'Menú'}
        </Button>
        {/* Estado de la demo (chips) y enlaces: plegados en pantallas angostas, siempre a la vista desde 640 px. */}
        <div id={`${id}-menu`} className={abierto ? 'order-6 flex w-full flex-wrap items-center gap-1.5 pb-1.5' : 'hidden sm:contents'}>
          <p data-modo className="chip sm:order-3">
            <span aria-hidden="true" className={real ? 'size-1.5 rounded-full bg-modelo' : 'size-1.5 rounded-full bg-servidor'} />
            {real ? 'Modo real: LLM conectado' : 'Modo demo: LLM guionado, sin red'}
          </p>
          <p className="chip sm:order-4" data-modo-real>
            {textoModoReal(sesion?.modoReal)}
          </p>
          <nav aria-label="Enlaces" className="flex items-center gap-1 text-sm font-semibold sm:order-5 sm:ml-auto">
            <a href="/componentes" className="inline-flex min-h-11 items-center rounded-md px-2.5 text-tenue transition-colors hover:bg-hundido hover:text-tinta active:bg-trazo">
              Componentes
            </a>
            <a href={URL_REPOSITORIO} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded-md px-2.5 text-tenue transition-colors hover:bg-hundido hover:text-tinta active:bg-trazo">
              Repositorio<span className="sr-only"> (se abre en otra pestaña)</span>
            </a>
          </nav>
        </div>
        <Button variant="secondary" className="order-2 px-3 sm:order-6" disabled={estado.fase === 'iniciando' || estado.ocupado} onClick={alReiniciar}>
          Empezar de nuevo
        </Button>
      </div>
    </header>
  );
}
