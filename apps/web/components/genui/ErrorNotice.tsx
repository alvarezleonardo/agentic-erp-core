import type { ErrorNoticeV1Data } from '@/generado/tipos';
import { Acciones } from './Acciones';
import type { PropsBase } from './tipos';

export function ErrorNotice({ data, acciones, intentId, emitir }: PropsBase<ErrorNoticeV1Data>) {
  return (
    <section role="alert" data-componente="ErrorNotice" className="gu-entrada rounded-lg border border-rechazo/40 bg-rechazo-f p-4 shadow-tarjeta sm:p-5">
      <p className="text-sm font-semibold text-rechazo">
        No se pudo resolver <span className="id ml-2 rounded-full border border-rechazo/50 bg-superficie px-2 py-0.5 text-xs">{data.codigo}</span>
      </p>
      <p className="mt-2 text-base text-tinta">{data.mensaje}</p>
      {data.accion_sugerida ? (
        <p className="mt-2 text-sm text-tinta">
          <span className="font-semibold">Qué hacer: </span>
          {data.accion_sugerida}
        </p>
      ) : null}
      {data.reintentable !== undefined ? <p className="mt-2 text-sm text-tinta/80">{data.reintentable ? 'Podés volver a intentarlo.' : 'Reintentar no lo resuelve: hay que cambiar el pedido.'}</p> : null}
      <div className="mt-3">
        <Acciones acciones={acciones} intentId={intentId} emitir={emitir} />
      </div>
    </section>
  );
}
