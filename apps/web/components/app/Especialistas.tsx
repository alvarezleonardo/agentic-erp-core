'use client';

import { useId } from 'react';
import { Button } from '@/components/ui/button';
import { Esqueleto } from '@/components/ui/esqueleto';
import { Etiqueta } from '@/components/ui/etiqueta';
import { GenUiRenderer } from '@/components/genui/GenUiRenderer';
import { Procedencia } from '@/components/genui/Procedencia';
import { ROL_ESPECIALISTA_INICIAL, type Controlador, type EstadoApp } from '@/lib/cliente/controlador';
import { cn } from '@/lib/utils';
import type { RecuerdoVista, VistaEspecialista } from '@/lib/servidor/tipos';

const DESENLACE: Record<RecuerdoVista['desenlace'], string> = { pendiente: 'Pendiente', aceptada: 'Aceptada', rechazada: 'Descartada', ignorada: 'Ignorada', vencida: 'Vencida' };

type Tono = NonNullable<Parameters<typeof Etiqueta>[0]['tono']>;
type Estilo = NonNullable<Parameters<typeof Etiqueta>[0]['estilo']>;

/** La palabra, el tono y la forma del borde con que el selector dice en que estado esta cada especialista: nunca solo color. */
export function estadoParaSelector(v: VistaEspecialista): { palabra: string; tono: Tono; estilo: Estilo } {
  switch (v.estado) {
    case 'sin_revisar':
      return { palabra: 'Sin revisar', tono: 'neutra', estilo: 'punteado' };
    case 'revisando':
      return { palabra: 'Revisando…', tono: 'tinta', estilo: 'punteado' };
    case 'recomendacion':
      return v.prioridad === 'alta' ? { palabra: 'Prioridad alta', tono: 'rechazo', estilo: 'solido' } : v.prioridad === 'baja' ? { palabra: 'Prioridad baja', tono: 'neutra', estilo: 'puntos' } : { palabra: 'Prioridad media', tono: 'tinta', estilo: 'punteado' };
    case 'resuelta':
      return { palabra: v.desenlace === 'aceptada' ? 'Aceptada' : 'Descartada', tono: 'ok', estilo: 'solido' };
    case 'sin_situaciones':
    case 'sin_novedades':
      return { palabra: 'Sin novedades', tono: 'ok', estilo: 'solido' };
    case 'silenciadas':
      return { palabra: 'Silenciado por la memoria', tono: 'neutra', estilo: 'puntos' };
    case 'memoria_borrada':
      return { palabra: 'Memoria borrada', tono: 'neutra', estilo: 'solido' };
    case 'error':
      return { palabra: 'No se pudo revisar', tono: 'rechazo', estilo: 'punteado' };
  }
}

/** Texto de cada estado en que no hay una recomendacion para decidir. Todo sale de lo que informo el servidor. */
function textoSinRecomendacion(v: VistaEspecialista): string {
  const area = v.titulo.toLowerCase();
  switch (v.estado) {
    case 'sin_revisar':
      return `Todavía no se revisó ${area} en esta sesión. Al revisar, el servidor detecta las situaciones y el especialista elige qué recomendar.`;
    case 'sin_situaciones':
      return `El servidor no detectó ninguna situación de ${area} para recomendar.`;
    case 'silenciadas':
      return `Todo lo que detectó el servidor lo descartaste hace menos de ${v.silencioDias} días: no hay nada nuevo para recomendar. Esta revisión no consultó al modelo.`;
    case 'sin_novedades':
      return 'El especialista revisó y no encontró nada que valga la pena avisar.';
    case 'memoria_borrada':
      return 'Borraste lo que recordaba el especialista, junto con su recomendación pendiente. Revisá de nuevo para que empiece de cero.';
    case 'resuelta':
      return v.desenlace === 'aceptada' ? 'Aceptaste la recomendación: el servidor la resolvió con tu rol. Revisá de nuevo para ver si hay otra.' : 'Descartaste la recomendación y el especialista lo anotó. Revisá de nuevo para ver si hay otra.';
    case 'error':
      return v.mensaje ?? 'El especialista no pudo completar la revisión. No se hizo ningún cambio.';
    default:
      return '';
  }
}

function Memoria({ v, ocupado, alBorrar }: { v: VistaEspecialista; ocupado: boolean; alBorrar: () => void }) {
  const { recuerdos, preferencias } = v.memoria;
  return (
    <details data-memoria className="mt-4 rounded-lg border border-trazo bg-superficie p-3.5 shadow-tarjeta">
      <summary className="flex min-h-11 cursor-pointer items-center rounded-md text-sm font-semibold text-servidor transition-colors hover:underline">
        Lo que recuerda el especialista <span className="datos ml-1 font-normal text-tenue">({recuerdos.length})</span>
      </summary>
      <div className="mt-3 space-y-3">
        <p className="text-sm text-tenue">Es todo lo que guarda, entre una revisión y la siguiente de esta sesión: identificadores de situación, fecha y qué hiciste con cada recomendación, más un par de preferencias. No guarda texto libre ni montos.</p>
        {recuerdos.length === 0 ? (
          <p className="text-sm" data-memoria-vacia>
            Todavía no recuerda nada.
          </p>
        ) : (
          <ul className="space-y-1" aria-label="Recomendaciones que recuerda">
            {recuerdos.map((r, i) => (
              <li key={`${r.situacion}-${i}`} data-recuerdo={r.situacion} data-desenlace={r.desenlace} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
                <span className="font-semibold">{r.etiqueta}</span>
                <span className="datos text-tenue">{r.fecha}</span>
                <span className="chip">{DESENLACE[r.desenlace]}</span>
                {r.tool ? <span className="id text-xs break-all text-tenue">{r.tool}</span> : null}
              </li>
            ))}
          </ul>
        )}
        <ul className="space-y-1" aria-label="Preferencias">
          {preferencias.map((p) => (
            <li key={p.clave} data-preferencia={p.clave} className="text-sm">
              {p.etiqueta}: <span className="datos font-semibold">{p.valor}</span>
              {p.porDefecto ? <span className="text-tenue"> (por defecto)</span> : null}
            </li>
          ))}
        </ul>
        <Button variant="danger" className="min-h-11" disabled={ocupado || (recuerdos.length === 0 && v.estado !== 'recomendacion')} onClick={alBorrar} data-borrar-memoria>
          Borrar lo que recuerda
        </Button>
      </div>
    </details>
  );
}

/** El selector de los especialistas: una grilla de botones que se reacomoda (dos columnas en angosto, hasta cinco en ancho). Cada uno dice su titulo y su estado con palabra. */
function Selector({ estado, controlador, rotuloId }: { estado: EstadoApp; controlador: Controlador; rotuloId: string }) {
  const lista = estado.sesion?.especialistas ?? [];
  return (
    <ul aria-labelledby={rotuloId} data-selector-especialistas className="grid grid-cols-2 gap-2 @lg:grid-cols-3 @3xl:grid-cols-5">
      {lista.map((e) => {
        const v = estado.especialistas[e.nombre];
        if (!v) return null;
        const activo = estado.especialistaActivo === e.nombre;
        const marca = estadoParaSelector(v);
        return (
          <li key={e.nombre} className="min-w-0">
            <button
              type="button"
              aria-current={activo ? 'true' : undefined}
              data-especialista-opcion={e.nombre}
              data-estado-especialista={v.estado}
              onClick={() => void controlador.elegirEspecialista(e.nombre)}
              className={cn(
                'flex min-h-11 w-full cursor-pointer flex-col items-start gap-1.5 rounded-lg border px-3 py-2.5 text-left transition-[background-color,border-color,box-shadow] duration-150 active:translate-y-px',
                activo ? 'border-servidor bg-servidor-f shadow-tarjeta' : 'border-trazo bg-superficie hover:bg-hundido',
              )}
            >
              <span className="text-sm font-semibold break-words text-tinta">{e.titulo}</span>
              <Etiqueta tono={marca.tono} estilo={marca.estilo} className="whitespace-normal" data-estado-palabra>
                {marca.palabra}
              </Etiqueta>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Los especialistas (ADR-005): uno por area, cada uno una ronda de solo lectura que corre el servidor. Al abrir la sesion corre solo la de
 * tesoreria; los demas corren cuando la persona los abre o toca Revisar (o "Revisar todos", en serie). Su recomendacion (consejo, motivo,
 * evidencia con origen y fecha, y la accion que se ofrece) se dibuja con el mismo `Recommendation` de siempre. Aceptar y Descartar mandan
 * solo el `recomendacion_id`: el servidor la resuelve con el rol que se elige aca.
 */
export function Especialistas({ estado, controlador }: { estado: EstadoApp; controlador: Controlador }) {
  const id = useId();
  const v = estado.especialistas[estado.especialistaActivo];
  if (!v) return null;
  const rol = estado.rolEspecialista ?? ROL_ESPECIALISTA_INICIAL;
  const roles = estado.sesion?.roles ?? [];
  const ocupadoElegido = estado.especialistasOcupados.includes(v.nombre);
  const ocupado = estado.ocupado || ocupadoElegido;
  const hayRecomendacion = v.estado === 'recomendacion' && v.recomendacion;
  const aviso = estado.avisosEspecialista[v.nombre];
  const sinRevisar = Object.values(estado.especialistas).filter((x) => x.estado === 'sin_revisar').length;
  return (
    <section aria-labelledby={`${id}-titulo`} data-especialistas className="@container">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 id={`${id}-titulo`} className="text-xl font-bold tracking-tight">
          Especialistas
        </h2>
        <Procedencia quien="servidor" palabra="rondas iniciadas por el servidor, sin persona" />
      </header>
      <p className="mt-2 mb-4 max-w-3xl text-sm text-tenue" data-especialista-intro>
        Cada especialista revisa su área con un rol de solo lectura y topes de gasto y de pasos. <span className="font-semibold text-tinta">No ejecuta nada</span>: propone y decidís vos. Tesorería revisó al abrir la sesión; los demás revisan cuando los abrís o tocás Revisar.{' '}
        {v.modelo === 'guionado' ? 'En esta demo el modelo es un guion: el consejo está escrito de antemano. Las cifras, su fuente y su fecha las calcula el servidor.' : 'El consejo lo redactó un modelo real (modo local). Las cifras, su fuente y su fecha las calcula el servidor.'}
      </p>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p id={`${id}-rotulo`} className="text-sm font-semibold">
          Elegí un especialista
        </p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="text-xs text-tenue" data-sin-revisar>
            Sin revisar: {sinRevisar}
          </span>
          <Button variant="secondary" className="min-h-11" disabled={sinRevisar === 0 || estado.revisandoTodos || estado.ocupado} aria-busy={estado.revisandoTodos || undefined} onClick={() => void controlador.revisarTodos()} data-revisar-todos>
            {estado.revisandoTodos ? 'Revisando todos…' : 'Revisar todos'}
          </Button>
        </div>
      </div>
      <Selector estado={estado} controlador={controlador} rotuloId={`${id}-rotulo`} />

      <div data-especialista data-especialista-nombre={v.nombre} data-estado-especialista={v.estado} className="mt-5">
        <h3 className="text-lg font-bold tracking-tight" data-especialista-titulo>
          Especialista de {v.titulo.toLowerCase()}
        </h3>

        {v.silenciadas.length > 0 ? (
          <p className="mt-3 rounded-md border border-trazo bg-hundido px-3 py-2 text-sm" data-silenciadas>
            Silenciada por un rechazo reciente (menos de {v.silencioDias} días), no se repite: <span className="font-semibold">{v.silenciadas.map((s) => s.etiqueta).join(', ')}</span>.
          </p>
        ) : null}

        <div className="mt-3" aria-live="polite" aria-busy={v.estado === 'revisando' || undefined}>
          {v.estado === 'revisando' ? (
            <div className="panel space-y-3 p-5" data-especialista-revisando>
              <p role="status" className="text-sm font-semibold text-tenue">
                El especialista de {v.titulo.toLowerCase()} está revisando…
              </p>
              <Esqueleto className="h-5 w-3/4" />
              <Esqueleto className="h-20 w-full" />
              <Esqueleto className="h-28 w-full" />
            </div>
          ) : null}
          {hayRecomendacion ? (
            <div data-recomendacion-del-especialista>
              <GenUiRenderer sobre={v.recomendacion!.sobre} onMensaje={(m) => controlador.accionarRecomendacion(m)} />
              <fieldset className="mt-3 rounded-lg border border-trazo bg-superficie px-4 py-3 shadow-tarjeta" disabled={ocupado} data-rol-especialista>
                <legend className="px-1 text-sm font-semibold">Aceptar o descartar como</legend>
                <div className="flex flex-wrap gap-x-2 gap-y-1">
                  {roles.map((r) => (
                    <label key={r} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-2 text-sm hover:bg-hundido">
                      <input type="radio" name={`${id}-rol`} value={r} checked={r === rol} onChange={() => controlador.elegirRolEspecialista(r)} className="size-4 accent-persona" />
                      <span className="font-semibold">{r}</span>
                    </label>
                  ))}
                </div>
                <p className="mt-1 text-sm text-tenue">El servidor verifica el permiso de ese rol; la pantalla manda solo el identificador de la recomendación.</p>
              </fieldset>
            </div>
          ) : v.estado !== 'revisando' ? (
            <p data-especialista-sin-recomendacion>{textoSinRecomendacion(v)}</p>
          ) : null}
          {aviso ? (
            <p className="mt-3 zona-rechazo px-3 py-2 text-sm" data-aviso-especialista>
              {aviso}
            </p>
          ) : null}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          <Button variant={v.estado === 'sin_revisar' ? 'primary' : 'secondary'} className="min-h-11" disabled={ocupado || v.estado === 'revisando'} onClick={() => void controlador.revisarEspecialista(v.nombre)} data-revisar-de-nuevo>
            {ocupadoElegido ? 'Revisando…' : v.estado === 'sin_revisar' ? 'Revisar' : 'Revisar de nuevo'}
          </Button>
          <span className="text-xs text-tenue" data-rondas>
            Revisiones en esta sesión: {v.rondas}
          </span>
        </div>

        <Memoria v={v} ocupado={ocupado || v.estado === 'revisando'} alBorrar={() => void controlador.borrarMemoriaEspecialista(v.nombre)} />
      </div>
    </section>
  );
}
