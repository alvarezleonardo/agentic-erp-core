import { LlmError, OpenAiCompatibleProvider, ProveedorConPresupuesto, UsoLlm, type LlmProvider } from '@agentic-erp/llm';

export interface EstadoModoReal {
  disponible: boolean;
  /** Por que no esta disponible (texto para la persona; nunca nombra valores de configuracion). */
  motivo?: string;
}

/** Variable de opt-in explicita para correr con un LLM real en local. */
export const VARIABLE_OPT_IN = 'AGENTIC_WEB_MODO_REAL';

type Env = Record<string, string | undefined>;

const definida = (v: string | undefined): boolean => v !== undefined && v !== '';

/**
 * UNICA decision de si el modo con LLM real esta disponible. Nunca en Vercel (el deploy publico); en local, solo con
 * el opt-in explicito Y la configuracion LLM_* completa. Ninguna variable de entorno lo activa en el deploy publico.
 */
export function estadoModoReal(env: Env = process.env): EstadoModoReal {
  if (definida(env['VERCEL']) || definida(env['VERCEL_ENV'])) return { disponible: false, motivo: 'El modo con modelo real no existe en el despliegue publico.' };
  if (env[VARIABLE_OPT_IN] !== '1') return { disponible: false, motivo: 'El modo con modelo real esta apagado: este despliegue usa guiones.' };
  const faltan = ['LLM_BASE_URL', 'LLM_API_KEY', 'LLM_MODEL'].filter((k) => !definida(env[k]));
  if (faltan.length) return { disponible: false, motivo: 'Falta configurar el modelo real.' };
  return { disponible: true };
}

const CLAVE_USO = Symbol.for('agentic-erp.web.uso-llm');
type ConUso = typeof globalThis & { [CLAVE_USO]?: UsoLlm };

/** Proveedor real con el tope de gasto del proceso (LLM_LIMITE_USD, 5 USD por defecto), compartido por todas las sesiones. */
export function crearProveedorReal(env: Env = process.env): LlmProvider {
  if (!estadoModoReal(env).disponible) throw new LlmError('El modo con modelo real no esta disponible.', undefined, 'LLM_NO_DISPONIBLE');
  const g = globalThis as ConUso;
  g[CLAVE_USO] ??= new UsoLlm();
  return new ProveedorConPresupuesto(OpenAiCompatibleProvider.desdeEntorno(env), g[CLAVE_USO]);
}
