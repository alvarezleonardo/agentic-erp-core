import type { Sobre } from './Compositor.js';
import type { PlantillaRonda, ValoresPlantilla } from './plantillaRonda.js';

/** Valor de `iniciada_por` en cada evento de traza de una corrida que arranca el servidor sin que nadie escriba (las de la persona no llevan el campo). */
export const INICIADA_POR_SERVIDOR = 'servidor';

/** Código con el que un agente avisa, en una ronda, que no hay nada que valga la pena mostrar. Solo vale dentro de una ronda. */
export const CODIGO_SIN_NOVEDADES = 'SIN_NOVEDADES';
/** La ronda alcanzó su tope de gasto en USD (se verifica antes de cada llamada al modelo). */
export const CODIGO_RONDA_TOPE_GASTO = 'RONDA_TOPE_GASTO';
/** La ronda alcanzó su tope de pasos (llamadas al modelo). */
export const CODIGO_RONDA_TOPE_PASOS = 'RONDA_TOPE_PASOS';
/** El dominio pedido no tiene agente. */
export const CODIGO_RONDA_DOMINIO_DESCONOCIDO = 'RONDA_DOMINIO_DESCONOCIDO';
/** La ronda falló por una excepción inesperada del orquestador. */
export const CODIGO_RONDA_FALLIDA = 'RONDA_FALLIDA';

export const MAX_CONSIGNA_RONDA = 2_000;
export const MAX_CONTEXTO_RONDA = 8_000;
export const MAX_SITUACIONES_RONDA = 50;
/** Forma de un código de situación; es la del schema de `Recommendation`. */
const SITUACION_VALIDA = /^[a-z][a-z0-9_]{1,63}$/;

/**
 * Componentes que una ronda no puede mostrar aunque el agente los declare: los que piden una decisión o una entrada de la
 * persona (confirmar, aclarar, formulario) y los de avisos de error o de estado, que no son un resultado.
 */
export const COMPONENTES_SIN_RONDA: ReadonlySet<string> = new Set(['ConfirmationCard', 'Clarification', 'FormCard', 'ErrorNotice', 'StatusToast']);

/** Topes y restricciones comunes a las dos formas de pedir una ronda. */
interface OpcionesRondaBase {
  /**
   * Tope de gasto de la ronda en USD (mayor que cero). Se verifica antes de cada llamada al modelo; el costo se conoce después de la
   * llamada, así que una sola llamada puede pasarse del tope. Si el proveedor no informa costo, este tope no puede actuar y queda el de pasos.
   */
  topeUsd: number;
  /** Tope de llamadas al modelo de la ronda (entero, al menos 1). */
  topePasos: number;
  /**
   * Situaciones (códigos de `Recommendation`) que esta ronda puede recomendar. Las decide el despliegue (por ejemplo descontando las que la
   * memoria del especialista marca como rechazadas hace poco), no el modelo: una `Recommendation` de otra situación no se muestra, el modelo
   * reintenta una vez y, si insiste, la ronda termina en error sin recomendación. Sin esta opción no se restringe nada.
   */
  situacionesPermitidas?: readonly string[];
}

/** Ronda con consigna y contexto crudos. Ningún texto de acá lo escribe una persona: lo escribe el código que dispara la ronda. */
export interface OpcionesRondaCruda extends OpcionesRondaBase {
  /** Qué tiene que mirar el agente en esta ronda. Texto del despliegue, no de una persona. */
  consigna: string;
  /**
   * Contexto adicional ya saneado por quien llama (por ejemplo el resumen de la memoria del especialista). El núcleo no lo
   * interpreta ni lo sanea: entra tal cual al mensaje que ve el modelo y no se escribe en la traza.
   */
  contexto?: string;
  plantilla?: never;
  variables?: never;
}

/**
 * Ronda con una plantilla fija (`definirPlantillaRonda`) y los valores de sus variables. Mutuamente excluyente con `consigna` y `contexto`.
 * Los valores se delimitan como datos y no se escriben en la traza: solo `plantilla_id`, `plantilla_version` y los nombres provistos.
 */
export interface OpcionesRondaConPlantilla extends OpcionesRondaBase {
  plantilla: PlantillaRonda;
  /** Valores de las variables declaradas (las opcionales pueden faltar). Variables para contexto cualitativo y memoria; las cifras vienen del servidor por herramientas. */
  variables?: ValoresPlantilla;
  consigna?: never;
  contexto?: never;
}

/** Qué pide el despliegue para una ronda: consigna cruda o plantilla con variables, nunca las dos. */
export type OpcionesRonda = OpcionesRondaCruda | OpcionesRondaConPlantilla;

/** Lo que la ronda realmente le muestra al modelo, ya resuelto, y lo que va a la traza. */
export interface RondaResuelta {
  consigna: string;
  contexto?: string;
  /** Texto de la consigna que se escribe en la traza: con plantilla, el de la plantilla con los marcadores sin sustituir (nunca valores). */
  consignaTraza: string;
  /** Campos de traza de la plantilla (`plantilla_id`, `plantilla_version`, `plantilla_variables`); vacío si la ronda no usa plantilla. */
  camposPlantilla: Readonly<Record<string, unknown>>;
}

/** Cómo terminó una ronda: hay algo para mostrar, no hubo novedades, o falló. */
export type EstadoRonda = 'resultado' | 'sin_novedades' | 'error';

export interface ResultadoRonda {
  estado: EstadoRonda;
  dominio: string;
  intentId: string;
  traceId: string;
  /** `resultado`: el componente final. `error`: un único aviso de error, sin resultado parcial. `sin_novedades`: vacío. */
  sobres: Sobre[];
  /** Código del error (`error`); en `sin_novedades` es `SIN_NOVEDADES`. */
  codigo?: string;
  /** Gasto acumulado de la ronda en USD, o `null` si el proveedor no informó costo. */
  gastoUsd: number | null;
  /** Llamadas al modelo que hizo la ronda. */
  pasos: number;
}

/** Opciones por corrida de `Sesion.manejar` y `Sesion.comando`. */
export interface OpcionesCorrida {
  /** Marca de origen: todos los eventos de traza de esta corrida llevan `iniciada_por` con este valor. Por ejemplo `INICIADA_POR_SERVIDOR`. */
  iniciadaPor?: string;
}

const MARCA_VALIDA = /^[a-z][a-z0-9_]{0,31}$/;

/** La marca de una corrida como campo de traza, o `undefined` si no hay. Una marca con forma rara es un error de programación. */
export function marcaDe(o: OpcionesCorrida | undefined): Readonly<Record<string, unknown>> | undefined {
  if (o?.iniciadaPor === undefined) return undefined;
  if (typeof o.iniciadaPor !== 'string' || !MARCA_VALIDA.test(o.iniciadaPor)) throw new RangeError('iniciadaPor tiene que ser un identificador corto en minúsculas');
  return { iniciada_por: o.iniciadaPor };
}

/**
 * Valida las opciones de una ronda y resuelve su consigna y su contexto. Lanza si están mal: es un error de quien dispara la ronda, no algo que
 * se le muestre a nadie. Los topes de largo se aplican al texto ya armado, venga crudo o de una plantilla.
 */
export function resolverOpcionesRonda(o: OpcionesRonda): RondaResuelta {
  const crudo = o as { consigna?: unknown; contexto?: unknown; plantilla?: unknown; variables?: unknown };
  let consigna: unknown;
  let contexto: unknown;
  let consignaTraza: unknown;
  let camposPlantilla: Record<string, unknown> = {};
  if (crudo.plantilla !== undefined) {
    if (crudo.consigna !== undefined || crudo.contexto !== undefined) throw new TypeError('La ronda usa consigna/contexto o plantilla/variables, no las dos formas a la vez');
    const p = crudo.plantilla as PlantillaRonda;
    if (typeof p?.completar !== 'function') throw new TypeError('plantilla tiene que ser una PlantillaRonda (definirPlantillaRonda)');
    const r = p.completar(crudo.variables as ValoresPlantilla | undefined);
    consigna = r.consigna;
    contexto = r.contexto;
    consignaTraza = p.consigna;
    camposPlantilla = { plantilla_id: p.id, plantilla_version: p.version, plantilla_variables: r.variablesProvistas };
  } else {
    if (crudo.variables !== undefined) throw new TypeError('variables solo se usa junto con plantilla');
    consigna = crudo.consigna;
    contexto = crudo.contexto;
    consignaTraza = crudo.consigna;
  }
  if (typeof consigna !== 'string' || !consigna.trim()) throw new TypeError('La ronda necesita una consigna (texto no vacío)');
  if (consigna.length > MAX_CONSIGNA_RONDA) throw new RangeError(`La consigna de la ronda no puede pasar de ${MAX_CONSIGNA_RONDA} caracteres`);
  if (contexto !== undefined && typeof contexto !== 'string') throw new TypeError('El contexto de la ronda tiene que ser un texto');
  if (contexto !== undefined && contexto.length > MAX_CONTEXTO_RONDA) throw new RangeError(`El contexto de la ronda no puede pasar de ${MAX_CONTEXTO_RONDA} caracteres`);
  if (typeof o.topeUsd !== 'number' || !Number.isFinite(o.topeUsd) || o.topeUsd <= 0) throw new RangeError('topeUsd tiene que ser un número finito mayor que cero');
  if (!Number.isInteger(o.topePasos) || o.topePasos < 1) throw new RangeError('topePasos tiene que ser un entero de al menos 1');
  if (o.situacionesPermitidas !== undefined) {
    const s = o.situacionesPermitidas;
    if (!Array.isArray(s) || s.length === 0 || s.length > MAX_SITUACIONES_RONDA || !s.every((x) => typeof x === 'string' && SITUACION_VALIDA.test(x))) {
      throw new RangeError(`situacionesPermitidas tiene que ser una lista de 1 a ${MAX_SITUACIONES_RONDA} códigos de situación (minúsculas, dígitos y guion bajo)`);
    }
  }
  return { consigna, ...(contexto !== undefined ? { contexto } : {}), consignaTraza: consignaTraza as string, camposPlantilla };
}

/** Solo valida (no devuelve nada). Se mantiene por compatibilidad; `resolverOpcionesRonda` valida y además resuelve el texto. */
export function validarOpcionesRonda(o: OpcionesRonda): void {
  resolverOpcionesRonda(o);
}
