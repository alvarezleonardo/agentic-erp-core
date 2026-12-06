import { errorInterno, errorJson, leerJson, sesionReiniciada } from '@/lib/servidor/http';
import { procesarMensaje } from '@/lib/servidor/mensajes';
import { MAX_MENSAJES_POR_SESION, registro } from '@/lib/servidor/sesiones';
import type { LineaNdjson } from '@/lib/servidor/tipos';
import { ROLES } from '@ejemplo/erp-sintetico';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CABECERAS_NDJSON = { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store, no-transform', 'x-accel-buffering': 'no' };

/**
 * Un mensaje de la superficie. Cuerpo: `{ rol, mensaje }` con `mensaje` segun contracts/genui/client-message.schema.json.
 * Responde NDJSON: lineas `traza`, `sobre` y `aviso`, y al final `fin`.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const { id } = await ctx.params;
    const sw = registro().obtener(id);
    if (!sw) return sesionReiniciada();

    const cuerpo = await leerJson(req);
    if (!cuerpo.ok) return cuerpo.respuesta;
    const c = cuerpo.valor;
    if (typeof c !== 'object' || c === null || Array.isArray(c)) return errorJson(400, 'CUERPO_INVALIDO', 'El cuerpo tiene que ser un objeto { rol, mensaje }.');
    const { rol, mensaje } = c as { rol?: unknown; mensaje?: unknown };
    if (typeof rol !== 'string' || !(ROLES as readonly string[]).includes(rol)) return errorJson(400, 'ROL_INVALIDO', `El rol tiene que ser uno de: ${ROLES.join(', ')}.`);
    const v = sw.despliegue.orquestador.validador.validarMensajeCliente(mensaje);
    if (!v.ok) return errorJson(400, 'MENSAJE_INVALIDO', 'El mensaje no cumple el contrato de la pantalla.');
    if (sw.turnos.total >= MAX_MENSAJES_POR_SESION) return errorJson(429, 'LIMITE_DE_SESION', 'La sesión alcanzó el máximo de mensajes. Empezá una nueva.');

    const codificador = new TextEncoder();
    const flujo = new ReadableStream<Uint8Array>({
      start(controlador) {
        let abierto = true;
        const emitir = (l: LineaNdjson): void => {
          if (!abierto) return;
          try {
            controlador.enqueue(codificador.encode(`${JSON.stringify(l)}\n`));
          } catch {
            abierto = false;
          }
        };
        void sw
          .ejecutar(() => procesarMensaje(sw, rol, mensaje as Record<string, unknown>, emitir))
          .catch((e: unknown) => {
            console.error('[web] fallo el mensaje:', e instanceof Error ? e.message : 'error desconocido');
            emitir({ tipo: 'aviso', codigo: 'ERROR_INTERNO', mensaje: 'Algo falló al procesar el mensaje. Probá de nuevo.' });
            emitir({ tipo: 'fin', horaServidor: sw.horaServidor() });
          })
          .finally(() => {
            sw.ultimoUso = Date.now();
            if (abierto) controlador.close();
          });
      },
    });
    return new Response(flujo, { headers: CABECERAS_NDJSON });
  } catch (e) {
    console.error('[web] error en /mensaje:', e instanceof Error ? e.message : 'error desconocido');
    return errorInterno();
  }
}
