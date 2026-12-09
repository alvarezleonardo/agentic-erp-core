'use client';

import { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Procedencia } from '@/components/genui/Procedencia';
import type { Controlador, EstadoApp, Turno } from '@/lib/cliente/controlador';
import type { ContextoRecorrido } from '@/lib/cliente/recorridos';
import { cn } from '@/lib/utils';
import { EntradaFrase } from './EntradaFrase';
import { GuiaRecorrido } from './GuiaRecorrido';
import { contarParte } from './ParteDelDia';
import { mesaVacia, Tesis } from './Tesis';

function EntradaDeTurno({ turno, alSugerir, ocupado }: { turno: Turno; alSugerir: (t: string) => void; ocupado: boolean }) {
  const r = turno.resumen;
  return (
    <li data-turno={turno.id} data-estado={turno.estado} className="gu-mensaje space-y-2.5">
      {/* Lo que dijo la persona: a la derecha, en el verde de la persona. */}
      <div className="ml-auto w-fit max-w-[88%] rounded-lg rounded-br-sm border border-persona/30 bg-persona-f px-3.5 py-2.5 text-sm">
        <Procedencia quien="persona" palabra={`vos como ${turno.rol}`} className="flex-col items-end gap-y-1.5">
          <span className="text-base text-tinta">{turno.texto}</span>
        </Procedencia>
      </div>
      {/* Lo que respondio la aplicacion: a la izquierda, sobre una tarjeta; cada dato dice quien lo puso. */}
      <div className="mr-auto w-fit max-w-full space-y-2 rounded-lg rounded-bl-sm border border-trazo bg-superficie p-3 text-sm shadow-tarjeta empty:hidden sm:max-w-[94%]">
        {turno.desdeParte ? (
          <p className="text-xs text-tenue" data-desde-parte>
            Lo pediste desde el parte del día: se ejecuta sin modelo, con los datos que armó el servidor.
          </p>
        ) : null}
        {turno.desdeEspecialista ? (
          <p className="text-xs text-tenue" data-desde-especialista>
            Lo pediste desde la recomendación del especialista: se resuelve sin modelo, por su identificador y con tu rol.
          </p>
        ) : null}
        {turno.estado === 'en-curso' ? (
          <p className="flex items-center gap-2 text-tenue" aria-busy="true">
            <span aria-hidden="true" className="inline-block size-3 animate-spin rounded-full border-2 border-borde border-t-transparent motion-reduce:animate-none" />
            Procesando…
          </p>
        ) : null}
        {turno.estado === 'error' ? (
          <p role="alert" className="zona-rechazo px-3 py-2">
            <span className="font-semibold text-rechazo">No se pudo completar. </span>
            {turno.error}
          </p>
        ) : null}
        {(turno.desdeParte || turno.desdeEspecialista) && r && (r.herramientas.length > 0 || r.componente) ? (
          <p data-resumen-parte>
            <Procedencia quien="servidor" palabra="armado por el servidor">
              <span>
                {r.herramientas.length > 0 ? (
                  <>
                    Corrió <span className="id">{r.herramientas.join(', ')}</span>.{' '}
                  </>
                ) : null}
                {r.componente ? (
                  <>
                    Mostró <span className="id">{r.componente}</span>.
                  </>
                ) : null}
              </span>
            </Procedencia>
          </p>
        ) : null}
        {!turno.desdeParte && !turno.desdeEspecialista && r && (r.agentes.length > 0 || r.herramientas.length > 0 || r.componente) ? (
          <p data-resumen-modelo>
            <Procedencia quien="modelo">
              <span>
                {r.agentes.length > 0 ? (
                  <>
                    Agente <span className="id">{r.agentes.join(', ')}</span>.{' '}
                  </>
                ) : null}
                {r.herramientas.length > 0 ? (
                  <>
                    Pidió <span className="id">{r.herramientas.join(', ')}</span>.{' '}
                  </>
                ) : null}
                {r.componente ? (
                  <>
                    Eligió mostrar <span className="id">{r.componente}</span>.
                  </>
                ) : null}
              </span>
            </Procedencia>
          </p>
        ) : null}
        {r && r.hechos.length > 0 ? (
          <ul className="space-y-1.5" data-resumen-servidor>
            {r.hechos.map((h, i) => (
              <li key={i}>
                <Procedencia quien="servidor" palabra="servidor">
                  <span>{h}</span>
                </Procedencia>
              </li>
            ))}
          </ul>
        ) : null}
        {turno.avisos.map((a) => (
          <p key={a.codigo} role="status" className="rounded-md border border-trazo bg-hundido px-3 py-2" data-aviso={a.codigo}>
            <span className="id mr-2 text-xs text-tenue">{a.codigo}</span>
            {a.mensaje}
          </p>
        ))}
        {turno.sugerencias.length > 0 ? (
          <div>
            <p className="text-tenue">Frases parecidas que sí tienen respuesta:</p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {turno.sugerencias.map((s) => (
                <li key={s.id}>
                  <Button variant="secondary" className="min-h-9 rounded-full px-3 py-1 whitespace-normal" disabled={ocupado} onClick={() => alSugerir(s.texto)}>
                    {s.texto}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </li>
  );
}

/** Linea con el conteo real del parte, para la tesis compacta. Sin parte listo (cargando o con error) no se dice nada. */
function resumenDelParte(estado: EstadoApp): string | undefined {
  const parte = estado.parte;
  if (parte.estado !== 'listo') return undefined;
  const c = contarParte(parte.avisos, estado.accionesHechas);
  if (c.avisos === 0) return 'Revisión automática: sin novedades.';
  return `Revisión automática: ${c.avisos} ${c.avisos === 1 ? 'aviso' : 'avisos'} en ${c.areas} ${c.areas === 1 ? 'área' : 'áreas'}.`;
}

/** `tesisCompacta`: en pantallas angostas la mesa es otra pestana, asi que la tesis tambien se ve aca (version corta, sin la muestra). */
export function Conversacion({ estado, controlador, contextoRecorrido, tesisCompacta = false, alVerParte }: { estado: EstadoApp; controlador: Controlador; contextoRecorrido: ContextoRecorrido | undefined; tesisCompacta?: boolean; alVerParte?: () => void }) {
  const sesion = estado.sesion;
  const fin = useRef<HTMLLIElement>(null);
  const activo = sesion?.recorridos.find((r) => r.id === estado.recorrido?.id);

  useEffect(() => {
    fin.current?.scrollIntoView({ block: 'end' });
  }, [estado.turnos.length, estado.turnos.at(-1)?.estado]);

  if (!sesion) return null;
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-fondo">
      <div className="max-h-[62%] shrink-0 space-y-3 overflow-y-auto border-b border-trazo bg-superficie p-3 sm:p-5">
        {tesisCompacta && mesaVacia(estado) ? (
          <Tesis compacta resumenParte={resumenDelParte(estado)} {...(alVerParte && estado.parte.estado === 'listo' && estado.parte.avisos.length > 0 ? { alVerParte } : {})} />
        ) : null}
        {/* Con un recorrido en marcha la lista se pliega: la guia y la conversacion necesitan el lugar. */}
        <details open={!activo} className="group" data-lista-recorridos>
          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 -mx-1 rounded-md px-1 transition-colors hover:bg-hundido">
            <h2 className="text-base font-bold tracking-tight" id="t-recorridos">
              Recorridos guiados
            </h2>
            <span className="text-sm font-semibold text-servidor group-open:hidden">Cambiar de recorrido</span>
            <span className="hidden text-sm font-semibold text-servidor group-open:inline">{activo ? 'Plegar' : ''}</span>
          </summary>
          <ul className="mt-2 divide-y divide-trazo overflow-hidden rounded-lg border border-trazo bg-superficie shadow-tarjeta" aria-labelledby="t-recorridos">
            {sesion.recorridos.map((r) => {
              const elegido = estado.recorrido?.id === r.id;
              return (
                <li key={r.id}>
                  <button
                    type="button"
                    className={cn('group/fila flex w-full cursor-pointer items-center gap-3 px-3.5 py-3 text-left transition-colors hover:bg-hundido active:bg-trazo disabled:cursor-not-allowed disabled:opacity-50', elegido && 'bg-servidor-f hover:bg-servidor-f')}
                    aria-current={elegido ? 'true' : undefined}
                    disabled={estado.ocupado}
                    onClick={() => void controlador.iniciarRecorrido(r)}
                    data-recorrido={r.id}
                  >
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                        <span className="text-sm font-semibold text-tinta">{r.titulo}</span>
                        <span className="chip text-micro">rol: {r.rol}</span>
                      </span>
                      <span className="text-sm font-normal text-tenue">{r.demuestra}</span>
                    </span>
                    <span aria-hidden="true" className="shrink-0 text-lg text-tenue transition-transform group-hover/fila:translate-x-0.5 group-hover/fila:text-tinta">
                      &rsaquo;
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </details>
        {activo && contextoRecorrido ? (
          <GuiaRecorrido
            recorrido={activo}
            contexto={contextoRecorrido}
            credenciales={sesion.credencialesDemo}
            puedeReenviar={estado.puedeReenviar}
            ocupado={estado.ocupado}
            alReenviar={() => void controlador.reenviarConfirmacion()}
            alSalir={() => controlador.salirDelRecorrido()}
          />
        ) : null}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-5" tabIndex={0} role="region" aria-label="Mensajes de la conversación">
        {estado.avisoSesion ? (
          <p role="status" className="mb-3 rounded-md border border-trazo bg-superficie px-3 py-2 text-sm shadow-tarjeta" data-aviso-sesion>
            {estado.avisoSesion}
          </p>
        ) : null}
        {estado.turnos.length === 0 ? (
          <div className="flex h-full min-h-32 flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-borde p-4 text-center">
            <p className="max-w-xs text-sm text-tenue">Todavía no hay mensajes. Elegí un recorrido guiado arriba, o una frase del catálogo abajo.</p>
            <Button variant="secondary" onClick={() => document.querySelector<HTMLInputElement>('[data-composer-texto]')?.focus()}>
              Escribir un pedido
            </Button>
          </div>
        ) : (
          <ol className="space-y-6" aria-label="Turnos de la conversación">
            {estado.turnos.map((t) => (
              <EntradaDeTurno key={t.id} turno={t} ocupado={estado.ocupado} alSugerir={(texto) => void controlador.enviarFrase(texto)} />
            ))}
            <li ref={fin} aria-hidden="true" />
          </ol>
        )}
      </div>

      <div className="border-t border-trazo bg-superficie p-3 sm:p-4">
        <EntradaFrase catalogo={sesion.guiones} deshabilitada={estado.ocupado} alEnviar={(t) => void controlador.enviarFrase(t)} />
      </div>
    </div>
  );
}
