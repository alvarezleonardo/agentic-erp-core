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
    <li data-turno={turno.id} data-estado={turno.estado} className="space-y-2">
      <p className="text-sm">
        <Procedencia quien="persona" palabra={`vos como ${turno.rol}`}>
          <span className="text-base">{turno.texto}</span>
        </Procedencia>
      </p>
      {turno.desdeParte ? (
        <p className="datos text-xs text-tenue" data-desde-parte>
          Lo pediste desde el parte del día: se ejecuta sin modelo, con los datos que armó el servidor.
        </p>
      ) : null}
      {turno.desdeEspecialista ? (
        <p className="datos text-xs text-tenue" data-desde-especialista>
          Lo pediste desde la recomendación del especialista: se resuelve sin modelo, por su identificador y con tu rol.
        </p>
      ) : null}
      {turno.estado === 'en-curso' ? (
        <p className="datos text-sm text-tenue" aria-busy="true">
          Procesando…
        </p>
      ) : null}
      {turno.estado === 'error' ? (
        <p role="alert" className="border-l-2 border-rechazo pl-3 text-sm">
          <span className="font-semibold text-rechazo">No se pudo completar. </span>
          {turno.error}
        </p>
      ) : null}
      {(turno.desdeParte || turno.desdeEspecialista) && r && (r.herramientas.length > 0 || r.componente) ? (
        <p className="text-sm" data-resumen-parte>
          <Procedencia quien="servidor" palabra="armado por el servidor">
            <span>
              {r.herramientas.length > 0 ? (
                <>
                  Corrió <span className="datos">{r.herramientas.join(', ')}</span>.{' '}
                </>
              ) : null}
              {r.componente ? (
                <>
                  Mostró <span className="datos">{r.componente}</span>.
                </>
              ) : null}
            </span>
          </Procedencia>
        </p>
      ) : null}
      {!turno.desdeParte && !turno.desdeEspecialista && r && (r.agentes.length > 0 || r.herramientas.length > 0 || r.componente) ? (
        <p className="text-sm" data-resumen-modelo>
          <Procedencia quien="modelo">
            <span>
              {r.agentes.length > 0 ? (
                <>
                  Agente <span className="datos">{r.agentes.join(', ')}</span>.{' '}
                </>
              ) : null}
              {r.herramientas.length > 0 ? (
                <>
                  Pidió <span className="datos">{r.herramientas.join(', ')}</span>.{' '}
                </>
              ) : null}
              {r.componente ? (
                <>
                  Eligió mostrar <span className="datos">{r.componente}</span>.
                </>
              ) : null}
            </span>
          </Procedencia>
        </p>
      ) : null}
      {r && r.hechos.length > 0 ? (
        <ul className="space-y-1 text-sm" data-resumen-servidor>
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
        <p key={a.codigo} role="status" className="border-l-2 border-papel pl-3 text-sm" data-aviso={a.codigo}>
          <span className="datos mr-2 text-xs text-tenue">{a.codigo}</span>
          {a.mensaje}
        </p>
      ))}
      {turno.sugerencias.length > 0 ? (
        <div className="text-sm">
          <p className="text-tenue">Frases parecidas que sí tienen respuesta:</p>
          <ul className="mt-1 flex flex-wrap gap-2">
            {turno.sugerencias.map((s) => (
              <li key={s.id}>
                <Button variant="secondary" className="min-h-9 px-3 py-1 whitespace-normal" disabled={ocupado} onClick={() => alSugerir(s.texto)}>
                  {s.texto}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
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
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="max-h-[62%] shrink-0 space-y-3 overflow-y-auto border-b border-trazo p-3 sm:p-4">
        {tesisCompacta && mesaVacia(estado) ? (
          <Tesis compacta resumenParte={resumenDelParte(estado)} {...(alVerParte && estado.parte.estado === 'listo' && estado.parte.avisos.length > 0 ? { alVerParte } : {})} />
        ) : null}
        {/* Con un recorrido en marcha la lista se pliega: la guia y la conversacion necesitan el lugar. */}
        <details open={!activo} className="group" data-lista-recorridos>
          <summary className="flex cursor-pointer items-baseline justify-between gap-3 py-1">
            <h2 className="font-display text-lg font-semibold" id="t-recorridos">
              Recorridos guiados
            </h2>
            <span className="text-sm text-tenue underline underline-offset-4 group-open:hidden">Cambiar de recorrido</span>
            <span className="hidden text-sm text-tenue underline underline-offset-4 group-open:inline">{activo ? 'Plegar' : ''}</span>
          </summary>
          <ul className="mt-2 grid gap-2 sm:grid-cols-2" aria-labelledby="t-recorridos">
            {sesion.recorridos.map((r) => (
              <li key={r.id}>
                <Button
                  variant="secondary"
                  className={cn('h-full min-h-12 w-full justify-start text-left whitespace-normal', 'hover:bg-carbon-2', estado.recorrido?.id === r.id && 'border-papel bg-carbon-2')}
                  aria-current={estado.recorrido?.id === r.id ? 'true' : undefined}
                  disabled={estado.ocupado}
                  onClick={() => void controlador.iniciarRecorrido(r)}
                  data-recorrido={r.id}
                >
                  <span className="flex flex-col items-start gap-1">
                    <span>{r.titulo}</span>
                    <span className="text-sm font-normal text-tenue">{r.demuestra}</span>
                    <span className="datos text-xs font-normal text-tenue">rol: {r.rol}</span>
                  </span>
                </Button>
              </li>
            ))}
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

      <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4" tabIndex={0} role="region" aria-label="Mensajes de la conversación">
        {estado.avisoSesion ? (
          <p role="status" className="mb-3 border-l-2 border-papel pl-3 text-sm" data-aviso-sesion>
            {estado.avisoSesion}
          </p>
        ) : null}
        {estado.turnos.length === 0 ? (
          <p className="text-sm text-tenue">Todavía no hay mensajes. Elegí un recorrido guiado arriba, o una frase del catálogo abajo.</p>
        ) : (
          <ol className="space-y-5" aria-label="Turnos de la conversación">
            {estado.turnos.map((t) => (
              <EntradaDeTurno key={t.id} turno={t} ocupado={estado.ocupado} alSugerir={(texto) => void controlador.enviarFrase(texto)} />
            ))}
            <li ref={fin} aria-hidden="true" />
          </ol>
        )}
      </div>

      <div className="border-t border-trazo p-3 sm:p-4">
        <EntradaFrase catalogo={sesion.guiones} deshabilitada={estado.ocupado} alEnviar={(t) => void controlador.enviarFrase(t)} />
      </div>
    </div>
  );
}
