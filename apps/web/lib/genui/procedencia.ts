import { PROCEDENCIA, type QuienPusoElCampo } from '@/generado/procedencia';

/** Quien puso un dato en pantalla. `persona` es lo que escribe quien usa la interfaz: no sale de ningun schema. */
export type Quien = QuienPusoElCampo | 'persona';

/**
 * Quien puso el campo `ruta` de un componente, leido del schema: con `x-source` (propio o heredado) lo puso el
 * servidor; sin `x-source`, lo eligio el modelo. Una ruta desconocida es un error de programacion, no un dato.
 */
export function quienPuso(componente: string, version: number, ruta: string): QuienPusoElCampo {
  const info = PROCEDENCIA[`${componente}@${version}`];
  const quien = info?.campos[ruta];
  if (!quien) throw new Error(`Procedencia: ${componente}@${version} no tiene el campo "${ruta}"`);
  return quien;
}

/** Campos con `x-hidden` de un componente (hoy: `confirmation_token`). */
export const camposOcultos = (componente: string, version: number): readonly string[] => PROCEDENCIA[`${componente}@${version}`]?.ocultos ?? [];

/** Componentes y versiones que sabe dibujar esta interfaz (para `client.hello`). */
export function componentesSoportados(): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const clave of Object.keys(PROCEDENCIA)) {
    const [nombre, version] = clave.split('@') as [string, string];
    (out[nombre] ??= []).push(Number(version));
  }
  for (const v of Object.values(out)) v.sort((a, b) => b - a);
  return out;
}
