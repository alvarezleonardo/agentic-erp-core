import type { EntradaCatalogo } from '@/lib/servidor/catalogo';

/** Minusculas, sin tildes ni signos: para comparar lo que escribe la persona con las frases del catalogo. */
export const sinTildes = (t: string): string =>
  t
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const PALABRAS_VACIAS = new Set(['de', 'la', 'el', 'los', 'las', 'del', 'al', 'un', 'una', 'que', 'para', 'por', 'con', 'en', 'y', 'a', 'me', 'mi', 'se', 'lo', 'es', 'hay', 'como', 'cuanto', 'cuantos', 'cuanta', 'cuantas']);

const palabras = (t: string): string[] => sinTildes(t).split(' ').filter((p) => p.length > 1 && !PALABRAS_VACIAS.has(p));

/** Frases que contienen TODAS las palabras de la consulta (o su area). Sin consulta devuelve todo el catalogo. */
export function filtrarCatalogo(catalogo: readonly EntradaCatalogo[], consulta: string): EntradaCatalogo[] {
  const q = sinTildes(consulta).split(' ').filter(Boolean);
  if (q.length === 0) return [...catalogo];
  return catalogo.filter((e) => {
    const pajar = sinTildes(`${e.texto} ${e.areaEtiqueta} ${e.rol}`);
    return q.every((p) => pajar.includes(p));
  });
}

export interface GrupoDeFrases {
  area: string;
  etiqueta: string;
  entradas: EntradaCatalogo[];
}

/** Agrupa por area conservando el orden en que aparece cada area por primera vez. */
export function agruparPorArea(entradas: readonly EntradaCatalogo[]): GrupoDeFrases[] {
  const grupos = new Map<string, GrupoDeFrases>();
  for (const e of entradas) {
    const g = grupos.get(e.area) ?? { area: e.area, etiqueta: e.areaEtiqueta, entradas: [] };
    g.entradas.push(e);
    grupos.set(e.area, g);
  }
  return [...grupos.values()];
}

/** Dos palabras se parecen si son iguales o una es el comienzo de la otra (de al menos 4 letras: vend- / vendimos). */
const seParecen = (a: string, b: string): boolean => a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b.slice(0, 4)) && b.startsWith(a.slice(0, 4))));

/** Frases del catalogo parecidas a un texto libre, de la mas parecida a la menos. Solo las que comparten alguna palabra. */
export function sugerirFrases(texto: string, catalogo: readonly EntradaCatalogo[], max = 3): EntradaCatalogo[] {
  const buscadas = palabras(texto);
  if (buscadas.length === 0) return [];
  const puntuadas = catalogo
    .map((e) => {
      const propias = palabras(e.texto);
      const comunes = buscadas.filter((b) => propias.some((p) => seParecen(p, b))).length;
      return { e, puntaje: comunes === 0 ? 0 : comunes / Math.sqrt(buscadas.length * propias.length) };
    })
    .filter((x) => x.puntaje > 0)
    .sort((a, b) => b.puntaje - a.puntaje || a.e.texto.localeCompare(b.e.texto));
  return puntuadas.slice(0, max).map((x) => x.e);
}
