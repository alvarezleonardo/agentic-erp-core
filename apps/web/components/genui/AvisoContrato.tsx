/**
 * Aviso local cuando algo no cumple el contrato. Solo dice que paso y que la pantalla no dibujo nada; el detalle
 * tecnico (rutas y reglas, nunca valores) va plegado. No se dibuja nada a medias.
 */
export function AvisoContrato({ motivo, detalle }: { motivo: string; detalle: string[] }) {
  return (
    <section role="alert" data-aviso-contrato className="rounded-lg border border-dashed border-rechazo bg-rechazo-f p-4">
      <p className="text-base font-semibold text-tinta">La pantalla recibió algo que no cumple el contrato.</p>
      <p className="mt-1 text-sm text-tenue">No se dibujó nada para no mostrar datos a medias. Probá de nuevo; si sigue pasando, avisá al equipo con el detalle técnico.</p>
      <details className="mt-3">
        <summary className="flex min-h-11 cursor-pointer items-center transition-colors text-sm font-semibold text-servidor hover:underline">Detalle técnico</summary>
        <div className="id mt-2 max-h-48 overflow-auto rounded-md bg-hundido p-3 text-xs text-tenue" role="region" aria-label="Detalle técnico" tabIndex={0}>
          <p>{motivo}</p>
          <ul className="mt-1 list-disc pl-4">
            {detalle.slice(0, 20).map((d, i) => (
              <li key={i}>{d}</li>
            ))}
          </ul>
          {detalle.length > 20 ? <p className="mt-1">… y {detalle.length - 20} más.</p> : null}
        </div>
      </details>
    </section>
  );
}
