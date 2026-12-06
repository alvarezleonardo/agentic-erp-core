import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const marca = (dir: string): boolean => existsSync(join(dir, 'envelope.schema.json'));

/**
 * Carpeta contracts/genui con los JSON Schema del contrato. Orden: `CONTRACTS_DIR` (la carpeta de los schemas, no la
 * raiz del repo); si no esta definida, se busca `contracts/genui` subiendo desde el cwd hasta 5 niveles (cubre
 * `apps/web` en `next dev`/`next start`, la raiz del monorepo en los tests y la raiz del bundle en un despliegue
 * donde el cwd no es `apps/web`). El build traza esa carpeta hacia el despliegue (ver `outputFileTracingIncludes`).
 */
export function directorioContratos(): string {
  const env = process.env['CONTRACTS_DIR'];
  if (env) {
    const dir = resolve(env);
    if (marca(dir)) return dir;
    throw new Error(`CONTRACTS_DIR apunta a ${dir}, que no tiene envelope.schema.json. Tiene que ser la carpeta contracts/genui.`);
  }
  const candidatos: string[] = [];
  let dir = /* turbopackIgnore: true */ process.cwd();
  for (let nivel = 0; nivel <= 5; nivel++) {
    candidatos.push(join(dir, 'contracts/genui'));
    const padre = dirname(dir);
    if (padre === dir) break;
    dir = padre;
  }
  const hallado = candidatos.find(marca);
  if (!hallado) throw new Error(`No se encontraron los schemas de GenUI. Probé: ${candidatos.join(', ')}. Definí CONTRACTS_DIR con la carpeta contracts/genui.`);
  return hallado;
}
