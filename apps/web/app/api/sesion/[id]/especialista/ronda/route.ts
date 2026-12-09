import { correrRondaDeLaSesion } from '@/lib/servidor/especialista';
import { errorInterno, json, sesionReiniciada } from '@/lib/servidor/http';
import { registro } from '@/lib/servidor/sesiones';
import type { RespuestaEspecialista } from '@/lib/servidor/tipos';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** "Revisar de nuevo": el servidor vuelve a correr la ronda del especialista, con la memoria de la sesion. No cuenta como mensaje de la persona. */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const { id } = await ctx.params;
    const sw = registro().obtener(id);
    if (!sw) return sesionReiniciada();
    const cuerpo: RespuestaEspecialista = { especialista: await sw.ejecutar(() => correrRondaDeLaSesion(sw)) };
    sw.ultimoUso = Date.now();
    return json(cuerpo);
  } catch (e) {
    console.error('[web] error en /especialista/ronda:', e instanceof Error ? e.message : 'error desconocido');
    return errorInterno();
  }
}
