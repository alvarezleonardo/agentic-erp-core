import { errorInterno, json, sesionReiniciada } from '@/lib/servidor/http';
import { revisionAutomatica } from '@/lib/servidor/parte';
import { registro } from '@/lib/servidor/sesiones';
import type { RespuestaRevision } from '@/lib/servidor/tipos';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Vuelve a correr la revision automatica del dia (la misma corrida que se hace al abrir la sesion). No cuenta como mensaje de la persona. */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const { id } = await ctx.params;
    const sw = registro().obtener(id);
    if (!sw) return sesionReiniciada();
    const cuerpo: RespuestaRevision = { parte: await sw.ejecutar(() => revisionAutomatica(sw)) };
    sw.ultimoUso = Date.now();
    return json(cuerpo);
  } catch (e) {
    console.error('[web] error en /revision:', e instanceof Error ? e.message : 'error desconocido');
    return errorInterno();
  }
}
