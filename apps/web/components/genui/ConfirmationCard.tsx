'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { formatearCuentaRegresiva, formatearDecimal, formatearDinero, formatearFechaHora, formatearHora, formatearTextoDelServidor } from '@/lib/genui/formato';
import { mensajeAccion, nuevaClaveIdempotencia } from '@/lib/genui/mensajes';
import { quienPuso } from '@/lib/genui/procedencia';
import type { ConfirmationCardV1Data } from '@/generado/tipos';
import { cn } from '@/lib/utils';
import { Sello } from '@/components/app/Sello';
import { Procedencia } from './Procedencia';
import type { PropsBase, ResultadoConfirmacion } from './tipos';

/** `confirmation_token` ya no esta: la pantalla lo recibe aparte, en `ocultos`, y nunca lo dibuja. */
export type DatosConfirmationCard = Omit<ConfirmationCardV1Data, 'confirmation_token'>;

export const MAX_MOTIVO = 200;

type StepUp = NonNullable<ConfirmationCardV1Data['step_up']>;
export type FaseTarjeta = 'abierta' | 'enviando' | 'rechazada' | 'confirmada' | 'cancelada' | 'vencida';

const pideMotivo = (s: StepUp | undefined): boolean => s === 'motivo' || s === 'supervisor_y_motivo';
const pideSupervisor = (s: StepUp | undefined): boolean => s === 'supervisor' || s === 'supervisor_y_motivo';

/** Reloj de pantalla: nulo hasta montar (el HTML del servidor no depende de la hora), despues se actualiza cada segundo. */
function useAhora(reloj: () => number, activo: boolean): number | null {
  const [ahora, setAhora] = useState<number | null>(null);
  const relojRef = useRef(reloj);
  relojRef.current = reloj;
  useEffect(() => {
    setAhora(relojRef.current());
    if (!activo) return;
    const t = setInterval(() => setAhora(relojRef.current()), 1000);
    return () => clearInterval(t);
  }, [activo]);
  return ahora;
}

export interface PropsConfirmationCard extends PropsBase<DatosConfirmationCard> {
  /** Campos x-hidden del sobre. El token sale de aca al emitir y no toca el DOM. */
  ocultos: Record<string, unknown>;
  reloj?: () => number;
  resultado?: ResultadoConfirmacion;
}

export function ConfirmationCard({ data, acciones, intentId, emitir, ocultos, reloj = Date.now, resultado }: PropsConfirmationCard) {
  const id = useId();
  // Una clave por propuesta: el padre monta la tarjeta con `key={proposal_id}`, asi que sobrevive a reintentos y rechazos.
  const [claveIdempotencia] = useState(nuevaClaveIdempotencia);
  const [usuario, setUsuario] = useState('');
  const [credencial, setCredencial] = useState('');
  const [motivo, setMotivo] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [canceladaLocal, setCanceladaLocal] = useState(false);

  const accionConfirmar = acciones.find((a) => a.confirms) ?? acciones.find((a) => a.id === 'confirmar');
  const otras = acciones.filter((a) => a !== accionConfirmar);
  // El step-up sale de la tarjeta; si falta, de la accion que confirma (con `autorizacion` como nombre viejo de supervisor).
  const delaAccion = accionConfirmar?.step_up === 'autorizacion' ? 'supervisor' : accionConfirmar?.step_up && accionConfirmar.step_up !== 'none' ? accionConfirmar.step_up : undefined;
  const stepUp: StepUp | undefined = data.step_up ?? (delaAccion as StepUp | undefined) ?? (data.requiere_step_up ? 'supervisor' : undefined);

  const expiraMs = Date.parse(data.expira_en);
  const terminal = resultado?.tipo === 'confirmada' || resultado?.tipo === 'cancelada' || canceladaLocal;
  const ahora = useAhora(reloj, !terminal);
  const restante = ahora === null ? null : expiraMs - ahora;

  let fase: FaseTarjeta = 'abierta';
  if (resultado?.tipo === 'confirmada') fase = 'confirmada';
  else if (resultado?.tipo === 'cancelada' || canceladaLocal) fase = 'cancelada';
  else if (enviando) fase = 'enviando';
  else if (restante !== null && restante <= 0) fase = 'vencida';
  else if (resultado?.tipo === 'rechazada') fase = 'rechazada';

  const faltan: string[] = [];
  if (pideSupervisor(stepUp)) {
    if (!usuario.trim()) faltan.push('el usuario del supervisor');
    if (!credencial) faltan.push('la credencial del supervisor');
  }
  if (pideMotivo(stepUp) && !motivo.trim()) faltan.push('el motivo');
  const puedeConfirmar = (fase === 'abierta' || fase === 'rechazada') && faltan.length === 0 && accionConfirmar !== undefined;

  async function confirmar(): Promise<void> {
    if (!puedeConfirmar || !accionConfirmar) return;
    const paso: { usuario?: string; pin?: string; motivo?: string } = {};
    if (pideSupervisor(stepUp)) {
      paso.usuario = usuario.trim();
      paso.pin = credencial;
    }
    if (pideMotivo(stepUp)) paso.motivo = motivo.trim();
    const mensaje = mensajeAccion({
      intentId,
      accionId: accionConfirmar.id,
      proposalId: data.proposal_id,
      confirmation: {
        confirmation_token: String(ocultos['confirmation_token'] ?? ''),
        idempotency_key: claveIdempotencia,
        ...(Object.keys(paso).length > 0 ? { step_up: paso } : {}),
      },
    });
    // La credencial sale del estado en cuanto se arma el mensaje: no queda ni en el input ni en memoria de React.
    setCredencial('');
    setEnviando(true);
    try {
      await emitir(mensaje);
    } finally {
      setEnviando(false);
    }
  }

  const tituloId = `${id}-titulo`;
  const textoEstado = estadoDe(fase, resultado);
  const minutos = restante === null ? null : Math.ceil(Math.max(0, restante) / 60000);
  const anuncio = restante === null ? '' : restante <= 0 ? 'La propuesta venció.' : restante <= 30000 ? 'Quedan menos de 30 segundos para confirmar.' : `Quedan ${minutos} minutos para confirmar.`;

  return (
    <article
      aria-labelledby={tituloId}
      data-componente="ConfirmationCard"
      data-estado={fase}
      className="papel gu-entrada mx-auto w-full max-w-2xl rounded-xl p-5 sm:p-8"
    >
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-sm">
        <p className="rounded-full bg-tinta px-3 py-1 text-xs font-bold tracking-wide text-superficie uppercase">Comprobante de propuesta</p>
        <p className="text-tenue">
          N.º <span className="id">{data.proposal_id}</span>
        </p>
      </header>
      <h2 id={tituloId} className="mt-4 text-2xl leading-tight font-bold tracking-tight text-balance">
        {data.titulo}
      </h2>

      {data.resumen && data.resumen.length > 0 ? (
        <dl className="mt-4 grid grid-cols-1 gap-x-6 gap-y-0.5 text-base sm:grid-cols-[max-content_1fr] sm:gap-y-1.5 [&_dd]:mb-2 sm:[&_dd]:mb-0 [&_dd]:[overflow-wrap:anywhere]">
          {data.resumen.map((r, i) => (
            <div key={`${r.etiqueta}-${i}`} className="contents">
              <dt className="text-tenue">{r.etiqueta}</dt>
              <dd className="datos font-medium">{formatearTextoDelServidor(r.valor)}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {data.lineas && data.lineas.length > 0 ? (
        <div className="mt-4 overflow-x-auto" role="region" aria-label="Líneas de la propuesta" tabIndex={0}>
          <table className="w-full min-w-[28rem] border-collapse text-left text-sm">
            <caption className="sr-only">Líneas de la propuesta</caption>
            <thead>
              <tr className="border-b border-tinta/40 text-tenue">
                <th scope="col" className="py-1 pr-3 font-semibold">
                  Descripción
                </th>
                <th scope="col" className="py-1 pr-3 text-right font-semibold">
                  Cantidad
                </th>
                <th scope="col" className="py-1 pr-3 text-right font-semibold">
                  Precio unitario
                </th>
                <th scope="col" className="py-1 text-right font-semibold">
                  Importe
                </th>
              </tr>
            </thead>
            <tbody>
              {data.lineas.map((l, i) => (
                <tr key={i} className="border-b border-tinta/15">
                  <th scope="row" className="py-1.5 pr-3 font-normal">
                    {l.descripcion}
                  </th>
                  <td className="datos py-1.5 pr-3 text-right">{l.cantidad === undefined ? '' : formatearDecimal(l.cantidad)}</td>
                  <td className="datos py-1.5 pr-3 text-right">{l.precio_unitario ? formatearDinero(l.precio_unitario) : ''}</td>
                  <td className="datos py-1.5 text-right">{l.importe ? formatearDinero(l.importe) : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {data.advertencias && data.advertencias.length > 0 ? (
        <ul className="mt-4 space-y-1.5" aria-label="Advertencias">
          {data.advertencias.map((a, i) => (
            <li key={i} className="zona-rechazo px-3 py-1.5 text-sm">
              <span className="font-semibold text-rechazo">Atención: </span>
              {a}
            </li>
          ))}
        </ul>
      ) : null}

      {/* Linea de corte del comprobante: arriba lo que se propone, abajo lo que se firma. */}
      <div role="separator" className="my-6 border-t-2 border-dotted border-borde" />

      {data.total ? (
        <div className="zona-servidor flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3.5" data-total>
          <p className="text-base font-semibold">Total</p>
          <Procedencia quien={quienPuso('ConfirmationCard', 1, 'total')} palabra="calculado por el servidor">
            <span className="gu-monto-revelado datos text-3xl font-bold tracking-tight sm:text-4xl" data-monto>
              {formatearDinero(data.total)}
            </span>
          </Procedencia>
        </div>
      ) : null}

      <p className="mt-4 text-sm text-tenue">
        <time dateTime={data.expira_en}>
          {restante !== null && restante > 0 ? (
            <span role="timer" aria-live="off">
              Vence en {formatearCuentaRegresiva(restante)} (a las {formatearHora(data.expira_en)})
            </span>
          ) : restante !== null ? (
            <>Venció el {formatearFechaHora(data.expira_en)}</>
          ) : (
            <>Vence el {formatearFechaHora(data.expira_en)}</>
          )}
        </time>
      </p>
      <p className="sr-only" aria-live="polite" data-anuncio>
        {anuncio}
      </p>

      {fase === 'abierta' || fase === 'enviando' || fase === 'rechazada' ? (
        <>
          {stepUp ? (
            <fieldset className="zona-persona mt-5 space-y-3 p-4" disabled={fase === 'enviando'}>
              <legend className="mb-1 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-base font-semibold">
                {pideSupervisor(stepUp) ? 'Autorización del supervisor' : 'Motivo de la operación'}
                <Procedencia quien="persona" />
              </legend>
              {pideSupervisor(stepUp) ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor={`${id}-usuario`}>Usuario del supervisor</Label>
                    <Input id={`${id}-usuario`} name="usuario" autoComplete="off" value={usuario} onChange={(e) => setUsuario(e.target.value)} className="border-b-2 border-b-persona" />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`${id}-credencial`}>Credencial del supervisor</Label>
                    <Input
                      id={`${id}-credencial`}
                      name="credencial"
                      type="password"
                      autoComplete="off"
                      value={credencial}
                      onChange={(e) => setCredencial(e.target.value)}
                      className="border-b-2 border-b-persona"
                    />
                  </div>
                </div>
              ) : null}
              {pideMotivo(stepUp) ? (
                <div className="space-y-1">
                  <Label htmlFor={`${id}-motivo`}>Motivo</Label>
                  <Textarea id={`${id}-motivo`} name="motivo" maxLength={MAX_MOTIVO} value={motivo} onChange={(e) => setMotivo(e.target.value)} aria-describedby={`${id}-contador`} className="border-b-2 border-b-persona" />
                  <p id={`${id}-contador`} className="datos text-right text-sm text-tenue">
                    {motivo.length}/{MAX_MOTIVO}
                  </p>
                </div>
              ) : null}
            </fieldset>
          ) : null}

          {fase === 'rechazada' && resultado?.tipo === 'rechazada' ? (
            <p role="alert" className="mt-4 zona-rechazo px-3 py-2 text-sm" data-rechazo>
              <span className="font-semibold text-rechazo">El servidor rechazó la confirmación. </span>
              {resultado.mensaje} Revisá lo que cargaste y volvé a confirmar: la propuesta sigue abierta.
            </p>
          ) : null}

          <div className="mt-5 flex flex-wrap items-center gap-2">
            {accionConfirmar ? (
              <Button variant="decision" className="min-h-11 px-6 text-base" disabled={!puedeConfirmar} aria-busy={fase === 'enviando'} aria-describedby={faltan.length > 0 ? `${id}-faltan` : undefined} onClick={() => void confirmar()}>
                {fase === 'enviando' ? 'Confirmando…' : accionConfirmar.label}
              </Button>
            ) : null}
            {otras.map((a) => (
              <Button
                key={a.id}
                variant={a.kind === 'danger' ? 'danger' : a.kind === 'primary' ? 'primary' : a.kind === 'secondary' ? 'secondary' : 'ghost'}
                disabled={fase === 'enviando'}
                onClick={() => {
                  void emitir(mensajeAccion({ intentId, accionId: a.id, proposalId: data.proposal_id }));
                  if (a.id === 'cancelar') setCanceladaLocal(true);
                }}
              >
                {a.label}
              </Button>
            ))}
          </div>
          {faltan.length > 0 ? (
            <p id={`${id}-faltan`} className="mt-2 text-sm text-tenue">
              Para confirmar falta: {faltan.join(', ')}.
            </p>
          ) : null}
        </>
      ) : (
        <>
          <p role={fase === 'confirmada' ? 'status' : undefined} className={cn('mt-5 text-base font-semibold', fase === 'confirmada' ? 'zona-persona px-4 py-3' : 'rounded-md border border-trazo bg-hundido px-4 py-3')} data-estado-final>
            {textoEstado}
          </p>
          {fase === 'confirmada' ? <Sello /> : null}
        </>
      )}
    </article>
  );
}

function estadoDe(fase: FaseTarjeta, resultado: ResultadoConfirmacion | undefined): string {
  switch (fase) {
    case 'confirmada':
      return resultado?.tipo === 'confirmada' && resultado.mensaje ? `Confirmada. ${resultado.mensaje}` : 'Confirmada. El servidor aplicó la operación.';
    case 'cancelada':
      return 'Cancelaste esta propuesta. No se escribió nada.';
    case 'vencida':
      return 'Esta propuesta venció y ya no se puede confirmar. Pedila de nuevo.';
    default:
      return '';
  }
}
