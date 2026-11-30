import { calcularGarantias } from '@/lib/servidor/garantias';
import { errorInterno, json, sesionReiniciada } from '@/lib/servidor/http';
import { registro } from '@/lib/servidor/sesiones';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Garantias verificadas contra lo que paso de verdad en la sesion. Solo booleanos, textos y contadores. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const { id } = await ctx.params;
    const sw = registro().obtener(id);
    if (!sw) return sesionReiniciada();
    // Espera a que termine el turno en curso para no leer a medias.
    return json(await sw.ejecutar(async () => calcularGarantias(sw)));
  } catch (e) {
    console.error('[web] error en /garantias:', e instanceof Error ? e.message : 'error desconocido');
    return errorInterno();
  }
}
