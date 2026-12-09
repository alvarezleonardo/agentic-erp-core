'use client';

import { useId } from 'react';
import { Button } from '@/components/ui/button';
import { Esqueleto } from '@/components/ui/esqueleto';
import { Etiqueta } from '@/components/ui/etiqueta';
import { Procedencia } from '@/components/genui/Procedencia';
import type { EstadoParte } from '@/lib/cliente/controlador';
import type { AccionAviso, AvisoParte, PrioridadAviso } from '@/lib/servidor/tipos';
import { cn } from '@/lib/utils';

const PRIORIDADES: readonly { id: PrioridadAviso; etiqueta: string }[] = [
  { id: 'alta', etiqueta: 'Alta' },
  { id: 'media', etiqueta: 'Media' },
  { id: 'baja', etiqueta: 'Baja' },
];

/**
 * Color de la pastilla de prioridad. La prioridad siempre va ESCRITA; el color solo la acompana.
 * No se usan servidor/persona/modelo: esos colores significan procedencia.
 *   alta  -> rechazo sobre su relleno: 5,75   media -> tinta sobre hundido: 15 o mas   baja -> tenue sobre hundido: 6,86
 */
const TONO: Record<PrioridadAviso, 'rechazo' | 'tinta' | 'neutra'> = { alta: 'rechazo', media: 'tinta', baja: 'neutra' };

/** Cuantos avisos hay, en cuantas areas y cuantas acciones del parte ya se confirmaron: todo derivado de lo que mando el servidor. */
export function contarParte(avisos: readonly AvisoParte[], hechas: readonly string[] = []): { avisos: number; areas: number; hechos: number } {
  return { avisos: avisos.length, areas: new Set(avisos.map((a) => a.area)).size, hechos: avisos.filter((a) => estaHecho(a, hechas)).length };
}

/** Un aviso esta hecho cuando todas sus acciones que preparan algo se confirmaron (y tiene al menos una). */
export function estaHecho(aviso: AvisoParte, hechas: readonly string[]): boolean {
  const preparan = aviso.acciones.filter((a) => a.tipo === 'preparar');
  return preparan.length > 0 && preparan.every((a) => hechas.includes(a.id));
}

/** Retraso escalonado de la aparicion (`.gu-linea` lee `--i`). Clases literales para que Tailwind las genere y no haga falta un atributo style. */
const RETRASO = ['[--i:0]', '[--i:1]', '[--i:2]', '[--i:3]', '[--i:4]', '[--i:5]', '[--i:6]', '[--i:7]', '[--i:8]', '[--i:9]', '[--i:10]', '[--i:11]'] as const;

const plural = (n: number, uno: string, varios: string): string => `${n} ${n === 1 ? uno : varios}`;

/** Una accion del aviso: el boton con el verbo exacto y, para las que preparan algo, con que rol corre. */
function Accion({ aviso, accion, total, hecha, ocupado, enCurso, alAccionar }: { aviso: AvisoParte; accion: AccionAviso; total: number; hecha: boolean; ocupado: boolean; enCurso: boolean; alAccionar: (a: AccionAviso, aviso: AvisoParte) => void }) {
  const nombre = `${accion.etiqueta}: ${aviso.titulo}${total > 1 && accion.detalle ? ` (${accion.detalle})` : ''}`;
  if (hecha) {
    return (
      <p data-accion-hecha className="text-sm font-semibold text-ok">
        Hecho
        <span className="sr-only">: {nombre}</span>
        <span className="block text-xs font-normal text-tenue">confirmado por una persona</span>
      </p>
    );
  }
  return (
    <div className="@lg:text-right">
      <Button
        variant={accion.tipo === 'preparar' ? 'secondary' : 'ghost'}
        className={cn('min-h-10 w-full whitespace-normal @lg:w-auto', accion.tipo === 'ver' && 'justify-start text-servidor @lg:justify-center')}
        disabled={ocupado}
        aria-label={nombre}
        data-accion={accion.tipo}
        onClick={() => alAccionar(accion, aviso)}
      >
        {accion.etiqueta}
      </Button>
      {accion.tipo === 'preparar' ? (
        <p className="mt-1 text-xs text-tenue">
          {enCurso ? 'Preparando… ' : ''}
          {accion.detalle ? `${accion.detalle} · ` : ''}como {accion.rol}
        </p>
      ) : enCurso ? (
        <p className="mt-1 text-xs text-tenue">Abriendo…</p>
      ) : null}
    </div>
  );
}

function Asiento({ aviso, indice, hechas, ocupado, accionEnCurso, alAccionar }: { aviso: AvisoParte; indice: number; hechas: readonly string[]; ocupado: boolean; accionEnCurso: string | undefined; alAccionar: (a: AccionAviso, aviso: AvisoParte) => void }) {
  const etiqueta = PRIORIDADES.find((p) => p.id === aviso.prioridad)!.etiqueta;
  const enCurso = aviso.acciones.some((a) => a.id === accionEnCurso);
  const hecho = estaHecho(aviso, hechas);
  return (
    <li
      data-aviso-parte={aviso.id}
      data-prioridad={aviso.prioridad}
      data-hecho={hecho}
      aria-busy={enCurso || undefined}
      className={cn('gu-linea', RETRASO[indice % RETRASO.length], 'grid grid-cols-[4.75rem_minmax(0,1fr)] gap-x-3 gap-y-2 border-t border-trazo py-3.5 first:border-t-0 @lg:grid-cols-[4.75rem_minmax(0,1fr)_minmax(10rem,14rem)]', hecho && 'opacity-90')}
    >
      <Etiqueta data-margen tono={TONO[aviso.prioridad]} className="row-span-2 h-fit w-fit @lg:row-span-1">
        {etiqueta}
        <span className="sr-only"> prioridad</span>
      </Etiqueta>
      <div className="min-w-0">
        <h4 className="font-semibold text-balance text-tinta">{aviso.titulo}</h4>
        <p className="mt-0.5 text-sm text-tenue">{aviso.porQue}</p>
        <p className="id mt-1 text-xs [overflow-wrap:anywhere] text-tenue">
          {aviso.referencia} · {aviso.area}
        </p>
      </div>
      <div className="col-start-2 space-y-2 @lg:col-start-3">
        {aviso.acciones.map((a) => (
          <Accion key={a.id} aviso={aviso} accion={a} total={aviso.acciones.length} hecha={hechas.includes(a.id)} ocupado={ocupado} enCurso={a.id === accionEnCurso} alAccionar={alAccionar} />
        ))}
      </div>
    </li>
  );
}

/**
 * El parte del dia: la hoja de novedades que deja la revision automatica sobre la mesa. Los avisos y lo que se recomienda hacer los
 * calcula el servidor con reglas fijas (no interviene ningun modelo); cada recomendacion, al tocarla, termina en la vista de siempre.
 * Con `plegado` (ya hay algo puesto sobre la mesa) queda reducido a su encabezado, que se abre con un toque.
 */
export function ParteDelDia({ parte, hechas, ocupado, accionEnCurso, plegado, alAccionar, alReintentar }: { parte: EstadoParte; hechas: readonly string[]; ocupado: boolean; accionEnCurso: string | undefined; plegado: boolean; alAccionar: (a: AccionAviso, aviso: AvisoParte) => void; alReintentar: () => void }) {
  const id = useId();
  const listo = parte.estado === 'listo' ? parte : undefined;
  const cuentas = listo ? contarParte(listo.avisos, hechas) : undefined;
  return (
    <section aria-labelledby={`${id}-titulo`} data-parte data-estado-parte={parte.estado} className="@container rounded-lg border border-trazo bg-superficie shadow-tarjeta">
      <details open={!plegado} key={plegado ? 'plegado' : 'abierto'} className="group">
        <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-4 py-3.5 transition-colors hover:bg-hundido sm:px-5">
          <h2 id={`${id}-titulo`} className="text-lg font-bold tracking-tight">
            Parte del día
          </h2>
          {listo ? <span className="chip datos">{listo.fecha}</span> : null}
          {plegado && cuentas ? (
            <span className="datos text-sm text-tenue" data-resumen-plegado>
              {plural(cuentas.avisos, 'aviso', 'avisos')}
              {cuentas.hechos > 0 ? ` · ${plural(cuentas.hechos, 'hecho', 'hechos')}` : ''}
            </span>
          ) : null}
          <span className="ml-auto text-sm font-semibold text-servidor group-open:hidden">Volver al parte</span>
          <span className="ml-auto hidden text-sm font-semibold text-servidor group-open:inline">Plegar el parte</span>
        </summary>

        <div className="border-t border-trazo px-4 pb-4 sm:px-5">
          {parte.estado === 'cargando' ? (
            <div className="space-y-3 py-3" data-parte-cargando>
              <p role="status" className="sr-only">
                Revisando las áreas…
              </p>
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex items-start gap-3">
                  <Esqueleto className="h-6 w-16 rounded-full" />
                  <div className="flex-1 space-y-2">
                    <Esqueleto className="h-4 w-2/3" />
                    <Esqueleto className="h-3.5 w-full" />
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {parte.estado === 'error' ? (
            <div role="alert" className="mt-3 zona-rechazo px-3 py-2" data-parte-error>
              <p className="font-semibold text-rechazo">No se pudo hacer la revisión automática.</p>
              <p className="mt-1 text-sm">{parte.mensaje}</p>
              <p className="mt-1 text-sm text-tenue">El resto de la aplicación funciona igual: podés pedir lo que quieras desde la conversación.</p>
              <Button variant="secondary" className="mt-3" onClick={alReintentar}>
                Reintentar la revisión
              </Button>
            </div>
          ) : null}

          {listo && cuentas ? (
            <>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
                <p data-parte-resumen>
                  {cuentas.avisos === 0 ? 'Revisión automática: sin avisos.' : `Revisión automática: ${plural(cuentas.avisos, 'aviso', 'avisos')} en ${plural(cuentas.areas, 'área', 'áreas')}.`} La revisión no escribió nada.
                </p>
                <Procedencia quien="servidor" palabra="calculado por el servidor" />
              </div>
              <p className="-mt-2 mb-3 text-sm text-tenue">Reglas fijas del servidor: no interviene ningún modelo. Cada recomendación termina en el comprobante de siempre, que confirma una persona.</p>

              {listo.avisos.length === 0 ? (
                <div className="flex flex-wrap items-center gap-3 py-2" data-parte-vacio>
                  <p>Sin novedades: la revisión no encontró nada para atender.</p>
                  <Button variant="secondary" onClick={alReintentar}>
                    Volver a revisar
                  </Button>
                </div>
              ) : (
                PRIORIDADES.map((p) => {
                  const avisos = listo.avisos.filter((a) => a.prioridad === p.id);
                  if (avisos.length === 0) return null;
                  return (
                    <div key={p.id} data-grupo={p.id} className="mt-2">
                      <h3 id={`${id}-${p.id}`} className="border-b border-trazo pb-1.5 text-sm font-bold tracking-tight">
                        Prioridad {p.etiqueta.toLowerCase()} <span className="datos text-sm font-normal text-tenue">({avisos.length})</span>
                      </h3>
                      <ul aria-labelledby={`${id}-${p.id}`}>
                        {avisos.map((a, i) => (
                          <Asiento key={a.id} aviso={a} indice={i} hechas={hechas} ocupado={ocupado} accionEnCurso={accionEnCurso} alAccionar={alAccionar} />
                        ))}
                      </ul>
                    </div>
                  );
                })
              )}
            </>
          ) : null}
        </div>
      </details>
    </section>
  );
}
