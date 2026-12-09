import { consultarEspecialista } from '@/lib/servidor/especialista';
import { errorInterno, json, sesionReiniciada } from '@/lib/servidor/http';
import { registro } from '@/lib/servidor/sesiones';
import type { RespuestaEspecialista } from '@/lib/servidor/tipos';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Estado del especialista de tesoreria de esta sesion: su ultima ronda, su recomendacion pendiente y lo que recuerda. No corre nada. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const { id } = await ctx.params;
    const sw = registro().obtener(id);
    if (!sw) return sesionReiniciada();
    const cuerpo: RespuestaEspecialista = { especialista: await consultarEspecialista(sw) };
    return json(cuerpo);
  } catch (e) {
    console.error('[web] error en /especialista:', e instanceof Error ? e.message : 'error desconocido');
    return errorInterno();
  }
}
