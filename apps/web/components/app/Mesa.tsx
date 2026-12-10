'use client';

import { useLayoutEffect, useRef } from 'react';
import { GenUiRenderer } from '@/components/genui/GenUiRenderer';
import { Procedencia } from '@/components/genui/Procedencia';
import type { Controlador, EstadoApp } from '@/lib/cliente/controlador';
import { EntradaDeComprobante } from './EntradaDeComprobante';
import { Especialistas } from './Especialistas';
import { ParteDelDia } from './ParteDelDia';
import { mesaVacia, Tesis } from './Tesis';

/**
 * La mesa: lo que el agente puso sobre la mesa en el turno actual. Dibuja los sobres del slot principal con el
 * renderer generico y manda los toasts a la zona de avisos. Mueve el foco al comprobante cuando llega y al aviso
 * cuando el servidor lo confirma o lo rechaza (si la mesa no se esta viendo, el foco espera a que se vea).
 */
export function Mesa({ estado, controlador, visible }: { estado: EstadoApp; controlador: Controlador; visible: boolean }) {
  const { mesa } = estado;
  const comprobanteRef = useRef<HTMLDivElement>(null);
  const avisosRef = useRef<HTMLDivElement>(null);
  const resultadoRef = useRef<HTMLDivElement>(null);
  const versionAtendida = useRef(0);
  const pendiente = useRef<'comprobante' | 'aviso' | null>(null);

  const tarjeta = mesa.items.find((i) => i.sobre['component'] === 'ConfirmationCard');
  const claveTarjeta = tarjeta?.id ?? null;
  const resultado = tarjeta?.resultado;
  const previo = useRef<{ clave: string | null; resultado: unknown }>({ clave: null, resultado: undefined });

  // El foco pasa al comprobante cuando llega y al aviso cuando el servidor lo confirma o lo rechaza. Si la mesa no se
  // esta viendo (pestana oculta), el foco espera a que se vea. `resultado` cambia de identidad con cada respuesta.
  useLayoutEffect(() => {
    const p = previo.current;
    if (claveTarjeta && claveTarjeta !== p.clave) pendiente.current = 'comprobante';
    if (resultado && resultado !== p.resultado && (resultado.tipo === 'confirmada' || resultado.tipo === 'rechazada')) pendiente.current = 'aviso';
    previo.current = { clave: claveTarjeta, resultado };
    if (!visible || !pendiente.current) return;
    const destino = pendiente.current === 'comprobante' ? comprobanteRef.current : avisosRef.current;
    if (!destino) return;
    pendiente.current = null;
    // El comprobante se trae por su borde de arriba: con el parte plegado encima, el foco solo no deja ver donde empieza.
    if (destino === comprobanteRef.current) {
      destino.focus({ preventScroll: true });
      destino.scrollIntoView({ block: 'start' });
    } else destino.focus();
  });

  // Lo que se pidio desde el parte y no es un comprobante (un detalle, una tabla) se trae a la vista: el parte queda plegado arriba.
  const ultimo = estado.turnos.at(-1);
  const desdeParte = ultimo?.desdeParte === true || ultimo?.desdeEspecialista !== undefined;
  useLayoutEffect(() => {
    if (mesa.version === versionAtendida.current) return;
    if (!visible) return;
    versionAtendida.current = mesa.version;
    if (desdeParte && !tarjeta && resultadoRef.current) resultadoRef.current.focus();
  });

  const vacia = mesaVacia(estado);
  const antes = estado.escriturasAntes;
  const ahora = estado.garantias?.escriturasConfirmadas;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-fondo p-3 sm:p-6">
      <h2 className="sr-only">Mesa</h2>
      <div ref={avisosRef} tabIndex={-1} role="region" aria-label="Avisos" aria-live="polite" data-avisos className="foco-programatico mb-3 space-y-3 empty:hidden">
        {estado.avisosMesa.map((a) => (
          <div key={a.codigo} role="status" data-aviso={a.codigo} className="rounded-lg border border-trazo bg-superficie p-4 shadow-tarjeta">
            <p className="text-sm">
              <span className="font-semibold">Aviso</span>
              <span className="id ml-2 text-xs text-tenue">{a.codigo}</span>
            </p>
            <p className="mt-1 text-base">{a.mensaje}</p>
            {antes !== undefined && ahora !== undefined ? (
              <p className="mt-2">
                <Procedencia quien="servidor" palabra="contado por el servidor">
                  <span data-contador-escrituras className="datos text-base font-semibold">
                    Escrituras confirmadas: {antes} antes, {ahora} ahora{antes === ahora ? ' (no cambió)' : ''}
                  </span>
                </Procedencia>
              </p>
            ) : null}
          </div>
        ))}
        {mesa.avisos.map((s) => (
          <GenUiRenderer key={String(s['message_id'])} sobre={s} onMensaje={() => undefined} />
        ))}
      </div>

      {vacia ? (
        <div data-mesa-vacia>
          <Tesis />
        </div>
      ) : null}

      {Object.keys(estado.especialistas).length > 0 ? (
        <div className="mb-5">
          <Especialistas estado={estado} controlador={controlador} />
        </div>
      ) : null}

      <div className="mb-5">
        <ParteDelDia parte={estado.parte} hechas={estado.accionesHechas} ocupado={estado.ocupado} accionEnCurso={estado.accionEnCurso} plegado={!vacia} alAccionar={(a, aviso) => void controlador.accionarDesdeParte(a, aviso.titulo)} alReintentar={() => void controlador.reintentarRevision()} />
      </div>

      <div ref={resultadoRef} tabIndex={-1} role="group" aria-label="Resultado" className="foco-programatico space-y-6 empty:hidden">
        {mesa.items.map((item) => {
          const esTarjeta = item.sobre['component'] === 'ConfirmationCard';
          const cuerpo = <GenUiRenderer sobre={item.sobre} onMensaje={(m) => controlador.enviarDesdeComponente(m)} reloj={controlador.reloj} {...(item.resultado ? { resultado: item.resultado } : {})} />;
          return esTarjeta ? (
            <div key={item.id} ref={comprobanteRef} tabIndex={-1} role="group" aria-label="Comprobante de la propuesta" className="foco-programatico" data-comprobante>
              <EntradaDeComprobante>{cuerpo}</EntradaDeComprobante>
            </div>
          ) : (
            <div key={item.id} data-item-mesa>
              {cuerpo}
            </div>
          );
        })}
      </div>
    </div>
  );
}
