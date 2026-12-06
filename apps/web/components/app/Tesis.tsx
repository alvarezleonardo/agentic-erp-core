import { Button } from '@/components/ui/button';
import { Procedencia } from '@/components/genui/Procedencia';
import type { EstadoApp } from '@/lib/cliente/controlador';
import type { Recorrido } from '@/lib/servidor/catalogo';
import { cn } from '@/lib/utils';

/** Recorrido que abre la accion principal de la tesis (el mismo que el primer boton de la lista de recorridos). */
export const RECORRIDO_PRINCIPAL = 'egreso-con-supervisor';

/** La mesa esta vacia: no hay nada puesto por el agente ni avisos. Mientras sea cierto se muestra la tesis. */
export function mesaVacia(e: Pick<EstadoApp, 'mesa' | 'avisosMesa'>): boolean {
  return e.mesa.items.length === 0 && e.mesa.avisos.length === 0 && e.avisosMesa.length === 0;
}

/**
 * Comprobante de muestra: la anatomia del comprobante real, reducida y sin datos. Todo lo que seria un dato va como
 * marcador (`USD ···,··`, `prop_····`), nunca como cifra. No es interactivo: el "boton" es un texto.
 */
export function ComprobanteDeMuestra() {
  return (
    <figure data-muestra className="m-0 w-full max-w-md">
      <div className="papel talonario relative rounded-md border border-tinta/40 px-4 py-5 text-sm">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <p className="text-xs font-semibold tracking-wider uppercase">Comprobante de propuesta</p>
          <p className="datos text-xs text-tenue">
            <span className="font-sans">N.º </span>prop_····
          </p>
        </div>
        <p className="mt-2">
          <span className="datos inline-block rounded-sm border border-tinta px-1.5 py-0.5 text-[0.6875rem] leading-none font-semibold tracking-wider">MUESTRA</span>
        </p>
        <p className="font-display mt-2 text-lg leading-tight font-semibold">Egreso de caja: ··········</p>
        <div role="separator" className="my-3 border-t-2 border-dotted border-tinta/50" />
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p className="font-semibold">Total</p>
          <Procedencia quien="servidor" palabra="calculado por el servidor">
            <span className="datos text-xl font-semibold">USD ···,··</span>
          </Procedencia>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p className="font-semibold">Autorización del supervisor</p>
          <Procedencia quien="persona" palabra="escrita por vos">
            <span className="datos">usuario ····· · credencial •••••</span>
          </Procedencia>
        </div>
        <p className="mt-3">
          <Procedencia quien="modelo" palabra="el modelo no ve el token ni la credencial" />
        </p>
        <p className="mt-3">
          <span data-boton-muestra className="inline-flex min-h-9 items-center rounded-md border-2 border-dashed border-tinta px-4 text-sm font-semibold text-tinta select-none">
            Confirmar
          </span>
        </p>
      </div>
      <figcaption className="mt-2 text-sm text-tenue">Muestra ilustrativa del comprobante, sin datos reales: cada zona dice quién la escribe. Los montos los calcula el servidor y la autorización la escribe la persona.</figcaption>
    </figure>
  );
}

/**
 * La tesis del producto, que ocupa la mesa mientras esta vacia. Con `compacta` (pantallas angostas, en la pestana
 * Conversacion) va sin la muestra y con el titular como parrafo, para no duplicar el encabezado de la mesa.
 */
export function Tesis({ recorrido, ocupado, alIniciar, compacta = false }: { recorrido: Recorrido | undefined; ocupado: boolean; alIniciar: (r: Recorrido) => void; compacta?: boolean }) {
  const Titular = compacta ? 'p' : 'h3';
  return (
    <div data-tesis={compacta ? 'compacta' : 'completa'} className={cn('gu-tesis', compacta ? 'space-y-2' : 'mx-auto max-w-2xl space-y-5 py-4 sm:py-8')}>
      <Titular className={cn('font-display font-semibold text-balance', compacta ? 'text-2xl leading-tight' : 'text-[clamp(2rem,4.2vw,3.5rem)] leading-[1.05]')}>
        El modelo propone.
        <br />
        La persona decide.
      </Titular>
      <p className={cn('max-w-prose', compacta ? 'text-sm text-tenue' : 'text-base')}>
        Un agente sobre un ERP que prepara operaciones. Ninguna se escribe sin que una persona la confirme.
      </p>
      <p>
        <Button variant="primary" disabled={ocupado || !recorrido} onClick={() => recorrido && alIniciar(recorrido)} data-accion-tesis>
          Ver un egreso que pide supervisor
        </Button>
      </p>
      {compacta ? null : <ComprobanteDeMuestra />}
    </div>
  );
}
