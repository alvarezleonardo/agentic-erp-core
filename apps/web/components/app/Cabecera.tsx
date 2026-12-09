'use client';

import { Button } from '@/components/ui/button';
import { Procedencia } from '@/components/genui/Procedencia';
import type { EstadoApp } from '@/lib/cliente/controlador';

export const URL_REPOSITORIO = 'https://github.com/alvarezleonardo/agentic-erp-core';

/** Texto del indicador de modo real, tal como lo informa el servidor. Sin ningun control para activarlo desde el navegador. */
export function textoModoReal(m: { disponible: boolean; activo: boolean } | undefined): string {
  if (!m || !m.disponible) return 'LLM real: deshabilitado en la demo pública';
  return m.activo ? 'LLM real: activo en este equipo' : 'LLM real: disponible en este equipo, apagado en esta sesión';
}

export function Cabecera({ estado, alReiniciar }: { estado: EstadoApp; alReiniciar: () => void }) {
  const sesion = estado.sesion;
  const usuario = sesion?.usuarios.find((u) => u.rol === estado.rol)?.usuario;
  const real = sesion?.modoReal.activo === true;
  return (
    <header className="border-b border-trazo bg-superficie">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2.5 sm:px-5 lg:flex-nowrap">
        <div className="order-1 flex min-w-0 flex-1 items-center gap-2.5 lg:flex-none">
          <span aria-hidden="true" className="flex shrink-0 items-center gap-[3px]">
            <span className="size-2.5 rounded-[2px] bg-servidor" />
            <span className="size-2.5 rounded-full border border-dashed border-modelo bg-modelo-f" />
            <span className="size-2.5 rounded-full bg-persona" />
          </span>
          <h1 className="truncate text-lg font-bold tracking-tight">agentic-erp-core</h1>
        </div>
        {/* Estado de la demo: chips discretos. Dicen lo mismo que antes, sin parecer una linea de consola. */}
        <div className="order-5 flex w-full flex-wrap items-center gap-1.5 max-sm:text-[0.6875rem] lg:order-2 lg:w-auto lg:flex-1">
          <p data-modo className="chip max-sm:text-[0.6875rem]">
            <span aria-hidden="true" className={real ? 'size-1.5 rounded-full bg-modelo' : 'size-1.5 rounded-full bg-servidor'} />
            {real ? 'Modo real: LLM conectado' : 'Modo demo: LLM guionado, sin red'}
          </p>
          <p className="chip max-sm:text-[0.6875rem]" data-modo-real>
            {textoModoReal(sesion?.modoReal)}
          </p>
          <p data-rol-actual>
            {estado.rol ? (
              <Procedencia quien="persona" palabra="actuando como" className="flex-nowrap">
                <span className="text-sm font-semibold">
                  {estado.rol}
                  {usuario ? ` (usuario ${usuario})` : ''}
                </span>
              </Procedencia>
            ) : (
              <span className="chip">Sin rol todavía: lo define la frase que elijas</span>
            )}
          </p>
        </div>
        <nav aria-label="Enlaces" className="order-3 -mx-2 flex w-full items-center gap-1 text-sm font-semibold sm:mx-0 sm:w-auto">
          <a href="/componentes" className="rounded-md px-2.5 py-2 text-tenue hover:bg-hundido hover:text-tinta">
            Componentes
          </a>
          <a href={URL_REPOSITORIO} target="_blank" rel="noopener noreferrer" className="rounded-md px-2.5 py-2 text-tenue hover:bg-hundido hover:text-tinta">
            Repositorio<span className="sr-only"> (se abre en otra pestaña)</span>
          </a>
        </nav>
        <Button variant="secondary" className="order-2 min-h-9 px-3 py-1 sm:order-4" disabled={estado.fase === 'iniciando' || estado.ocupado} onClick={alReiniciar}>
          Empezar de nuevo
        </Button>
      </div>
    </header>
  );
}
