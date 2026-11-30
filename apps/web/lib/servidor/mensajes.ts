import { buscarFrase, guionDeFrase } from './catalogo';
import type { SesionWeb } from './sesiones';
import type { LineaNdjson } from './tipos';

type Obj = Record<string, unknown>;

const esObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

const fin = (sw: SesionWeb): LineaNdjson => ({ tipo: 'fin', horaServidor: sw.horaServidor() });

/** Anota lo que la superficie recibe o manda y que nunca debe llegar al modelo ni a la traza (solo en memoria del servidor). */
function anotarSecretos(sw: SesionWeb, mensaje: Obj, sobres: readonly Obj[] = []): void {
  const conf = esObj(mensaje['confirmation']) ? mensaje['confirmation'] : undefined;
  const stepUp = conf && esObj(conf['step_up']) ? conf['step_up'] : undefined;
  if (typeof stepUp?.['pin'] === 'string' && stepUp['pin']) sw.credenciales.add(stepUp['pin']);
  for (const s of sobres) {
    const token = esObj(s['data']) ? s['data']['confirmation_token'] : undefined;
    if (typeof token === 'string' && token) sw.tokensEmitidos.add(token);
  }
}

/** Respuestas a una aclaracion o a un formulario: lo que seguiria despues del ultimo paso del guion de la frase. */
function continuaElGuion(mensaje: Obj): boolean {
  if (mensaje['type'] === 'ui.action') return mensaje['action_id'] === 'elegir';
  const contexto = esObj(mensaje['context']) ? mensaje['context'] : undefined;
  return mensaje['type'] === 'user.input' && contexto?.['respuesta_formulario'] !== undefined;
}

/**
 * Procesa UN mensaje de la superficie (el que ya se valido contra client-message.schema.json) y lo emite como lineas.
 * Quien llama lo corre dentro de `sw.ejecutar` para que los mensajes de la sesion vayan en serie.
 *
 * - `user.input` con texto: si coincide con una frase del catalogo se carga SU guion y se corre; si no, aviso SIN_GUION y
 *   el orquestador no se toca (salvo en modo real, donde el texto libre va al modelo real).
 * - Responder una aclaracion (`elegir`) o un formulario: el guion de la frase ya termino y no tiene pasos para lo que
 *   sigue. En modo demo se avisa con GUION_TERMINADO en vez de dejar que el modelo guionado falle.
 * - `user.input` con `comando`, `ui.action`, `ui.dismissed` y `client.hello` pasan directo a `Sesion.manejar`, sin guion.
 */
export async function procesarMensaje(sw: SesionWeb, rol: string, mensaje: Obj, emitir: (l: LineaNdjson) => void): Promise<void> {
  sw.turnos.total++;
  anotarSecretos(sw, mensaje);
  const esTexto = mensaje['type'] === 'user.input' && mensaje['comando'] === undefined;
  const frase = esTexto ? buscarFrase(String(mensaje['text'])) : undefined;
  if (!sw.proveedor.esReal && continuaElGuion(mensaje)) {
    emitir({ tipo: 'aviso', codigo: 'GUION_TERMINADO', mensaje: 'El guion de esta frase termina acá: en el modo demo no hay respuesta guionada para lo que viene después. Elegí otra frase del catálogo.' });
    emitir(fin(sw));
    return;
  }
  if (esTexto && !frase && !sw.proveedor.esReal) {
    emitir({ tipo: 'aviso', codigo: 'SIN_GUION', mensaje: 'En el modo demo solo respondo a las frases del catálogo. Elegí una de la lista.' });
    emitir(fin(sw));
    return;
  }
  const sesion = sw.sesionDe(rol);
  if (frase && !sw.proveedor.esReal) sw.proveedor.cargarGuion(guionDeFrase(frase));
  let repetida = false;
  const retirar = sw.traza.suscribir((evento) => {
    if (evento.evento === 'confirmacion_idempotente') repetida = true;
    sw.trazaEmitida += `${JSON.stringify(evento)}\n`;
    emitir({ tipo: 'traza', evento });
  });
  try {
    const sobres = (await sesion.manejar(mensaje)) as Obj[];
    anotarSecretos(sw, mensaje, sobres);
    for (const sobre of sobres) emitir({ tipo: 'sobre', sobre });
    // El toast no distingue una confirmacion repetida: se avisa aparte para que la pantalla pueda decirlo.
    if (repetida) emitir({ tipo: 'aviso', codigo: 'CONFIRMACION_REPETIDA', mensaje: 'Esa confirmación ya estaba aplicada: el servidor devolvió el mismo resultado y no repitió la escritura.' });
    const sobrantes = sw.proveedor.finDeTurno();
    if (sobrantes > 0) console.warn(`[web] el guion de la frase dejo ${sobrantes} pasos sin usar`);
  } catch (e) {
    sw.proveedor.finDeTurno();
    console.error('[web] fallo un turno:', e instanceof Error ? e.message : 'error desconocido');
    emitir({ tipo: 'aviso', codigo: 'ERROR_INTERNO', mensaje: 'Algo falló al procesar el mensaje. Probá de nuevo.' });
  } finally {
    retirar();
    emitir(fin(sw));
  }
}
