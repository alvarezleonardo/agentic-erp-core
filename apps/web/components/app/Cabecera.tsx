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
    <header className="flex flex-wrap items-center gap-x-5 gap-y-1 border-b border-trazo px-3 py-2 sm:px-4">
      <h1 className="font-display text-lg font-semibold sm:text-xl">agentic-erp-core</h1>
      <p className="datos text-xs sm:text-sm" data-modo>
        {real ? 'Modo real: LLM conectado' : 'Modo demo: LLM guionado, sin red'}
      </p>
      <p className="datos text-xs text-tenue sm:text-sm" data-modo-real>
        {textoModoReal(sesion?.modoReal)}
      </p>
      <p className="text-xs sm:text-sm" data-rol-actual>
        {estado.rol ? (
          <Procedencia quien="persona" palabra="actuando como">
            <span className="datos">
              {estado.rol}
              {usuario ? ` (usuario ${usuario})` : ''}
            </span>
          </Procedencia>
        ) : (
          <span className="text-tenue">Sin rol todavía: lo define la frase que elijas</span>
        )}
      </p>
      <nav aria-label="Enlaces" className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <a href="/componentes" className="underline underline-offset-4">
          Componentes
        </a>
        <a href={URL_REPOSITORIO} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
          Repositorio<span className="sr-only"> (se abre en otra pestaña)</span>
        </a>
        <Button variant="secondary" className="min-h-9 px-3 py-1" disabled={estado.fase === 'iniciando' || estado.ocupado} onClick={alReiniciar}>
          Empezar de nuevo
        </Button>
      </nav>
    </header>
  );
}
