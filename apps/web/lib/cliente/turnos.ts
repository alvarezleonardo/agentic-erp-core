import type { MensajeCliente } from '@/generado/tipos';
import { normalizarTexto } from '@/lib/comun/normalizar';
import type { EntradaCatalogo } from '@/lib/servidor/catalogo';

type Obj = Record<string, unknown>;

/** Entrada del catalogo cuyo texto coincide con lo escrito (misma normalizacion que usa el servidor). */
export const buscarEnCatalogo = (texto: string, catalogo: readonly EntradaCatalogo[]): EntradaCatalogo | undefined => {
  const k = normalizarTexto(texto);
  return catalogo.find((e) => normalizarTexto(e.texto) === k);
};

/** Como se cuenta en la conversacion una accion sobre un componente: sin token ni credenciales. */
export function textoDeAccion(mensaje: MensajeCliente, sobre: Obj | undefined): string {
  const m = mensaje as Obj;
  const acciones = Array.isArray(sobre?.['actions']) ? (sobre['actions'] as Obj[]) : [];
  const etiqueta = acciones.find((a) => a['id'] === m['action_id'])?.['label'];
  const nombre = typeof etiqueta === 'string' ? etiqueta : String(m['action_id']);
  const opcionId = typeof m['option_id'] === 'string' ? m['option_id'] : undefined;
  if (opcionId) {
    const opciones = ((sobre?.['data'] as Obj | undefined)?.['opciones'] as Obj[] | undefined) ?? [];
    const o = opciones.find((x) => x['id'] === opcionId)?.['etiqueta'];
    return `Elegí «${typeof o === 'string' ? o : opcionId}»`;
  }
  return m['confirmation'] ? `Apreté «${nombre}» en el comprobante` : `Apreté «${nombre}»`;
}
