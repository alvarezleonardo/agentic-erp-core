import type { ErrorApi } from './tipos';

const CABECERAS = { 'cache-control': 'no-store' } as const;

export const errorJson = (status: number, codigo: string, mensaje: string): Response => Response.json({ codigo, mensaje } satisfies ErrorApi, { status, headers: CABECERAS });

export const json = (cuerpo: unknown, status = 200): Response => Response.json(cuerpo, { status, headers: CABECERAS });

export const sesionReiniciada = (): Response => errorJson(410, 'SESION_REINICIADA', 'La sesión venció o se reinició. Empezá una nueva.');

export const errorInterno = (): Response => errorJson(500, 'ERROR_INTERNO', 'Algo falló en el servidor. Probá de nuevo.');

export const MAX_BYTES_CUERPO = 16 * 1024;

export type CuerpoLeido = { ok: true; valor: unknown } | { ok: false; respuesta: Response };

/** Lee el cuerpo como JSON sin pasarse de `max` bytes (corta la lectura apenas se supera, aunque no haya content-length). */
export async function leerJson(req: Request, max = MAX_BYTES_CUERPO): Promise<CuerpoLeido> {
  const declarado = Number(req.headers.get('content-length'));
  if (Number.isFinite(declarado) && declarado > max) return { ok: false, respuesta: errorJson(413, 'CUERPO_MUY_GRANDE', 'El mensaje es demasiado grande.') };
  const lector = req.body?.getReader();
  if (!lector) return { ok: false, respuesta: errorJson(400, 'CUERPO_INVALIDO', 'Falta el cuerpo de la petición.') };
  const partes: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await lector.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await lector.cancel().catch(() => undefined);
      return { ok: false, respuesta: errorJson(413, 'CUERPO_MUY_GRANDE', 'El mensaje es demasiado grande.') };
    }
    partes.push(value);
  }
  try {
    return { ok: true, valor: JSON.parse(Buffer.concat(partes).toString('utf8')) as unknown };
  } catch {
    return { ok: false, respuesta: errorJson(400, 'CUERPO_INVALIDO', 'El cuerpo no es un JSON válido.') };
  }
}
