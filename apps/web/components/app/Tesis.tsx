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
      <div className="papel relative rounded-lg px-5 py-5 text-sm">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <p className="text-xs font-bold tracking-wide uppercase">Comprobante de propuesta</p>
          <p className="text-xs text-tenue">
            N.º <span className="id">prop_····</span>
          </p>
        </div>
        <p className="mt-2">
          <span className="inline-block rounded-full bg-tinta px-2.5 py-1 text-micro leading-none font-bold tracking-wide text-superficie">MUESTRA</span>
        </p>
        <p className="mt-2 text-lg leading-tight font-bold tracking-tight">Egreso de caja: ··········</p>
        <div role="separator" className="my-3 border-t-2 border-dotted border-borde" />
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p className="font-semibold">Total</p>
          <Procedencia quien="servidor" palabra="calculado por el servidor">
            <span className="datos text-xl font-bold">USD ···,··</span>
          </Procedencia>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p className="font-semibold">Autorización del supervisor</p>
          <Procedencia quien="persona" palabra="escrita por vos">
            <span>usuario ····· · credencial •••••</span>
          </Procedencia>
        </div>
        <p className="mt-3">
          <Procedencia quien="modelo" palabra="el modelo no ve el token ni la credencial" />
        </p>
        <p className="mt-3">
          <span data-boton-muestra className="inline-flex min-h-9 items-center rounded-md border-2 border-dashed border-persona px-4 text-sm font-semibold text-persona select-none">
            Confirmar
          </span>
        </p>
      </div>
      <figcaption className="mt-3 text-sm text-tenue">Muestra ilustrativa del comprobante, sin datos reales: cada zona dice quién la escribe. Los montos los calcula el servidor y la autorización la escribe la persona.</figcaption>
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
        <Titular className={cn('font-bold tracking-tight text-balance text-tinta', compacta ? 'text-xl leading-tight' : 'text-2xl leading-tight sm:text-3xl')}>El modelo propone. La persona decide.</Titular>
        {compacta ? null : (
          <details className="group" data-muestra-desplegable>
            <summary className="flex min-h-11 cursor-pointer items-center transition-colors rounded-md px-1 py-1 text-sm font-semibold text-servidor hover:underline">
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
