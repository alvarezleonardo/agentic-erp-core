import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { validarEstadoEspecialista, type EstadoMemoriaEspecialista } from './memoriaEspecialista.js';
import { clonar } from './util.js';

/**
 * Puerto de almacenamiento de la memoria de un especialista, con clave `(tenant, especialista)`. No es `AlmacenSesiones`: una
 * sesión vive horas y su clave no incluye el tenant; un especialista vive meses (ADR-005). `cargar` valida la forma y la
 * versión de la foto y rechaza una cuya identidad no coincida con la clave pedida. La limpieza es del adaptador.
 */
export interface AlmacenEspecialistas {
  guardar(tenant: string, especialista: string, estado: EstadoMemoriaEspecialista): Promise<void>;
  cargar(tenant: string, especialista: string): Promise<EstadoMemoriaEspecialista | undefined>;
  borrar(tenant: string, especialista: string): Promise<void>;
}

const ID_VALIDO = /^[A-Za-z0-9_-]{1,64}$/;
/** Patrón del nombre de un especialista (y del tenant) para el almacén. */
export const PATRON_ID_ESPECIALISTA = ID_VALIDO;

function validarClave(tenant: string, especialista: string): void {
  if (!ID_VALIDO.test(tenant)) throw new Error(`tenant inválido para el almacén de especialistas: "${tenant}"`);
  if (!ID_VALIDO.test(especialista)) throw new Error(`especialista inválido para el almacén de especialistas: "${especialista}"`);
}

function validarFoto(tenant: string, especialista: string, crudo: unknown): EstadoMemoriaEspecialista {
  const e = validarEstadoEspecialista(crudo);
  if (e.tenant !== tenant || e.especialista !== especialista) throw new Error(`La foto de la memoria no corresponde a ${tenant}/${especialista}: trae ${e.tenant}/${e.especialista}`);
  return e;
}

/** Almacén en memoria del proceso, para pruebas y ejemplos. Guarda copias: mutar lo guardado o lo cargado no cambia el otro. */
export class AlmacenEspecialistasMemoria implements AlmacenEspecialistas {
  private readonly datos = new Map<string, EstadoMemoriaEspecialista>();

  async guardar(tenant: string, especialista: string, estado: EstadoMemoriaEspecialista): Promise<void> {
    validarClave(tenant, especialista);
    this.datos.set(`${tenant}/${especialista}`, validarFoto(tenant, especialista, clonar(estado)));
  }

  async cargar(tenant: string, especialista: string): Promise<EstadoMemoriaEspecialista | undefined> {
    validarClave(tenant, especialista);
    const e = this.datos.get(`${tenant}/${especialista}`);
    return e ? clonar(e) : undefined;
  }

  async borrar(tenant: string, especialista: string): Promise<void> {
    validarClave(tenant, especialista);
    this.datos.delete(`${tenant}/${especialista}`);
  }
}

/**
 * Un JSON por `(tenant, especialista)` en `dir/<tenant>/<especialista>.json`, escritura atómica (tmp + rename) y permisos
 * 0600. Referencia para un solo nodo. Un archivo corrupto, de versión desconocida o de otra identidad lanza un Error claro
 * (no se devuelve `undefined`: confundirlo con "no existe" esconde una pérdida de datos).
 */
export class AlmacenEspecialistasArchivo implements AlmacenEspecialistas {
  constructor(private readonly dir: string) {}

  private ruta(tenant: string, especialista: string): string {
    validarClave(tenant, especialista);
    return join(this.dir, tenant, `${especialista}.json`);
  }

  async guardar(tenant: string, especialista: string, estado: EstadoMemoriaEspecialista): Promise<void> {
    const ruta = this.ruta(tenant, especialista);
    const limpio = validarFoto(tenant, especialista, clonar(estado));
    await mkdir(join(this.dir, tenant), { recursive: true });
    const tmp = `${ruta}.${process.pid}.${randomUUID()}.tmp`;
    await writeFile(tmp, JSON.stringify(limpio), { mode: 0o600 });
    await rename(tmp, ruta);
  }

  async cargar(tenant: string, especialista: string): Promise<EstadoMemoriaEspecialista | undefined> {
    const ruta = this.ruta(tenant, especialista);
    let crudo: string;
    try {
      crudo = await readFile(ruta, 'utf8');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw e;
    }
    let json: unknown;
    try {
      json = JSON.parse(crudo);
    } catch {
      throw new Error(`La memoria del especialista ${tenant}/${especialista} está corrupta (${ruta})`);
    }
    return validarFoto(tenant, especialista, json);
  }

  async borrar(tenant: string, especialista: string): Promise<void> {
    await rm(this.ruta(tenant, especialista), { force: true });
  }
}
