import { borrarMemoriaDelEspecialista } from '@/lib/servidor/especialista';
import { errorInterno, json, sesionReiniciada } from '@/lib/servidor/http';
import { registro } from '@/lib/servidor/sesiones';
import type { RespuestaEspecialista } from '@/lib/servidor/tipos';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Borra lo que recuerda el especialista en esta sesion de demo. Solo toca la memoria de la sesion cuyo id llega en la ruta. */
export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const { id } = await ctx.params;
    const sw = registro().obtener(id);
    if (!sw) return sesionReiniciada();
    const cuerpo: RespuestaEspecialista = { especialista: await sw.ejecutar(() => borrarMemoriaDelEspecialista(sw)) };
    sw.ultimoUso = Date.now();
    return json(cuerpo);
  } catch (e) {
    console.error('[web] error en /especialista/memoria:', e instanceof Error ? e.message : 'error desconocido');
    return errorInterno();
  }
}
