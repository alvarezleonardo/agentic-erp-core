import { PATRON_ID_ESPECIALISTA } from './almacenEspecialistas.js';
import { definirPlantillaRonda, PATRON_ID_PLANTILLA, type PlantillaRonda } from './plantillaRonda.js';

/** Valor de `foco` cuando la ronda no pide ninguno. */
export const FOCO_POR_DEFECTO = 'sin foco particular';

/**
 * Un especialista del catálogo (ADR-005, decisión 16): lo que distingue a uno de otro. Todo lo demás (la detección con cálculo del servidor, la
 * memoria, la ronda con topes y de solo lectura) es común y lo pone cada ERP al desplegar.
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
 * El nombre tiene que servir de clave del almacén de especialistas y, como `ronda_<nombre>`, de id de plantilla; si no, falla con un error claro.
 */
export function definirEspecialista(o: OpcionesDefinirEspecialista): DefinicionEspecialista {
  if (typeof o.nombre !== 'string' || !PATRON_ID_ESPECIALISTA.test(o.nombre)) {
    throw new Error(`Nombre de especialista inválido: «${String(o.nombre)}». Tiene que ser letras, dígitos, guion y guion bajo (1 a 64 caracteres).`);
  }
  if (!PATRON_ID_PLANTILLA.test(`ronda_${o.nombre}`)) {
    throw new Error(`Nombre de especialista inválido: «${o.nombre}». Para armar el id de plantilla ronda_${o.nombre} tiene que ser minúsculas, dígitos, guion y guion bajo (máx. 58 caracteres).`);
  }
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

/** Catálogo inmutable de especialistas. Falla si dos definiciones comparten nombre. */
export function crearCatalogoEspecialistas(definiciones: readonly DefinicionEspecialista[]): readonly DefinicionEspecialista[] {
  const vistos = new Set<string>();
  for (const d of definiciones) {
    if (vistos.has(d.nombre)) throw new Error(`Catálogo de especialistas inválido: el nombre «${d.nombre}» está repetido.`);
    vistos.add(d.nombre);
  }
  return Object.freeze([...definiciones]);
}

/** El especialista del catálogo con ese nombre. Falla con un error claro si no existe. */
export function obtenerEspecialista(nombre: string, catalogo: readonly DefinicionEspecialista[]): DefinicionEspecialista {
  const e = catalogo.find((x) => x.nombre === nombre);
  if (!e) throw new Error(`No existe el especialista «${nombre}». Los del catálogo: ${catalogo.map((x) => x.nombre).join(', ') || '(ninguno)'}.`);
  return e;
}
