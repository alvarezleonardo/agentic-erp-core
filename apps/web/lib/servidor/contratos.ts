import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const marca = (dir: string): boolean => existsSync(join(dir, 'envelope.schema.json'));

/**
 * Carpeta contracts/genui con los JSON Schema del contrato. Orden: `CONTRACTS_DIR` (la carpeta de los schemas, no la
 * raiz del repo); si no esta definida, desde el cwd (`apps/web` en `next dev`/`next start`) y, si no existe ahi,
 * con la raiz del monorepo como cwd (tests lanzados desde la raiz).
 */
export function directorioContratos(): string {
  const env = process.env['CONTRACTS_DIR'];
  if (env) {
    const dir = resolve(env);
    if (marca(dir)) return dir;
    throw new Error(`CONTRACTS_DIR apunta a ${dir}, que no tiene envelope.schema.json. Tiene que ser la carpeta contracts/genui.`);
  }
  const cwd = /* turbopackIgnore: true */ process.cwd();
  const candidatos = [resolve(cwd, '../../contracts/genui'), resolve(cwd, 'contracts/genui')];
  const hallado = candidatos.find(marca);
  if (!hallado) throw new Error(`No se encontraron los schemas de GenUI. Probé: ${candidatos.join(', ')}. Definí CONTRACTS_DIR con la carpeta contracts/genui.`);
  return hallado;
}
