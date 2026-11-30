import type { LineaNdjson } from '@/lib/servidor/tipos';

const TIPOS = new Set(['traza', 'sobre', 'aviso', 'fin']);

export class ErrorDeFlujo extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = 'ErrorDeFlujo';
  }
}

/** Interpreta una linea del NDJSON. Devuelve `undefined` si no es una linea conocida (se ignora: el protocolo puede crecer). */
export function interpretarLinea(texto: string): LineaNdjson | undefined {
  let valor: unknown;
  try {
    valor = JSON.parse(texto);
  } catch {
    throw new ErrorDeFlujo('El servidor mandó una línea que no es JSON.');
  }
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) return undefined;
  const tipo = (valor as { tipo?: unknown }).tipo;
  if (typeof tipo !== 'string' || !TIPOS.has(tipo)) return undefined;
  return valor as LineaNdjson;
}

/**
 * Lee un cuerpo NDJSON a medida que llega y entrega cada linea completa a `alLinea`. Soporta lineas partidas entre
 * trozos (incluso en medio de un caracter multibyte) y una ultima linea sin salto final.
 */
export async function leerNdjson(cuerpo: ReadableStream<Uint8Array> | null, alLinea: (linea: LineaNdjson) => void): Promise<void> {
  if (!cuerpo) throw new ErrorDeFlujo('La respuesta del servidor no trae cuerpo.');
  const lector = cuerpo.getReader();
  const decodificador = new TextDecoder('utf-8');
  let pendiente = '';
  const procesar = (texto: string): void => {
    const limpio = texto.trim();
    if (!limpio) return;
    const linea = interpretarLinea(limpio);
    if (linea) alLinea(linea);
  };
  for (;;) {
    const { done, value } = await lector.read();
    if (done) break;
    pendiente += decodificador.decode(value, { stream: true });
    let corte = pendiente.indexOf('\n');
    while (corte >= 0) {
      procesar(pendiente.slice(0, corte));
      pendiente = pendiente.slice(corte + 1);
      corte = pendiente.indexOf('\n');
    }
  }
  pendiente += decodificador.decode();
  procesar(pendiente);
}
