'use client';

import { Component, useCallback, useState, type ReactNode } from 'react';
import type { MensajeCliente } from '@/generado/tipos';
import { ErrorDeContrato, validarSalida } from '@/lib/genui/mensajes';
import { analizarSobre, type DatosPorComponente, type NombreComponente } from '@/lib/genui/validar';
import { AvisoContrato } from './AvisoContrato';
import { Clarification } from './Clarification';
import { ConfirmationCard, type DatosConfirmationCard } from './ConfirmationCard';
import { DataTable } from './DataTable';
import { DetailCard } from './DetailCard';
import { ErrorNotice } from './ErrorNotice';
import { FormCard } from './FormCard';
import { KpiTiles } from './KpiTiles';
import { Recommendation } from './Recommendation';
import { StatusToast } from './StatusToast';
import { TrendChart } from './TrendChart';
import type { Accion, Emitir, ResultadoConfirmacion } from './tipos';

export interface PropsGenUiRenderer {
  /** El sobre tal como llego: dato NO confiable. Se valida entero antes de dibujar nada. */
  sobre: unknown;
  /** Recibe cada mensaje de la pantalla (ui.action, ui.dismissed, user.input de un formulario), ya validado. */
  onMensaje: (mensaje: MensajeCliente) => void | Promise<void>;
  /** Reloj en ms para el vencimiento de la ConfirmationCard (por defecto `Date.now`). */
  reloj?: () => number;
  /** Respuesta del servidor a una confirmacion, para la ConfirmationCard de este sobre. */
  resultado?: ResultadoConfirmacion;
}

/** Atrapa lo que el schema no puede garantizar (p. ej. series de distinto largo): aviso local, nada a medias. */
class Limite extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error };
  }
  override componentDidCatch(error: Error): void {
    console.error('[genui] un componente no se pudo dibujar:', error.message);
  }
  override render(): ReactNode {
    return this.state.error ? <AvisoContrato motivo="El componente no se pudo dibujar con estos datos." detalle={[this.state.error.message]} /> : this.props.children;
  }
}

const TEXTO_MOTIVO = {
  sobre_invalido: 'El sobre no cumple envelope.schema.json.',
  componente_desconocido: 'Componente desconocido.',
  version_desconocida: 'Version de componente desconocida.',
  datos_invalidos: 'La data del componente no cumple su schema.',
} as const;

export function GenUiRenderer({ sobre, onMensaje, reloj, resultado }: PropsGenUiRenderer) {
  const [fallaSalida, setFallaSalida] = useState<ErrorDeContrato | null>(null);
  // Todo mensaje que sale se valida contra client-message.schema.json; si no cumple, no sale y se avisa.
  const emitir = useCallback<Emitir>(
    async (mensaje) => {
      try {
        validarSalida(mensaje);
      } catch (e) {
        if (e instanceof ErrorDeContrato) {
          setFallaSalida(e);
          return;
        }
        throw e;
      }
      setFallaSalida(null);
      await onMensaje(mensaje);
    },
    [onMensaje],
  );

  const r = analizarSobre(sobre);
  if (!r.ok) return <AvisoContrato motivo={TEXTO_MOTIVO[r.motivo]} detalle={r.detalle} />;
  if (!r.contenido) return null;

  const acciones: Accion[] = r.sobre.actions ?? [];
  const intentId = r.sobre.intent_id;
  const base = { acciones, intentId, emitir };
  const d = r.data as DatosPorComponente[NombreComponente];
  let cuerpo: ReactNode;
  switch (r.nombre) {
    case 'ConfirmationCard': {
      const datos = d as DatosConfirmationCard;
      cuerpo = <ConfirmationCard key={datos.proposal_id} data={datos} ocultos={r.ocultos} {...base} {...(reloj ? { reloj } : {})} {...(resultado ? { resultado } : {})} />;
      break;
    }
    case 'KpiTiles':
      cuerpo = <KpiTiles data={d as DatosPorComponente['KpiTiles']} {...base} />;
      break;
    case 'TrendChart':
      cuerpo = <TrendChart data={d as DatosPorComponente['TrendChart']} {...base} />;
      break;
    case 'DataTable':
      cuerpo = <DataTable data={d as DatosPorComponente['DataTable']} {...base} />;
      break;
    case 'DetailCard':
      cuerpo = <DetailCard data={d as DatosPorComponente['DetailCard']} {...base} />;
      break;
    case 'FormCard':
      cuerpo = <FormCard data={d as DatosPorComponente['FormCard']} {...base} />;
      break;
    case 'Clarification':
      cuerpo = <Clarification data={d as DatosPorComponente['Clarification']} {...base} />;
      break;
    case 'ErrorNotice':
      cuerpo = <ErrorNotice data={d as DatosPorComponente['ErrorNotice']} {...base} />;
      break;
    case 'Recommendation':
      cuerpo = <Recommendation key={(d as DatosPorComponente['Recommendation']).recomendacion_id} data={d as DatosPorComponente['Recommendation']} {...base} />;
      break;
    case 'StatusToast':
      cuerpo = <StatusToast data={d as DatosPorComponente['StatusToast']} {...base} />;
      break;
  }
  return (
    <div data-genui-componente={r.nombre} data-genui-version={r.version} className="space-y-3">
      <Limite key={r.sobre.message_id}>{cuerpo}</Limite>
      {fallaSalida ? <AvisoContrato motivo={fallaSalida.message} detalle={fallaSalida.detalle} /> : null}
    </div>
  );
}

export type { ResultadoConfirmacion } from './tipos';
