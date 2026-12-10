import { borrarMemoriaDelEspecialista, especialistaDesconocido, esEspecialistaDelCatalogo } from '@/lib/servidor/especialista';
import { errorInterno, json, sesionReiniciada } from '@/lib/servidor/http';
import { registro } from '@/lib/servidor/sesiones';
import type { RespuestaEspecialista } from '@/lib/servidor/tipos';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Borra lo que recuerda ese especialista en esta sesion de demo (y sus recomendaciones pendientes). No toca a los otros. 404 si no esta en el catalogo. */
export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string; nombre: string }> }): Promise<Response> {
  try {
    const { id, nombre } = await ctx.params;
    if (!esEspecialistaDelCatalogo(nombre)) return especialistaDesconocido();
    const sw = registro().obtener(id);
    if (!sw) return sesionReiniciada();
    const cuerpo: RespuestaEspecialista = { especialista: await sw.ejecutar(() => borrarMemoriaDelEspecialista(sw, nombre)) };
    sw.ultimoUso = Date.now();
    return json(cuerpo);
  } catch (e) {
    console.error('[web] error en /especialista/[nombre]/memoria:', e instanceof Error ? e.message : 'error desconocido');
    return errorInterno();
  }
}
