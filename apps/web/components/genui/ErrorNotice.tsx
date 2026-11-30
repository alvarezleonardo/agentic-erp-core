import type { ErrorNoticeV1Data } from '@/generado/tipos';
import { Acciones } from './Acciones';
import type { PropsBase } from './tipos';

export function ErrorNotice({ data, acciones, intentId, emitir }: PropsBase<ErrorNoticeV1Data>) {
  return (
    <section role="alert" data-componente="ErrorNotice" className="gu-entrada rounded-lg border border-rechazo bg-carbon-2 p-4 sm:p-5">
      <p className="text-sm font-semibold text-rechazo">
        No se pudo resolver <span className="datos ml-2 rounded-sm border border-rechazo px-1.5 py-0.5 text-xs">{data.codigo}</span>
      </p>
      <p className="mt-2 text-base text-papel">{data.mensaje}</p>
      {data.accion_sugerida ? (
        <p className="mt-2 text-sm text-papel">
          <span className="font-semibold">Qué hacer: </span>
          {data.accion_sugerida}
        </p>
      ) : null}
      {data.reintentable !== undefined ? <p className="mt-2 text-sm text-tenue">{data.reintentable ? 'Podés volver a intentarlo.' : 'Reintentar no lo resuelve: hay que cambiar el pedido.'}</p> : null}
      <div className="mt-3">
        <Acciones acciones={acciones} intentId={intentId} emitir={emitir} />
      </div>
    </section>
  );
}
