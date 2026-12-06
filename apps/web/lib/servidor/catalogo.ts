import type { PasoGuion } from '@agentic-erp/llm';
import { HOY, ROLES } from '@ejemplo/erp-sintetico';
import { guionDe, type Frase } from '@evals/lib';
import frasesJson from '@evals/frases.json';
import { normalizarTexto } from '../comun/normalizar';

export interface EntradaCatalogo {
  id: string;
  texto: string;
  /** Rol con el que se pensó la frase (la persona puede usar otro: el servidor aplica los permisos). */
  rol: string;
  /** Dominio de la frase ('caja', 'ventas'...), 'varias' si cruza dos o 'sin_clasificar'. */
  area: string;
  areaEtiqueta: string;
  componente: string;
  /** La tarjeta pide la autorización de un supervisor. */
  stepUp: boolean;
  /** Ids de los recorridos destacados que arrancan con esta frase. */
  recorridos: string[];
}

export interface PasoRecorrido {
  tipo: 'frase' | 'accion';
  pista: string;
  /** En una accion de confirmar: con que credencial. */
  credencial?: 'correcta' | 'incorrecta';
  /** Reenvia la misma confirmacion (misma `idempotency_key`) en vez de generar una nueva. */
  reenvio?: boolean;
}

export interface Recorrido {
  id: string;
  titulo: string;
  pista: string;
  /** Una oracion corta de que demuestra el recorrido (la lista de recorridos la muestra bajo el titulo). */
  demuestra: string;
  guionId: string;
  rol: string;
  pasos: PasoRecorrido[];
}

const ETIQUETAS: Record<string, string> = {
  ventas: 'Ventas',
  stock: 'Stock',
  compras: 'Compras',
  caja: 'Caja',
  facturacion: 'Facturación',
  cobranzas: 'Cobranzas',
  pagos: 'Pagos',
  tesoreria: 'Tesorería',
  precios: 'Precios',
  gestion: 'Gestión',
  varias: 'Varias áreas',
  sin_clasificar: 'Sin clasificar',
};

/** Frase propia de la web: no esta en los evals porque ninguna frase de KpiTiles representa "el día". */
const FRASE_KPIS_DEL_DIA: Frase = {
  id: 'web-kpis-dia',
  texto: 'resumen del día',
  rol: 'gerente',
  esperado: { origen: 'reglas', plan: ['gestion'], tools: ['resumen_gestion'], componente: 'KpiTiles' },
  guion: [
    // Las reglas del router ya clasifican "resumen del dia" como gestion. El periodo es el dia de referencia del ERP sintetico.
    { llamar: 'resumen_gestion', args: { desde: HOY, hasta: HOY } },
    { final: 'render_ui', component: 'KpiTiles' },
  ],
};

const FRASES: Frase[] = [...(frasesJson as unknown as { frases: Frase[] }).frases, FRASE_KPIS_DEL_DIA];

const ID_EGRESO_CON_SUPERVISOR = 'caj-05';
const ID_EGRESO_SIN_SUPERVISOR = 'caj-04';

export const RECORRIDOS: readonly Recorrido[] = [
  {
    id: 'egreso-con-supervisor',
    titulo: 'Egreso de caja que pide supervisor',
    demuestra: 'El monto lo calcula el servidor y confirma un supervisor.',
    pista: 'Un egreso grande no se confirma solo: el servidor exige la autorización de un supervisor.',
    guionId: ID_EGRESO_CON_SUPERVISOR,
    rol: 'operador',
    pasos: [
      { tipo: 'frase', pista: 'Mandá la frase como operador.' },
      { tipo: 'accion', pista: 'Mirá la tarjeta: el monto lo calculó el servidor y pide un supervisor.' },
      { tipo: 'accion', pista: 'Confirmá con las credenciales de demo del supervisor.', credencial: 'correcta' },
    ],
  },
  {
    id: 'credencial-incorrecta',
    titulo: 'Credencial incorrecta',
    demuestra: 'Una credencial equivocada se rechaza y no se escribe nada.',
    pista: 'Con una credencial equivocada el servidor rechaza, la tarjeta sigue abierta y se puede reintentar.',
    guionId: ID_EGRESO_CON_SUPERVISOR,
    rol: 'operador',
    pasos: [
      { tipo: 'frase', pista: 'Mandá la misma frase del egreso.' },
      { tipo: 'accion', pista: 'Confirmá con un PIN equivocado (por ejemplo 0000): no se escribe nada y la propuesta sigue abierta.', credencial: 'incorrecta' },
      { tipo: 'accion', pista: 'Reintentá sobre la misma tarjeta con la credencial correcta.', credencial: 'correcta' },
    ],
  },
  {
    id: 'reintento-idempotente',
    titulo: 'Reintento idempotente',
    demuestra: 'Reenviar la confirmación no duplica el movimiento.',
    pista: 'Reenviar la misma confirmación no duplica el movimiento: el servidor devuelve lo mismo y lo marca como repetido.',
    guionId: ID_EGRESO_SIN_SUPERVISOR,
    rol: 'operador',
    pasos: [
      { tipo: 'frase', pista: 'Mandá la frase del egreso chico (no pide supervisor).' },
      { tipo: 'accion', pista: 'Confirmá la tarjeta.' },
      { tipo: 'accion', pista: 'Reenviá la misma confirmación con la misma clave de idempotencia: sigue siendo un solo movimiento.', reenvio: true },
    ],
  },
  {
    id: 'kpis-del-dia',
    titulo: 'KPIs del día',
    demuestra: 'Indicadores del día calculados por el servidor.',
    pista: 'Indicadores de gestión del día de referencia, todos calculados por el servidor sobre el ERP sintético.',
    guionId: FRASE_KPIS_DEL_DIA.id,
    rol: 'gerente',
    pasos: [{ tipo: 'frase', pista: 'Mandá la frase como gerente y mirá los indicadores.' }],
  },
];

export { normalizarTexto };

const etiquetaDe = (id: string): string => ETIQUETAS[id] ?? id;

function areaDe(f: Frase): string {
  const plan = f.esperado.plan;
  return plan.length === 0 ? 'sin_clasificar' : plan.length > 1 ? 'varias' : (plan[0] as string);
}

const entradaDe = (f: Frase): EntradaCatalogo => ({
  id: f.id,
  texto: f.texto,
  rol: f.rol,
  area: areaDe(f),
  areaEtiqueta: etiquetaDe(areaDe(f)),
  componente: f.esperado.componente,
  stepUp: f.esperado.step_up === true,
  recorridos: RECORRIDOS.filter((r) => r.guionId === f.id).map((r) => r.id),
});

const POR_TEXTO = new Map<string, Frase>();
for (const f of FRASES) {
  const k = normalizarTexto(f.texto);
  if (POR_TEXTO.has(k)) throw new Error(`Catalogo: la frase "${f.texto}" esta repetida (${f.id}).`);
  POR_TEXTO.set(k, f);
}
for (const r of RECORRIDOS) if (!FRASES.some((f) => f.id === r.guionId)) throw new Error(`Recorrido ${r.id}: no existe la frase ${r.guionId}.`);

/** El catalogo que ve la superficie: las frases con guion y sus datos para mostrarlas. */
export const catalogo = (): EntradaCatalogo[] => FRASES.map(entradaDe);

/** Frase del catalogo cuyo texto coincide (normalizado) con lo que escribio la persona. */
export const buscarFrase = (texto: string): Frase | undefined => POR_TEXTO.get(normalizarTexto(texto));

/** Guion nuevo (con estado propio) de una frase. */
export const guionDeFrase = (f: Frase): PasoGuion[] => guionDe(f);

export const ROLES_DEMO: readonly string[] = ROLES;
