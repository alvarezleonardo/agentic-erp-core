import { camposOcultos } from './procedencia';

type Obj = Record<string, unknown>;

/**
 * Solo para el catalogo `/componentes`: el servidor no manda los campos x-hidden al HTML, y el schema los exige.
 * Se les pone un valor de muestra que no sirve para nada (en esa pagina ninguna accion se ejecuta).
 */
export function conOcultosDeMuestra(sobre: Obj): Obj {
  const copia = JSON.parse(JSON.stringify(sobre)) as Obj;
  const data = copia['data'] as Obj | undefined;
  if (data && typeof copia['component'] === 'string') {
    for (const ruta of camposOcultos(copia['component'], Number(copia['component_version']))) data[ruta] = 'valor-de-muestra';
  }
  return copia;
}
