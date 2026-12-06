import { Button } from '@/components/ui/button';
import { Procedencia } from '@/components/genui/Procedencia';
import type { EstadoApp } from '@/lib/cliente/controlador';
import { cn } from '@/lib/utils';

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
 * La tesis del producto en una linea: el titular y, al lado, un disclosure discreto con el comprobante de muestra (que ya no ocupa la
 * pantalla por defecto). Con `compacta` (pantallas angostas, en la pestana Conversacion) va sin la muestra y suma una linea con el
 * conteo real del parte y el boton que lleva a la pestana Mesa.
 */
export function Tesis({ compacta = false, resumenParte, alVerParte }: { compacta?: boolean; /** Linea con el conteo real de avisos (la arma quien llama con lo que informo el servidor). */ resumenParte?: string; alVerParte?: () => void }) {
  const Titular = compacta ? 'p' : 'h3';
  return (
    <div data-tesis={compacta ? 'compacta' : 'completa'} className={cn('gu-tesis', compacta ? 'space-y-2' : 'mb-4 space-y-3')}>
      <div className={cn(!compacta && 'flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2')}>
        <Titular className={cn('font-display font-semibold text-balance', compacta ? 'text-xl leading-tight' : 'text-2xl leading-tight')}>El modelo propone. La persona decide.</Titular>
        {compacta ? null : (
          <details className="group" data-muestra-desplegable>
            <summary className="cursor-pointer text-sm text-tenue underline underline-offset-4">
              <span className="group-open:hidden">Ver el comprobante de muestra</span>
              <span className="hidden group-open:inline">Ocultar el comprobante de muestra</span>
            </summary>
            <div className="mt-3">
              <ComprobanteDeMuestra />
            </div>
          </details>
        )}
      </div>
      {compacta ? (
        <>
          <p className="text-sm text-tenue">Ninguna operación se escribe sin que una persona la confirme.</p>
          {resumenParte ? (
            <p className="text-sm" data-tesis-parte>
              {resumenParte}
            </p>
          ) : null}
          {alVerParte ? (
            <p>
              <Button variant="secondary" onClick={alVerParte} data-ver-parte>
                Ver el parte del día
              </Button>
            </p>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
