import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { EstadoMemoriaSesion } from './memoria.js';
import type { EstadoProposalStore } from './ProposalStore.js';
import { clonar } from './util.js';

export const VERSION_ESTADO_SESION = 1;

/**
 * Foto JSON de una `Sesion` en un límite de mensaje: lo necesario para confirmar, cancelar y descartar tras retomarla en otro
 * proceso. Los tokens de confirmación van como hash (ver `ProposalStore.exportar`). NO incluye la aclaración en curso
 * (`pendiente`) ni señales de aborto: son de una corrida viva y se pierden al retomar.
 */
export interface EstadoSesion {
  version: typeof VERSION_ESTADO_SESION;
  sessionId: string;
  /** Identidad con la que se creó la sesión: al retomar tienen que coincidir. El rol no se guarda. */
  tenant: string;
  usuario: string;
  /** ISO. Para que el adaptador decida qué limpiar. */
  guardadoEn: string;
  store: EstadoProposalStore;
  memoria: EstadoMemoriaSesion;
  soportados?: Record<string, number[]>;
  ultimaCorrida?: { intentId: string; traceId: string };
  intencionActual?: { intentId: string };
}

/**
 * Puerto de almacenamiento de fotos de sesión. Un despliegue con varias instancias lo implementa sobre la base o el caché
 * que ya tenga. La limpieza de fotos viejas o vencidas es del adaptador (`guardadoEn` y `sinPropuestasVigentes` ayudan).
 */
export interface AlmacenSesiones {
  guardar(sessionId: string, estado: EstadoSesion): Promise<void>;
  cargar(sessionId: string): Promise<EstadoSesion | undefined>;
  borrar(sessionId: string): Promise<void>;
}

/** True si la foto no tiene ninguna propuesta abierta que siga vigente a `ahoraMs`: candidata a borrarse. */
export function sinPropuestasVigentes(estado: EstadoSesion, ahoraMs: number): boolean {
  return !estado.store.fuentes.some((f) => {
    if (f.kind !== 'proposal' || f.estado !== 'abierta') return false;
    const expira = typeof f.salida['expira_en'] === 'string' ? Date.parse(f.salida['expira_en']) : NaN;
    return !Number.isFinite(expira) || expira > ahoraMs;
  });
}

/** Almacén en memoria del proceso, para pruebas y ejemplos. Guarda copias: mutar lo guardado o lo cargado no cambia el otro. */
export class AlmacenSesionesMemoria implements AlmacenSesiones {
  private readonly datos = new Map<string, EstadoSesion>();

  async guardar(sessionId: string, estado: EstadoSesion): Promise<void> {
    this.datos.set(sessionId, clonar(estado));
  }

  async cargar(sessionId: string): Promise<EstadoSesion | undefined> {
    const e = this.datos.get(sessionId);
    return e ? clonar(e) : undefined;
  }

  async borrar(sessionId: string): Promise<void> {
    this.datos.delete(sessionId);
  }
}

const ID_VALIDO = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Un JSON por sesión en `dir`, escritura atómica (tmp + rename) y permisos 0600. Referencia para un solo nodo.
 * Un archivo corrupto en `cargar` lanza un Error claro (no se devuelve `undefined`: confundirlo con "no existe"
 * esconde una pérdida de datos).
 */
export class AlmacenSesionesArchivo implements AlmacenSesiones {
  constructor(private readonly dir: string) {}

  private ruta(sessionId: string): string {
    if (!ID_VALIDO.test(sessionId)) throw new Error(`sessionId inválido para el almacén de archivos: "${sessionId}"`);
    return join(this.dir, `${sessionId}.json`);
  }

  async guardar(sessionId: string, estado: EstadoSesion): Promise<void> {
    const ruta = this.ruta(sessionId);
    await mkdir(this.dir, { recursive: true });
    const tmp = `${ruta}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(estado), { mode: 0o600 });
    await rename(tmp, ruta);
  }

  async cargar(sessionId: string): Promise<EstadoSesion | undefined> {
    const ruta = this.ruta(sessionId);
    let crudo: string;
    try {
      crudo = await readFile(ruta, 'utf8');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw e;
    }
    try {
      return JSON.parse(crudo) as EstadoSesion;
    } catch {
      throw new Error(`La foto de la sesión ${sessionId} está corrupta (${ruta})`);
    }
  }

  async borrar(sessionId: string): Promise<void> {
    await rm(this.ruta(sessionId), { force: true });
  }
}
