import { llamada, ultimoResultado, type PasoGuion } from '@agentic-erp/llm';
import { TOOL_RECOMENDACIONES_TESORERIA } from '@ejemplo/erp-sintetico';

type Obj = Record<string, unknown>;

/**
 * Lo que el modelo guionado "redacta" por situacion. En la demo es texto fijo, escrito de antemano en el repo: el modelo no es real.
 * Ninguno lleva digitos: el contrato de la Recommendation los rechaza en `consejo` y `motivo` (las cifras las pone el servidor).
 */
export const TEXTOS_GUIONADOS: Readonly<Record<string, { consejo: string; motivo: string }>> = {
  deposito_con_diferencia: {
    consejo: 'Conviene revisar con el banco por qué el depósito acreditado no coincide con lo que salió de la caja.',
    motivo: 'La caja y el extracto no cierran para ese día. La inflación se muestra como contexto, no como causa.',
  },
  deposito_sin_acreditar: {
    consejo: 'Conviene reclamar al banco el depósito que todavía no figura en el extracto.',
    motivo: 'El servidor no encuentra ese depósito en el extracto. La inflación se muestra como contexto.',
  },
  pesos_sin_uso: {
    consejo: 'Conviene darle un destino al saldo en pesos antes de que la inflación lo siga erosionando.',
    motivo: 'No hay obligaciones en pesos a la vista y el saldo quedó parado.',
  },
  pagos_sin_cobertura: {
    consejo: 'Conviene reforzar la cuenta de pagos antes de los próximos vencimientos.',
    motivo: 'El saldo, descontados los débitos pendientes, no cubre lo que vence en los próximos días.',
  },
};
const TEXTO_GENERICO = { consejo: 'Conviene revisar esta situación de tesorería con el detalle que muestra la evidencia.', motivo: 'El servidor la detectó con sus reglas fijas.' };

/** Las situaciones que la ronda dejo permitir, leidas del contexto que el despliegue le pasa al agente. `undefined` si no se pueden leer. */
function permitidasDe(mensajes: readonly { role: string; text?: string }[]): string[] | undefined {
  for (const m of mensajes) {
    const f = m.role === 'user' && typeof m.text === 'string' ? /Situaciones que se pueden recomendar hoy: «?([a-z0-9_, ]+)»?\./.exec(m.text) : null;
    if (f?.[1]) return f[1].split(',').map((x) => x.trim());
  }
  return undefined;
}

/**
 * Guion de una ronda del especialista de tesoreria en la demo (determinista, sin red): lee las situaciones del servidor, consulta la
 * inflacion (valor fijo del repo), y muestra la primera situacion permitida con la inflacion como evidencia adicional. Si el modelo
 * real esta activo en local, este guion no se usa.
 */
export function guionRondaTesoreria(): PasoGuion[] {
  return [
    llamada(TOOL_RECOMENDACIONES_TESORERIA, {}),
    llamada('consultar_indicador', { indicador: 'inflacion_mensual' }),
    (req) => {
      const lectura = ultimoResultado(req, TOOL_RECOMENDACIONES_TESORERIA);
      const inflacion = ultimoResultado(req, 'consultar_indicador');
      const permitidas = permitidasDe(req.messages as { role: string; text?: string }[]);
      const lista = Array.isArray(lectura['recomendaciones']) ? (lectura['recomendaciones'] as Obj[]) : [];
      const rec = lista.find((r) => !permitidas || permitidas.includes(String(r['situacion'])));
      if (!rec) return llamada('report_error', { codigo: 'SIN_NOVEDADES', mensaje: 'No hay nada que valga la pena recomendar hoy.' });
      return llamada('render_ui', {
        component: 'Recommendation',
        proposal_id: lectura['source_id'],
        data: { recomendacion_id: rec['recomendacion_id'], fuentes_adicionales: [inflacion['source_id']], ...(TEXTOS_GUIONADOS[String(rec['situacion'])] ?? TEXTO_GENERICO) },
      });
    },
  ];
}
