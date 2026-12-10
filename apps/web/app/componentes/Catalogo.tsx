'use client';

import { useCallback, useMemo, useState } from 'react';
import { GenUiRenderer } from '@/components/genui/GenUiRenderer';
import type { MensajeCliente } from '@/generado/tipos';
import { conOcultosDeMuestra } from '@/lib/genui/muestra';
import type { Ejemplo } from '@/lib/servidor/ejemplos';

const pausa = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export function Catalogo({ ejemplos }: { ejemplos: Ejemplo[] }) {
  const [simuladas, setSimuladas] = useState<Record<number, string>>({});
  // El ERP sintetico tiene un reloj fijo (31/03/2026 12:00): la tarjeta cuenta su vencimiento contra ese reloj, avanzando en tiempo real.
  const reloj = useMemo(() => {
    const base = Date.parse(ejemplos[0]?.ahoraDelServidor ?? '');
    const t0 = Date.now();
    return () => base + (Date.now() - t0);
  }, [ejemplos]);

  const alMensaje = useCallback(
    (i: number) =>
      async (m: MensajeCliente): Promise<void> => {
        const que = m.type === 'ui.action' ? `ui.action · ${m.action_id}${m.option_id ? ` · opción ${m.option_id}` : ''}` : m.type;
        setSimuladas((p) => ({ ...p, [i]: que }));
        await pausa(700);
      },
    [],
  );

  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 sm:py-12">
      <header className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Componentes de GenUI</h1>
        <p className="mt-2 max-w-prose text-base text-tenue">
          Los diez componentes del contrato, dibujados por el mismo renderer que usa la aplicación. Nueve sobres salen de correr una frase del catálogo de guiones en el servidor, con los datos del ERP sintético. El décimo, Recommendation, sale de la ronda de un especialista (aquí, el de tesorería; hay diez, uno por área), que el servidor corre solo con el modelo guionado y sin red, y así está rotulado. No hay datos escritos a mano.
        </p>
        <p className="mt-4 max-w-prose rounded-lg border border-trazo bg-superficie px-4 py-3 text-sm shadow-tarjeta" role="note">
          <span className="font-semibold">En esta página las acciones no ejecutan nada.</span> Los botones solo muestran qué mensaje saldría hacia el servidor. El token de confirmación no llega a esta página.
        </p>
      </header>
      <div className="space-y-14">
        {ejemplos.map((e, i) => (
          <section key={`${e.fraseId}-${e.componente}`} aria-labelledby={`ej-${i}`} data-ejemplo={e.componente}>
            <h2 id={`ej-${i}`} className="id text-lg font-bold">
              {e.componente}
            </h2>
            {e.origen === 'ronda' ? (
              <p className="mt-1 mb-4 text-sm text-tenue" data-origen="ronda">
                Ronda del especialista de tesorería, iniciada por el servidor con un rol de solo lectura y sin persona delante. Las cifras y su evidencia salen del ERP sintético y del valor fijo de la inflación; el consejo y el motivo los escribe el guion que hace de modelo en la demo.
              </p>
            ) : (
              <p className="mt-1 mb-4 text-sm text-tenue">
                Frase: «{e.frase}» · rol {e.rol}
                {e.pasos.length > 1 ? ` · luego: ${e.pasos.slice(1).join(', ')}` : ''}
              </p>
            )}
            <GenUiRenderer sobre={conOcultosDeMuestra(e.sobre)} onMensaje={alMensaje(i)} reloj={reloj} />
            <p className="id mt-2 text-xs text-tenue" aria-live="polite">
              {simuladas[i] ? `Acción simulada: ${simuladas[i]}. No se envió nada.` : ''}
            </p>
          </section>
        ))}
      </div>
    </main>
  );
}
