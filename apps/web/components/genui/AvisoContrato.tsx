/**
 * Aviso local cuando algo no cumple el contrato. Solo dice que paso y que la pantalla no dibujo nada; el detalle
 * tecnico (rutas y reglas, nunca valores) va plegado. No se dibuja nada a medias.
 */
export function AvisoContrato({ motivo, detalle }: { motivo: string; detalle: string[] }) {
  return (
    <section role="alert" data-aviso-contrato className="rounded-lg border border-dashed border-rechazo bg-carbon-2 p-4">
      <p className="text-base font-semibold text-papel">La pantalla recibió algo que no cumple el contrato.</p>
      <p className="mt-1 text-sm text-tenue">No se dibujó nada para no mostrar datos a medias. Probá de nuevo; si sigue pasando, avisá al equipo con el detalle técnico.</p>
      <details className="mt-3">
        <summary className="cursor-pointer text-sm font-semibold underline-offset-4 hover:underline">Detalle técnico</summary>
        <div className="datos mt-2 max-h-48 overflow-auto rounded-md bg-carbon p-3 text-xs text-tenue" role="region" aria-label="Detalle técnico" tabIndex={0}>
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
