import { consultarEspecialista, especialistaDesconocido, esEspecialistaDelCatalogo } from '@/lib/servidor/especialista';
import { errorInterno, json, sesionReiniciada } from '@/lib/servidor/http';
import { registro } from '@/lib/servidor/sesiones';
import type { RespuestaEspecialista } from '@/lib/servidor/tipos';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Estado de un especialista de esta sesion: su ultima ronda, su recomendacion pendiente y lo que recuerda. No corre nada. 404 si no esta en el catalogo. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string; nombre: string }> }): Promise<Response> {
  try {
    const { id, nombre } = await ctx.params;
    if (!esEspecialistaDelCatalogo(nombre)) return especialistaDesconocido();
    const sw = registro().obtener(id);
    if (!sw) return sesionReiniciada();
    const cuerpo: RespuestaEspecialista = { especialista: await consultarEspecialista(sw, nombre) };
    return json(cuerpo);
  } catch (e) {
    console.error('[web] error en /especialista/[nombre]:', e instanceof Error ? e.message : 'error desconocido');
    return errorInterno();
  }
}
