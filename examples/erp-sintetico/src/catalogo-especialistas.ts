import { definirPlantillaRonda, type PlantillaRonda } from '@agentic-erp/core';

/** Valor de `foco` cuando la ronda no pide ninguno. */
export const FOCO_POR_DEFECTO = 'sin foco particular';

/**
 * Un especialista del catálogo (ADR-005, decisión 16): lo que distingue a uno de otro. Todo lo demás (la detección con cálculo del servidor, la
 * memoria, la ronda con topes y de solo lectura) es común y vive en `correrRondaEspecialista` y `ServicioEspecialistas`.
 */
export interface DefinicionEspecialista {
  /** Igual al dominio del agente que corre la ronda y a la clave de la memoria. */
  readonly nombre: string;
  /** Nombre legible, para mostrar. */
  readonly titulo: string;
  /** Tool de lectura `sugerir_recomendaciones_<area>`: el cálculo del servidor que decide si hay algo para mirar. */
  readonly herramientaDeteccion: string;
  readonly plantilla: PlantillaRonda;
  /** Valor de `foco` cuando la ronda no pide ninguno. */
  readonly focoPorDefecto: string;
  /** Usuario con el que corre la ronda (`especialista_<area>`). */
  readonly usuario: string;
}

export interface OpcionesDefinirEspecialista {
  nombre: string;
  titulo: string;
  /** Qué hace la ronda de esta área, en una o dos frases. */
  consigna: string;
  /** Versión de la plantilla; sube con cada cambio de texto. Por defecto 1. */
  version?: number;
  focoPorDefecto?: string;
}

/**
 * Arma la definición de un especialista a partir de su nombre y la consigna propia del área. Todas las plantillas comparten las variables
 * `memoria`, `situaciones_permitidas` y `foco` (ver ADR-005, decisión 15): son contexto cualitativo, ninguna lleva cifras de negocio.
 * Sumar un área al catálogo es agregar una entrada que use esta función.
 */
export function definirEspecialista(o: OpcionesDefinirEspecialista): DefinicionEspecialista {
  const focoPorDefecto = o.focoPorDefecto ?? FOCO_POR_DEFECTO;
  const plantilla = definirPlantillaRonda({
    id: `ronda_${o.nombre}`,
    version: o.version ?? 1,
    consigna: o.consigna,
    contexto: '{{memoria}} Situaciones que se pueden recomendar hoy: {{situaciones_permitidas}}. Foco de la ronda: {{foco}}.',
    variables: [
      { nombre: 'memoria', descripcion: 'Resumen de la memoria del especialista (recomendaciones previas con su desenlace y preferencias).', maxLargo: 2_000 },
      { nombre: 'situaciones_permitidas', descripcion: 'Códigos de las situaciones que la ronda puede recomendar, separados por coma.', maxLargo: 1_000 },
      { nombre: 'foco', descripcion: 'Qué mirar con más atención en esta ronda, en una frase cualitativa y sin cifras.', obligatoria: false, porDefecto: focoPorDefecto, maxLargo: 200 },
    ],
  });
  return Object.freeze({ nombre: o.nombre, titulo: o.titulo, herramientaDeteccion: `sugerir_recomendaciones_${o.nombre}`, plantilla, focoPorDefecto, usuario: `especialista_${o.nombre}` });
}

/** Nombre con el que el especialista de tesorería figura en su memoria y en las recomendaciones que emite. */
export const ESPECIALISTA_TESORERIA = 'tesoreria';
export const TOOL_RECOMENDACIONES_TESORERIA = 'sugerir_recomendaciones_tesoreria';
export const CONSIGNA_RONDA_TESORERIA =
  'Revisá las situaciones de tesorería que detectó el servidor y recomendá la más importante de las permitidas con una Recommendation. Si ninguna merece avisar, terminá con SIN_NOVEDADES.';
/** Valor de `foco` cuando la ronda de tesorería no pide ninguno. */
export const FOCO_POR_DEFECTO_TESORERIA = FOCO_POR_DEFECTO;

/** Especialista de tesorería (ADR-005, decisión 15): plantilla `ronda_tesoreria`, versión 1. */
export const DEFINICION_TESORERIA: DefinicionEspecialista = definirEspecialista({ nombre: ESPECIALISTA_TESORERIA, titulo: 'Tesorería', consigna: CONSIGNA_RONDA_TESORERIA });
/** Plantilla de la ronda de tesorería. Si se cambia el texto o las variables, sube `version`. */
export const PLANTILLA_RONDA_TESORERIA: PlantillaRonda = DEFINICION_TESORERIA.plantilla;

/** Especialista de compras (reposición): plantilla `ronda_compras`, versión 1. */
export const DEFINICION_COMPRAS: DefinicionEspecialista = definirEspecialista({
  nombre: 'compras',
  titulo: 'Compras',
  consigna: 'Revisá las situaciones de compras que detectó el servidor y recomendá la más importante de las permitidas con una Recommendation. Si ninguna merece avisar, terminá con SIN_NOVEDADES.',
});
/** Especialista de stock (existencia): plantilla `ronda_stock`, versión 1. */
export const DEFINICION_STOCK: DefinicionEspecialista = definirEspecialista({
  nombre: 'stock',
  titulo: 'Stock',
  consigna: 'Revisá las situaciones de stock que detectó el servidor y recomendá la más importante de las permitidas con una Recommendation. Si ninguna merece avisar, terminá con SIN_NOVEDADES.',
});
/** Especialista de precios (márgenes): plantilla `ronda_precios`, versión 1. */
export const DEFINICION_PRECIOS: DefinicionEspecialista = definirEspecialista({
  nombre: 'precios',
  titulo: 'Precios',
  consigna: 'Revisá las situaciones de precios que detectó el servidor y recomendá la más importante de las permitidas con una Recommendation. Si ninguna merece avisar, terminá con SIN_NOVEDADES.',
});
/** Especialista de cobranzas, pagos y facturación: la consigna copia la de tesorería con el área cambiada. */
export const DEFINICION_COBRANZAS: DefinicionEspecialista = definirEspecialista({
  nombre: 'cobranzas',
  titulo: 'Cobranzas',
  consigna: 'Revisá las situaciones de cobranzas que detectó el servidor y recomendá la más importante de las permitidas con una Recommendation. Si ninguna merece avisar, terminá con SIN_NOVEDADES.',
});
export const DEFINICION_PAGOS: DefinicionEspecialista = definirEspecialista({
  nombre: 'pagos',
  titulo: 'Pagos',
  consigna: 'Revisá las situaciones de pagos a proveedores que detectó el servidor y recomendá la más importante de las permitidas con una Recommendation. Si ninguna merece avisar, terminá con SIN_NOVEDADES.',
});
export const DEFINICION_FACTURACION: DefinicionEspecialista = definirEspecialista({
  nombre: 'facturacion',
  titulo: 'Facturación',
  consigna: 'Revisá las situaciones de facturación que detectó el servidor y recomendá la más importante de las permitidas con una Recommendation. Si ninguna merece avisar, terminá con SIN_NOVEDADES.',
});
/** Especialista de caja: plantilla `ronda_caja`, versión 1. */
export const DEFINICION_CAJA: DefinicionEspecialista = definirEspecialista({
  nombre: 'caja',
  titulo: 'Caja',
  consigna: 'Revisá las situaciones de caja que detectó el servidor y recomendá la más importante de las permitidas con una Recommendation. Si ninguna merece avisar, terminá con SIN_NOVEDADES.',
});
/** Especialista de ventas: plantilla `ronda_ventas`, versión 1. */
export const DEFINICION_VENTAS: DefinicionEspecialista = definirEspecialista({
  nombre: 'ventas',
  titulo: 'Ventas',
  consigna: 'Revisá las situaciones de ventas que detectó el servidor y recomendá la más importante de las permitidas con una Recommendation. Si ninguna merece avisar, terminá con SIN_NOVEDADES.',
});
/** Especialista de gestión: plantilla `ronda_gestion`, versión 1. No tiene datos propios: prioriza las alertas de las demás áreas. */
export const DEFINICION_GESTION: DefinicionEspecialista = definirEspecialista({
  nombre: 'gestion',
  titulo: 'Gestión',
  consigna: 'Revisá las situaciones de gestión que detectó el servidor y recomendá la más importante de las permitidas con una Recommendation. Si ninguna merece avisar, terminá con SIN_NOVEDADES.',
});

/** Catálogo de especialistas del ejemplo, inmutable. Para sumar un área: una entrada nueva con `definirEspecialista`. */
export const ESPECIALISTAS: readonly DefinicionEspecialista[] = Object.freeze([
  DEFINICION_TESORERIA,
  DEFINICION_CAJA,
  DEFINICION_COBRANZAS,
  DEFINICION_PAGOS,
  DEFINICION_FACTURACION,
  DEFINICION_COMPRAS,
  DEFINICION_STOCK,
  DEFINICION_PRECIOS,
  DEFINICION_VENTAS,
  DEFINICION_GESTION,
]);

/** El especialista del catálogo con ese nombre. Falla con un error claro si no existe. */
export function obtenerEspecialista(nombre: string, catalogo: readonly DefinicionEspecialista[] = ESPECIALISTAS): DefinicionEspecialista {
  const e = catalogo.find((x) => x.nombre === nombre);
  if (!e) throw new Error(`No existe el especialista «${nombre}». Los del catálogo: ${catalogo.map((x) => x.nombre).join(', ') || '(ninguno)'}.`);
  return e;
}
