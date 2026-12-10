import { contextoDe, ESPECIALISTA_TESORERIA, PIN_SUPERVISOR_DE_PRUEBA } from '@ejemplo/erp-sintetico';
import { catalogo, RECORRIDOS, ROLES_DEMO } from '@/lib/servidor/catalogo';
import { lanzarRondaEnSegundoPlano, listaDeEspecialistas, pedirRonda, vistaEspecialista } from '@/lib/servidor/especialista';
import { errorInterno, errorJson, json } from '@/lib/servidor/http';
import { ipDe, limitePorIp } from '@/lib/servidor/limiteIp';
import { estadoModoReal } from '@/lib/servidor/modoReal';
import { revisionAutomatica } from '@/lib/servidor/parte';
import { MAX_MENSAJES_POR_SESION, registro } from '@/lib/servidor/sesiones';
import type { RespuestaCrearSesion } from '@/lib/servidor/tipos';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Crea la sesion del navegador: un ERP sintetico propio y el catalogo de guiones. */
export async function POST(req: Request): Promise<Response> {
  try {
    const veredicto = limitePorIp().intentar(ipDe(req));
    if (!veredicto.permitido) {
      const r = errorJson(429, 'DEMASIADAS_SESIONES', 'Se crearon demasiadas sesiones de demo desde esta conexión. Probá de nuevo en unos minutos.');
      r.headers.set('retry-after', String(Math.ceil(veredicto.reintentarEnMs / 1000)));
      return r;
    }
    const reg = registro();
    const sw = await reg.crear();
    // La revision automatica del dia corre antes de que la persona escriba nada y no cuenta como mensaje suyo.
    const parte = await sw.ejecutar(() => revisionAutomatica(sw));
    // Despues del parte corre SOLO la ronda del especialista de tesoreria (rol de solo lectura, topes, memoria de la sesion). Los otros corren a
    // pedido. Con el modelo guionado tarda milisegundos y va en la misma respuesta; con un modelo real (solo local) se lanza aparte para no
    // demorar la primera pantalla.
    let especialista;
    if (sw.proveedor.esReal) {
      lanzarRondaEnSegundoPlano(sw, ESPECIALISTA_TESORERIA);
      especialista = await vistaEspecialista(sw, ESPECIALISTA_TESORERIA);
    } else {
      especialista = await pedirRonda(sw, ESPECIALISTA_TESORERIA);
    }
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
      parte,
      especialistas: listaDeEspecialistas(),
      especialista,
    };
    return json(cuerpo, 201);
  } catch (e) {
    console.error('[web] no se pudo crear la sesion:', e instanceof Error ? e.message : 'error desconocido');
    return errorInterno();
  }
}
