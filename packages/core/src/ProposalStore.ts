import { createHash } from 'node:crypto';
import { tokenCoincide } from '@agentic-erp/mcp-contract';
import { clonar, esObjeto, quitarSecretos, type Obj } from './util.js';

export type TipoFuente = 'proposal' | 'tool';
export type EstadoFuente = 'abierta' | 'confirmada' | 'reemplazada' | 'abandonada';

export interface Fuente {
  id: string;
  kind: TipoFuente;
  /** Tool que la produjo (preparar_* o una lectura). */
  tool: string;
  /** Argumentos con los que se llamó, SIN contexto. */
  args: Obj;
  /** Salida literal del tool. En propuestas incluye confirmation_token. */
  salida: Obj;
  intentId: string;
  agente: string;
  estado: EstadoFuente;
  creadaEn: number;
  confirmadaCon?: { idempotencyKey: string; resultado: Obj };
  /** Solo en propuestas restauradas de una foto: hash (hex) del token, que ya no está en `salida`. */
  token_sha256?: string;
}

/** Foto serializable del almacén. El token de cada propuesta se reemplaza por su hash. */
export interface EstadoProposalStore {
  fuentes: Fuente[];
  contador: number;
}

const sha256Hex = (texto: string): string => createHash('sha256').update(texto).digest('hex');

const TTL_LIMPIEZA_MS = 15 * 60_000;

/**
 * Guarda las salidas literales de los tools por id (proposal_id para preparar_*, source_id para lecturas).
 * Es el ÚNICO lugar donde vive el confirmation_token del lado del orquestador: el modelo solo recibe la
 * versión saneada (`paraLlm`) y el compositor hidrata el token en `data` para la superficie.
 */
export class ProposalStore {
  private readonly fuentes = new Map<string, Fuente>();
  private contador = 0;

  constructor(private readonly reloj: () => number = Date.now) {}

  /**
   * Foto JSON del almacén. Las propuestas salen con `token_sha256` y sin `confirmation_token`: quien lea la foto
   * no obtiene un token utilizable. Si la propuesta ya venía restaurada conserva su hash.
   */
  exportar(): EstadoProposalStore {
    const fuentes = [...this.fuentes.values()].map((f): Fuente => {
      const c = clonar(f);
      const token = c.salida['confirmation_token'];
      if (typeof token === 'string') c.token_sha256 = sha256Hex(token);
      delete c.salida['confirmation_token'];
      return c;
    });
    return { fuentes, contador: this.contador };
  }

  /** Arma un almacén desde una foto. Las propuestas quedan sin token en claro: se confirman con el que mande la superficie. */
  static restaurar(estado: EstadoProposalStore, reloj: () => number = Date.now): ProposalStore {
    if (!estado || !Array.isArray(estado.fuentes) || typeof estado.contador !== 'number') throw new Error('Foto de ProposalStore inválida');
    const s = new ProposalStore(reloj);
    for (const f of estado.fuentes) s.fuentes.set(f.id, clonar(f));
    s.contador = estado.contador;
    return s;
  }

  /** Guarda una propuesta (salida de preparar_*). Marca como reemplazada la anterior abierta de la misma intención y tool. */
  guardarPropuesta(tool: string, args: Obj, salida: Obj, intentId: string, agente: string): Fuente {
    const id = salida['proposal_id'];
    if (typeof id !== 'string') throw new Error(`${tool} no devolvió proposal_id`);
    this.limpiar();
    for (const f of this.fuentes.values()) {
      if (f.kind === 'proposal' && f.estado === 'abierta' && f.tool === tool && f.intentId === intentId) f.estado = 'reemplazada';
    }
    const fuente: Fuente = { id, kind: 'proposal', tool, args: clonar(args), salida: clonar(salida), intentId, agente, estado: 'abierta', creadaEn: this.reloj() };
    this.fuentes.set(id, fuente);
    return fuente;
  }

  /** Guarda el resultado de una lectura. Devuelve su `source_id` (res_N). */
  guardarLectura(tool: string, args: Obj, salida: Obj, intentId: string, agente: string): Fuente {
    this.limpiar();
    const id = `res_${++this.contador}_${intentId.slice(-6)}`;
    const fuente: Fuente = { id, kind: 'tool', tool, args: clonar(args), salida: clonar(salida), intentId, agente, estado: 'abierta', creadaEn: this.reloj() };
    this.fuentes.set(id, fuente);
    return fuente;
  }

  get(id: string): Fuente | undefined {
    return this.fuentes.get(id);
  }

  /** Lecturas y propuestas de una intención (para validar opciones de Clarification). */
  deIntencion(intentId: string): Fuente[] {
    return [...this.fuentes.values()].filter((f) => f.intentId === intentId);
  }

  /** Token de una propuesta abierta. Solo lo usa el orquestador al confirmar. */
  tokenDe(id: string): string | undefined {
    const f = this.fuentes.get(id);
    if (!f || f.kind !== 'proposal' || f.estado !== 'abierta') return undefined;
    const t = f.salida['confirmation_token'];
    return typeof t === 'string' ? t : undefined;
  }

  /** Compara, en tiempo constante, el token que mandó la superficie con el guardado (en cualquier estado de la propuesta). */
  tokenCoincide(id: string, candidato: string | undefined): boolean {
    const f = this.fuentes.get(id);
    if (f?.kind !== 'proposal' || !candidato) return false;
    const real = f.salida['confirmation_token'];
    if (typeof real === 'string') return tokenCoincide(real, candidato);
    // Restaurada de una foto: solo está el hash; se compara el hash del candidato en tiempo constante.
    return typeof f.token_sha256 === 'string' && tokenCoincide(f.token_sha256, sha256Hex(candidato));
  }

  marcar(id: string, estado: EstadoFuente): void {
    const f = this.fuentes.get(id);
    if (f) f.estado = estado;
  }

  registrarConfirmacion(id: string, idempotencyKey: string, resultado: Obj): void {
    const f = this.fuentes.get(id);
    if (!f) return;
    f.estado = 'confirmada';
    f.confirmadaCon = { idempotencyKey, resultado: clonar(resultado) };
  }

  /** Abandona las propuestas abiertas de una intención (nueva intención, cancelar, descarte). */
  abandonarIntencion(intentId: string): string[] {
    const ids: string[] = [];
    for (const f of this.fuentes.values()) {
      if (f.intentId === intentId && f.kind === 'proposal' && f.estado === 'abierta') {
        f.estado = 'abandonada';
        ids.push(f.id);
      }
    }
    return ids;
  }

  /** Todos los tokens EN CLARO en memoria (una sesión retomada no los tiene; solo para que las pruebas verifiquen que no se filtraron). */
  tokensGuardados(): string[] {
    return [...this.fuentes.values()].map((f) => f.salida['confirmation_token']).filter((t): t is string => typeof t === 'string');
  }

  private limpiar(): void {
    const corte = this.reloj() - TTL_LIMPIEZA_MS;
    for (const [id, f] of this.fuentes) if (f.creadaEn < corte) this.fuentes.delete(id);
  }

  /**
   * Versión de una salida apta para el modelo: sin tokens ni campos secretos. Las lecturas llevan su
   * `source_id` para poder referenciarlas en render_ui. De las recomendaciones se quita el destino de la acción (tool y args). Las tablas largas se recortan (la fuente
   * completa queda en el almacén y es la que se muestra en pantalla).
   */
  static paraLlm(salida: Obj, fuente?: Fuente, maxFilas = 40): Obj {
    const limpia = quitarSecretos(salida);
    // El destino de la acción de una recomendación (tool y args) lo usa el servidor al aceptar; el modelo solo necesita la etiqueta.
    if (Array.isArray(limpia['recomendaciones'])) {
      limpia['recomendaciones'] = limpia['recomendaciones'].map((r) => {
        if (!esObjeto(r) || !esObjeto(r['accion'])) return r;
        const etiqueta = r['accion']['etiqueta'];
        return { ...r, accion: typeof etiqueta === 'string' ? { etiqueta } : {} };
      });
    }
    if (Array.isArray(limpia['filas']) && limpia['filas'].length > maxFilas) {
      limpia['filas_omitidas'] = limpia['filas'].length - maxFilas;
      limpia['filas'] = limpia['filas'].slice(0, maxFilas);
    }
    if (fuente && fuente.kind === 'tool' && esObjeto(limpia)) return { source_id: fuente.id, ...limpia };
    return limpia;
  }
}
