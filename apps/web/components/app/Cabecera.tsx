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
    <header className="border-b border-trazo">
      <div className="grid grid-cols-[1fr_auto] items-center gap-x-4 px-3 pt-1.5 sm:grid-cols-[1fr_auto_auto] sm:px-4 sm:pt-2">
        <h1 className="font-display text-lg font-semibold sm:text-xl">agentic-erp-core</h1>
        <nav aria-label="Enlaces" className="col-span-2 row-start-2 flex items-center gap-x-4 text-sm sm:col-span-1 sm:col-start-2 sm:row-start-1">
          <a href="/componentes" className="underline underline-offset-4">
            Componentes
          </a>
          <a href={URL_REPOSITORIO} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
            Repositorio<span className="sr-only"> (se abre en otra pestaña)</span>
          </a>
        </nav>
        <Button variant="secondary" className="col-start-2 row-start-1 min-h-8 px-3 py-0.5 sm:col-start-3 sm:min-h-9 sm:py-1" disabled={estado.fase === 'iniciando' || estado.ocupado} onClick={alReiniciar}>
          Empezar de nuevo
        </Button>
      </div>
      {/* Franja de estado: una sola linea en escritorio, en mono chico y con un separador discreto. */}
      <div className="datos flex flex-wrap items-center gap-x-2 gap-y-0 px-3 pt-0.5 pb-1 text-[0.6875rem] leading-[14px] sm:px-4 sm:pt-1 sm:pb-1.5 sm:text-xs sm:leading-5 sm:[&>*+*]:before:mr-2 sm:[&>*+*]:before:text-trazo sm:[&>*+*]:before:content-['|']">
        <p data-modo>{real ? 'Modo real: LLM conectado' : 'Modo demo: LLM guionado, sin red'}</p>
        <p className="text-tenue" data-modo-real>
          {textoModoReal(sesion?.modoReal)}
        </p>
        <p data-rol-actual>
          {estado.rol ? (
            <Procedencia quien="persona" palabra="actuando como" className="py-0">
              <span>
                {estado.rol}
                {usuario ? ` (usuario ${usuario})` : ''}
              </span>
            </Procedencia>
          ) : (
            <span className="text-tenue">Sin rol todavía: lo define la frase que elijas</span>
          )}
        </p>
      </div>
    </header>
  );
}
