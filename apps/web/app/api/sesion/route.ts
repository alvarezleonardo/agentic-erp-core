import { contextoDe, PIN_SUPERVISOR_DE_PRUEBA } from '@ejemplo/erp-sintetico';
import { catalogo, RECORRIDOS, ROLES_DEMO } from '@/lib/servidor/catalogo';
import { errorInterno, json } from '@/lib/servidor/http';
import { estadoModoReal } from '@/lib/servidor/modoReal';
import { MAX_MENSAJES_POR_SESION, registro } from '@/lib/servidor/sesiones';
import type { RespuestaCrearSesion } from '@/lib/servidor/tipos';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Crea la sesion del navegador: un ERP sintetico propio y el catalogo de guiones. */
export async function POST(): Promise<Response> {
  try {
    const reg = registro();
    const sw = await reg.crear();
    const cuerpo: RespuestaCrearSesion = {
      sesionId: sw.id,
      roles: [...ROLES_DEMO],
      usuarios: ROLES_DEMO.map((rol) => ({ rol, usuario: contextoDe(rol).usuario })),
      horaServidor: sw.horaServidor(),
      guiones: catalogo(),
      recorridos: [...RECORRIDOS],
      // Datos del ERP sintetico (sus autorizadores de ejemplo), expuestos a proposito como pista de la demo.
      credencialesDemo: { rol: 'supervisor', usuario: contextoDe('supervisor').usuario, pin: PIN_SUPERVISOR_DE_PRUEBA },
      modoReal: { ...estadoModoReal(), activo: sw.proveedor.esReal },
      vencimientoMs: reg.vencimientoMs,
      limiteDeMensajes: MAX_MENSAJES_POR_SESION,
    };
    return json(cuerpo, 201);
  } catch (e) {
    console.error('[web] no se pudo crear la sesion:', e instanceof Error ? e.message : 'error desconocido');
    return errorInterno();
  }
}
