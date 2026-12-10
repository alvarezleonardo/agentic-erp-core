import { especialistaDesconocido, esEspecialistaDelCatalogo, pedirRonda } from '@/lib/servidor/especialista';
import { errorInterno, json, sesionReiniciada } from '@/lib/servidor/http';
import { registro } from '@/lib/servidor/sesiones';
import type { RespuestaEspecialista } from '@/lib/servidor/tipos';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * "Revisar": el servidor corre la ronda de ese especialista, con la memoria de la sesion. No cuenta como mensaje de la persona. Las rondas de una
 * sesion van de a una: si hay otra corriendo, esta espera su turno en la cola de la sesion. 404 si el nombre no esta en el catalogo.
 */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string; nombre: string }> }): Promise<Response> {
  try {
    const { id, nombre } = await ctx.params;
    if (!esEspecialistaDelCatalogo(nombre)) return especialistaDesconocido();
    const sw = registro().obtener(id);
    if (!sw) return sesionReiniciada();
    const cuerpo: RespuestaEspecialista = { especialista: await pedirRonda(sw, nombre) };
    sw.ultimoUso = Date.now();
    return json(cuerpo);
  } catch (e) {
    console.error('[web] error en /especialista/[nombre]/ronda:', e instanceof Error ? e.message : 'error desconocido');
    return errorInterno();
  }
}
