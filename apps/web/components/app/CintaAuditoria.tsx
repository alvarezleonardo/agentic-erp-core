'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import type { EstadoApp } from '@/lib/cliente/controlador';
import { cn } from '@/lib/utils';

const FORMATO_HORA = new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
/** Hora de Buenos Aires del evento (el ts original queda intacto en el JSON desplegable). */
const horaDe = (ts: unknown): string => {
  const ms = typeof ts === 'string' ? Date.parse(ts) : NaN;
  return Number.isNaN(ms) ? '--:--:--' : FORMATO_HORA.format(ms);
};
const textoDe = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Garantias con su estado real. Una que da falso se ve en rojo y con la palabra, no se esconde. */
function Garantias({ estado }: { estado: EstadoApp }) {
  const g = estado.garantias;
  if (!g) return <p className="text-sm text-tenue">Las garantías se verifican después de cada turno.</p>;
  return (
    <div data-garantias data-todas-ok={g.todasOk}>
      <ul className="space-y-2">
        {g.garantias.map((x) => (
          <li key={x.id} data-garantia={x.id} data-ok={x.ok} className={cn('rounded-md border px-3 py-2 text-sm', x.ok ? 'border-ok/30 bg-ok-f' : 'border-rechazo/40 bg-rechazo-f')}>
            <span className={cn('mr-2 inline-block rounded-full border px-2 py-0.5 align-baseline text-[0.6875rem] leading-none font-bold uppercase', x.ok ? 'border-ok/40 bg-superficie text-ok' : 'border-rechazo/50 bg-superficie text-rechazo')}>{x.ok ? 'Se cumple' : 'No se cumple'}</span>
            {x.texto}
          </li>
        ))}
      </ul>
      <p className="datos mt-3 text-sm text-tenue" data-contador-global>
        Escrituras confirmadas: <span className="font-semibold">{g.escriturasConfirmadas}</span> · llamadas al modelo: {g.llamadasAlModelo} · turnos: {g.turnos}
      </p>
    </div>
  );
}

/**
 * Cinta de auditoria: cada evento de la traza, en vivo y tal como lo mando el servidor (ya redactado), mas las
 * garantias verificadas. En pantallas anchas es una cinta colapsable; en angostas es el panel de la pestana.
 */
export function CintaAuditoria({ estado, modo }: { estado: EstadoApp; modo: 'cinta' | 'panel' }) {
  const id = useId();
  const [abierta, setAbierta] = useState(false);
  const [copiado, setCopiado] = useState<'no' | 'si' | 'fallo'>('no');
  const lista = useRef<HTMLDivElement>(null);
  const expandida = modo === 'panel' || abierta;
  const { traza, garantias } = estado;
  const ultimo = traza.at(-1);
  // Sin garantias verificadas todavia no hay nada que celebrar: va en `tenue`. Verde solo cuando se verificaron y se cumplen.
  const todasOk = garantias?.todasOk;

  useEffect(() => {
    if (expandida && lista.current) lista.current.scrollTop = lista.current.scrollHeight;
  }, [traza.length, expandida]);

  useEffect(() => {
    if (copiado === 'no') return;
    const t = setTimeout(() => setCopiado('no'), 2500);
    return () => clearTimeout(t);
  }, [copiado]);

  async function copiar(): Promise<void> {
    const jsonl = traza.map((e) => JSON.stringify(e)).join('\n');
    try {
      await navigator.clipboard.writeText(jsonl);
      setCopiado('si');
    } catch {
      setCopiado('fallo');
    }
  }

  const resumenGarantias = garantias ? `${garantias.garantias.filter((g) => g.ok).length} de ${garantias.garantias.length} garantías se cumplen` : 'Garantías sin verificar todavía';

  return (
    <section aria-label="Cinta de auditoría" data-cinta data-abierta={expandida} className={cn('flex min-h-0 flex-col bg-superficie', modo === 'cinta' ? 'border-t border-trazo shadow-[0_-8px_24px_-16px_rgb(16_27_44/0.25)]' : 'flex-1', modo === 'cinta' && expandida && 'h-[38vh]')}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 sm:px-5">
        {modo === 'cinta' ? (
          <Button variant="secondary" className="min-h-9 px-3.5 py-1" aria-expanded={abierta} aria-controls={`${id}-cuerpo`} onClick={() => setAbierta((a) => !a)}>
            {abierta ? 'Cerrar cinta de auditoría' : 'Abrir cinta de auditoría'}
          </Button>
        ) : (
          <h2 className="text-lg font-bold tracking-tight">Auditoría</h2>
        )}
        <p className="chip datos text-tinta" data-contador-eventos>
          {traza.length} {traza.length === 1 ? 'evento' : 'eventos'}
        </p>
        <p className={cn('rounded-full border px-3 py-1 text-sm font-semibold', todasOk === undefined ? 'border-trazo bg-hundido text-tenue' : todasOk ? 'border-ok/30 bg-ok-f text-ok' : 'border-rechazo/40 bg-rechazo-f text-rechazo')} data-resumen-garantias data-ok={todasOk}>
          {resumenGarantias}
          {garantias ? <span className="datos font-normal text-tinta"> · escrituras confirmadas: {garantias.escriturasConfirmadas}</span> : null}
        </p>
        {!expandida && ultimo ? (
          <p className="id min-w-0 flex-1 truncate text-sm text-tenue" data-ultimo-evento>
            Último: {horaDe(ultimo.ts)} {ultimo.evento}
            {textoDe(ultimo['agente']) ? ` · ${textoDe(ultimo['agente'])}` : ''}
            {textoDe(ultimo['tool']) ? ` · ${textoDe(ultimo['tool'])}` : ''}
            {ultimo['iniciada_por'] === 'servidor' ? ' · automática' : ''}
          </p>
        ) : null}
        {expandida ? (
          <div className="ml-auto flex items-center gap-3">
            <p role="status" className="text-sm text-tenue">
              {copiado === 'si' ? 'JSONL copiado' : copiado === 'fallo' ? 'No se pudo copiar: el navegador no dio permiso' : ''}
            </p>
            <Button variant="secondary" className="min-h-9 px-3 py-1" disabled={traza.length === 0} onClick={() => void copiar()}>
              Copiar JSONL
            </Button>
          </div>
        ) : null}
      </div>

      <div id={`${id}-cuerpo`} hidden={!expandida} className={cn('min-h-0 flex-1 gap-5 overflow-y-auto border-t border-trazo bg-hundido p-3 sm:px-5 sm:py-4', expandida && 'flex flex-col lg:flex-row')}>
        <div className="shrink-0 lg:order-2 lg:w-96 lg:overflow-y-auto">
          <h3 className="mb-2 text-sm font-bold tracking-tight">Garantías verificadas por el servidor</h3>
          <Garantias estado={estado} />
        </div>
        <div className="min-w-0 shrink-0 lg:order-1 lg:min-h-0 lg:flex-1 lg:overflow-y-auto" ref={lista} tabIndex={0} role="region" aria-label="Eventos de la traza">
          <ol role="log" aria-live="off" aria-label="Eventos de auditoría en formato JSONL" className="space-y-1" data-traza>
            {traza.length === 0 ? <li className="text-sm text-tenue">Todavía no hay eventos. Cada paso del agente aparece acá en cuanto el servidor lo registra.</li> : null}
            {traza.map((e, i) => (
              <li key={i} className="gu-linea" style={{ ['--i' as string]: String(i % 12) }} data-evento={e.evento}>
                <details>
                  <summary className="id cursor-pointer rounded-md px-1.5 py-1 text-sm break-words hover:bg-superficie">
                    <span className="text-tenue">{horaDe(e.ts)}</span> <span className="font-semibold">{e.evento}</span>
                    {textoDe(e['agente']) ? <span className="text-servidor"> · {textoDe(e['agente'])}</span> : null}
                    {textoDe(e['tool']) ? <span className="text-modelo"> · {textoDe(e['tool'])}</span> : null}
                    {e['iniciada_por'] === 'servidor' ? <span className="text-tenue" data-automatico> · revisión automática, sin persona</span> : null}
                  </summary>
                  <pre className="id mt-1 mb-2 rounded-md border border-trazo bg-superficie p-2.5 text-xs break-all whitespace-pre-wrap" data-json>
                    {JSON.stringify(e)}
                  </pre>
                </details>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
