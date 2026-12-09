'use client';

import { useId } from 'react';
import { Button } from '@/components/ui/button';
import { Esqueleto } from '@/components/ui/esqueleto';
import { GenUiRenderer } from '@/components/genui/GenUiRenderer';
import { Procedencia } from '@/components/genui/Procedencia';
import { ROL_ESPECIALISTA_INICIAL, type Controlador, type EstadoApp } from '@/lib/cliente/controlador';
import type { RecuerdoVista, VistaEspecialista } from '@/lib/servidor/tipos';

const DESENLACE: Record<RecuerdoVista['desenlace'], string> = { pendiente: 'Pendiente', aceptada: 'Aceptada', rechazada: 'Descartada', ignorada: 'Ignorada', vencida: 'Vencida' };

/** Texto de cada estado en que no hay una recomendacion para decidir. Todo sale de lo que informo el servidor. */
function textoSinRecomendacion(v: VistaEspecialista): string {
  switch (v.estado) {
    case 'sin_situaciones':
      return 'El servidor no detectó ninguna situación de tesorería para recomendar.';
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
      <summary className="flex min-h-11 cursor-pointer items-center transition-colors rounded-md text-sm font-semibold text-servidor hover:underline">
        Lo que recuerda el especialista <span className="datos font-normal text-tenue">({recuerdos.length})</span>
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
                {r.tool ? <span className="id text-xs text-tenue">{r.tool}</span> : null}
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
        <Button variant="danger" disabled={ocupado || (recuerdos.length === 0 && v.estado !== 'recomendacion')} onClick={alBorrar} data-borrar-memoria>
          Borrar lo que recuerda
        </Button>
      </div>
    </details>
  );
}

/**
 * El especialista de tesoreria (ADR-005): una ronda que el servidor corre solo al abrir la sesion, con un rol de solo lectura. Su
 * recomendacion (consejo, motivo, evidencia con origen y fecha, y la accion que se ofrece) se dibuja con el mismo `Recommendation` de siempre.
 * Aceptar y Descartar mandan solo el `recomendacion_id`: el servidor la resuelve con el rol que se elige aca.
 */
export function EspecialistaTesoreria({ estado, controlador }: { estado: EstadoApp; controlador: Controlador }) {
  const id = useId();
  const v = estado.especialista;
  if (!v) return null;
  const rol = estado.rolEspecialista ?? ROL_ESPECIALISTA_INICIAL;
  const roles = estado.sesion?.roles ?? [];
  const ocupado = estado.ocupado || estado.especialistaOcupado === true;
  const hayRecomendacion = v.estado === 'recomendacion' && v.recomendacion;
  const aviso = estado.avisoEspecialista;
  return (
    <section aria-labelledby={`${id}-titulo`} data-especialista data-estado-especialista={v.estado} className="@container">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 id={`${id}-titulo`} className="text-xl font-bold tracking-tight">
          Especialista de tesorería
        </h2>
        <Procedencia quien="servidor" palabra="iniciada por el servidor, sin persona" />
      </header>
      <p className="mt-2 mb-4 max-w-3xl text-sm text-tenue" data-especialista-intro>
        Revisó tesorería por su cuenta al abrir la sesión, con un rol de solo lectura y topes de gasto y de pasos. <span className="font-semibold text-tinta">No ejecutó nada</span>: propone y decidís vos.{' '}
        {v.modelo === 'guionado' ? 'En esta demo el modelo es un guion: el consejo está escrito de antemano. Las cifras, su fuente y su fecha las calcula el servidor.' : 'El consejo lo redactó un modelo real (modo local). Las cifras, su fuente y su fecha las calcula el servidor.'}
      </p>

      {v.silenciadas.length > 0 ? (
        <p className="mt-3 rounded-md border border-trazo bg-hundido px-3 py-2 text-sm" data-silenciadas>
          Silenciada por un rechazo reciente (menos de {v.silencioDias} días), no se repite: <span className="font-semibold">{v.silenciadas.map((s) => s.etiqueta).join(', ')}</span>.
        </p>
      ) : null}

      <div className="mt-3" aria-live="polite" aria-busy={v.estado === 'revisando' || undefined}>
        {v.estado === 'revisando' ? (
          <div className="panel space-y-3 p-5" data-especialista-revisando>
            <p role="status" className="text-sm font-semibold text-tenue">
              El especialista está revisando tesorería…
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
                  <label key={r} className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md px-2 text-sm hover:bg-hundido">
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
        <Button variant="secondary" disabled={ocupado || v.estado === 'revisando'} onClick={() => void controlador.revisarEspecialista()} data-revisar-de-nuevo>
          {estado.especialistaOcupado ? 'Revisando…' : 'Revisar de nuevo'}
        </Button>
        <span className="text-xs text-tenue" data-rondas>
          Revisiones en esta sesión: {v.rondas}
        </span>
      </div>

      <Memoria v={v} ocupado={ocupado || v.estado === 'revisando'} alBorrar={() => void controlador.borrarMemoriaEspecialista()} />
    </section>
  );
}
