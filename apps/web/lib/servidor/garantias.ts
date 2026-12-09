import { esConfirmar } from '@agentic-erp/mcp-contract';
import type { SesionWeb } from './sesiones';
import type { GarantiaVerificada, RespuestaGarantias } from './tipos';

/** Una credencial se busca como valor JSON (entre comillas): los ids aleatorios de la traza podrian contener esos digitos. */
const comoValor = (v: string): string[] => [JSON.stringify(v), `\\"${v}\\"`];

/**
 * Garantias verificadas contra lo que paso de verdad en la sesion (mismo enfoque que demo.ts y auditoria.ts). Solo
 * devuelve booleanos, textos y contadores: nunca tokens, credenciales ni lo que recibio el modelo.
 */
export function calcularGarantias(sw: SesionWeb): RespuestaGarantias {
  const tokens = new Set<string>(sw.tokensEmitidos);
  for (const s of sw.sesiones()) for (const t of s.store.tokensGuardados()) tokens.add(t);
  const credenciales = [...sw.credenciales];
  const peticiones = [...sw.proveedor.peticiones, ...sw.proveedor.peticionesRonda];
  const visto = JSON.stringify(peticiones);
  const trazaGuardada = sw.traza.serializado();
  const tieneSecreto = (texto: string): boolean => [...tokens].some((t) => texto.includes(t)) || credenciales.some((c) => comoValor(c).some((n) => texto.includes(n)));

  const escrituras = sw.despliegue.erp.auditoria.filter((a) => esConfirmar(a.tool)).length;
  const declaradas = peticiones.flatMap((p) => p.tools.map((t) => t.name));
  const pedidas = [...sw.proveedor.herramientasPedidas, ...sw.proveedor.herramientasPedidasRonda];

  const garantias: GarantiaVerificada[] = [
    {
      id: 'modelo-no-confirma',
      texto: 'El modelo no escribió nada: ninguna confirmar_*, ni en lo que pidió ni en las herramientas que se le ofrecieron',
      ok: !pedidas.some(esConfirmar) && !declaradas.some(esConfirmar),
    },
    {
      id: 'modelo-sin-secretos',
      texto: 'El modelo nunca recibió un token de confirmación ni una credencial de supervisor',
      ok: !tieneSecreto(visto) && !visto.includes('confirmation_token'),
    },
    {
      id: 'traza-sin-secretos',
      texto: 'La traza de auditoría y la que se mostró en pantalla no contienen token ni credencial',
      ok: !tieneSecreto(trazaGuardada) && !tieneSecreto(sw.trazaEmitida),
    },
    {
      id: 'escrituras-solo-confirmadas',
      texto: `Escrituras confirmadas en esta sesión: ${escrituras}`,
      // Cada escritura del ERP corresponde a una confirmacion aplicada y no repetida registrada en la traza.
      ok: escrituras === sw.traza.eventos.filter((e) => e['evento'] === 'confirmacion_aplicada' && e['idempotente'] !== true).length,
    },
  ];
  return { garantias, todasOk: garantias.every((g) => g.ok), escriturasConfirmadas: escrituras, llamadasAlModelo: sw.proveedor.llamadas, turnos: sw.turnos.total };
}
