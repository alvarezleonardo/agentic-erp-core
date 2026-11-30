/**
 * Genera, desde los JSON Schema de contracts/genui, todo lo que la interfaz necesita para validar y tipar sin
 * copiar el contrato a mano:
 *   generado/validadores.js + .d.ts   validadores Ajv precompilados (standalone): no usan `new Function`, asi que el
 *                                      deploy publico puede tener una CSP sin `unsafe-eval`.
 *   generado/tipos.ts                  tipos TypeScript de cada sobre, mensaje y componente.
 *   generado/procedencia.ts            procedencia (servidor / modelo) y campos ocultos, derivados de x-source y x-hidden.
 *
 * `npm run generar -w @agentic-erp/web` reescribe la carpeta; tests/generado.test.ts falla si quedo desactualizada.
 */
import { Ajv2020 } from 'ajv/dist/2020.js';
import standaloneCode from 'ajv/dist/standalone/index.js';
import addFormatsModulo from 'ajv-formats';
import { compile } from 'json-schema-to-typescript';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

type Obj = Record<string, unknown>;

const AQUI = dirname(fileURLToPath(import.meta.url));
export const DIR_CONTRATOS = resolve(AQUI, '../../../contracts/genui');
export const DIR_GENERADO = resolve(AQUI, '../generado');

// ajv-formats es CommonJS: segun el cargador el export por defecto llega envuelto en `.default`.
const addFormats = ((addFormatsModulo as unknown as { default?: (a: Ajv2020) => void }).default ?? addFormatsModulo) as unknown as (a: Ajv2020) => void;

const esObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const leer = (ruta: string): Obj => JSON.parse(readFileSync(ruta, 'utf8')) as Obj;

interface Componente {
  nombre: string;
  version: number;
  schema: Obj;
}

function cargar(): { envelope: Obj; cliente: Obj; componentes: Componente[] } {
  const dirComp = join(DIR_CONTRATOS, 'components');
  const componentes: Componente[] = [];
  for (const archivo of readdirSync(dirComp).sort()) {
    const m = /^([A-Z][A-Za-z0-9]+)\.v(\d+)\.schema\.json$/.exec(archivo);
    if (m) componentes.push({ nombre: m[1] as string, version: Number(m[2]), schema: leer(join(dirComp, archivo)) });
  }
  return { envelope: leer(join(DIR_CONTRATOS, 'envelope.schema.json')), cliente: leer(join(DIR_CONTRATOS, 'client-message.schema.json')), componentes };
}

const claveComp = (c: Componente): string => `${c.nombre}@${c.version}`;
const ident = (c: Componente): string => `${c.nombre}_v${c.version}`;

/**
 * El standalone en modo ESM igual emite `require(...)` para los helpers de Ajv. Se pasan a `import` para que el
 * archivo sea ESM puro (bundler y Node); el acceso defensivo cubre las dos formas de interop de un modulo CommonJS.
 */
function esmPuro(js: string): string {
  const cabecera = [
    'import * as ucs2lengthModulo from "ajv/dist/runtime/ucs2length.js";',
    'import * as formatosModulo from "ajv-formats/dist/formats.js";',
    'const ucs2length = ucs2lengthModulo.default?.default ?? ucs2lengthModulo.default;',
    'const fullFormats = formatosModulo.fullFormats ?? formatosModulo.default?.fullFormats;',
  ].join('\n');
  const sinRequire = js.replace('require("ajv/dist/runtime/ucs2length").default', 'ucs2length').replace(/require\("ajv-formats\/dist\/formats"\)\.fullFormats/g, 'fullFormats');
  if (sinRequire.includes('require(')) throw new Error('El standalone de Ajv emitio un require() que no se sabe convertir a import.');
  return `${cabecera}\n${sinRequire}`;
}

function validadores(envelope: Obj, cliente: Obj, componentes: Componente[]): { js: string; dts: string } {
  const ajv = new Ajv2020({ allErrors: true, strict: false, code: { source: true, esm: true } });
  addFormats(ajv);
  for (const k of ['x-source', 'x-editable', 'x-hidden']) ajv.addKeyword({ keyword: k });
  const todos = [envelope, cliente, ...componentes.map((c) => c.schema)];
  for (const s of todos) ajv.addSchema(s);
  const refs: Record<string, string> = { sobre: envelope['$id'] as string, mensajeCliente: cliente['$id'] as string };
  for (const c of componentes) refs[ident(c)] = c.schema['$id'] as string;
  // Fuerza la compilacion de todos (Ajv es perezoso) y que los $ref relativos entre schemas se resuelvan.
  for (const id of Object.values(refs)) ajv.getSchema(id);
  const js = esmPuro(standaloneCode(ajv, refs));
  const nombres = Object.keys(refs);
  const dts = [
    '// Generado por scripts/generar.ts. No editar.',
    "import type { ErrorObject } from 'ajv';",
    '',
    'export interface Validador {',
    '  (dato: unknown): boolean;',
    '  errors?: ErrorObject[] | null;',
    '}',
    '',
    ...nombres.map((n) => `export const ${n}: Validador;`),
    '',
  ].join('\n');
  return { js: `// Generado por scripts/generar.ts desde contracts/genui. No editar.\n// @ts-nocheck\n${js}`, dts };
}

/** Procedencia por campo: con `x-source` (propio o heredado) lo puso el SERVIDOR; sin el, lo eligio el MODELO. */
function recorrer(props: Obj, heredada: 'servidor' | 'modelo', prefijo: string, salida: Record<string, 'servidor' | 'modelo'>, ocultos: string[]): void {
  for (const [nombre, def] of Object.entries(props)) {
    if (!esObj(def)) continue;
    const ruta = prefijo ? `${prefijo}.${nombre}` : nombre;
    const quien = 'x-source' in def ? 'servidor' : heredada;
    salida[ruta] = quien;
    if (def['x-hidden'] === true) ocultos.push(ruta);
    if (esObj(def['properties'])) recorrer(def['properties'], quien, ruta, salida, ocultos);
    const items = def['items'];
    if (esObj(items) && esObj(items['properties'])) recorrer(items['properties'], quien, `${ruta}[]`, salida, ocultos);
  }
}

function procedencia(componentes: Componente[]): string {
  const filas: string[] = [];
  for (const c of componentes) {
    const campos: Record<string, 'servidor' | 'modelo'> = {};
    const ocultos: string[] = [];
    if (esObj(c.schema['properties'])) recorrer(c.schema['properties'], 'modelo', '', campos, ocultos);
    const origenes = new Set<string>();
    const fuentes: Record<string, string> = {};
    const walk = (props: Obj, pre: string): void => {
      for (const [n, d] of Object.entries(props)) {
        if (esObj(d) && typeof d['x-source'] === 'string') {
          fuentes[pre ? `${pre}.${n}` : n] = d['x-source'];
          origenes.add(d['x-source']);
        }
      }
    };
    if (esObj(c.schema['properties'])) walk(c.schema['properties'], '');
    filas.push(
      `  '${claveComp(c)}': {\n    campos: ${JSON.stringify(campos)},\n    fuentes: ${JSON.stringify(fuentes)},\n    ocultos: ${JSON.stringify(ocultos)},\n  },`,
    );
  }
  return [
    '// Generado por scripts/generar.ts desde los x-source y x-hidden de contracts/genui. No editar.',
    '// campos: quien puso cada campo (servidor = con x-source propio o heredado; modelo = sin x-source).',
    '// fuentes: el valor de x-source de los campos que lo declaran (proposal | query).',
    '// ocultos: campos con x-hidden, que la interfaz nunca dibuja.',
    '',
    "export type QuienPusoElCampo = 'servidor' | 'modelo';",
    '',
    'export interface ProcedenciaDeComponente {',
    '  readonly campos: Readonly<Record<string, QuienPusoElCampo>>;',
    '  readonly fuentes: Readonly<Record<string, string>>;',
    '  readonly ocultos: readonly string[];',
    '}',
    '',
    'export const PROCEDENCIA: Readonly<Record<string, ProcedenciaDeComponente>> = {',
    ...filas,
    '};',
    '',
  ].join('\n');
}

/** Reemplaza los $ref a `../envelope.schema.json#/$defs/x` por su definicion (json-schema-to-typescript no resuelve archivos hermanos). */
function inlinar(valor: unknown, envelope: Obj): unknown {
  if (Array.isArray(valor)) return valor.map((v) => inlinar(v, envelope));
  if (!esObj(valor)) return valor;
  const ref = valor['$ref'];
  if (typeof ref === 'string' && ref.startsWith('../envelope.schema.json#/$defs/')) {
    const def = (envelope['$defs'] as Obj)[ref.slice('../envelope.schema.json#/$defs/'.length)];
    const { $ref: _omitido, ...resto } = valor;
    return inlinar({ ...(def as Obj), ...resto }, envelope);
  }
  return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, inlinar(v, envelope)]));
}

async function tipos(envelope: Obj, cliente: Obj, componentes: Componente[]): Promise<string> {
  const opciones = { bannerComment: '', additionalProperties: false, declareExternallyReferenced: true, cwd: DIR_CONTRATOS, strictIndexSignatures: true, maxItems: -1 } as const;
  const salidas: string[] = ['// Generado por scripts/generar.ts desde contracts/genui. No editar.', ''];
  const uno = async (schema: Obj, nombre: string): Promise<void> => {
    const copia = { ...(inlinar(schema, envelope) as Obj), title: nombre } as Obj;
    delete copia['$schema'];
    // Los $defs locales se declaran con nombre propio (`KpiTilesValor`, `SobreGenUiAction`) para no chocar entre schemas.
    const defs = copia['$defs'];
    if (esObj(defs)) {
      const base = nombre.replace(/V\d+Data$/, '');
      for (const [k, d] of Object.entries(defs)) if (esObj(d)) d['title'] = `${base}${k.charAt(0).toUpperCase()}${k.slice(1)}`;
    }
    salidas.push(await compile(copia as never, nombre, opciones));
  };
  await uno(envelope, 'SobreGenUi');
  // Los mensajes de cliente son un oneOf: se tipa cada rama por separado para poder construirlas con precision.
  const ramas = cliente['oneOf'] as Obj[];
  const nombresRamas = ['MensajeUserInput', 'MensajeUiAction', 'MensajeUiDismissed', 'MensajeClientHello'];
  for (const [i, r] of ramas.entries()) await uno(r, nombresRamas[i] as string);
  salidas.push(`export type MensajeCliente = ${nombresRamas.join(' | ')};\n`);
  for (const c of componentes) await uno(c.schema, `${c.nombre}V${c.version}Data`);
  salidas.push(`export type NombreComponente = ${componentes.map((c) => `'${c.nombre}'`).filter((v, i, a) => a.indexOf(v) === i).join(' | ')};`);
  salidas.push('');
  salidas.push('/** Datos de cada componente segun su version. */');
  salidas.push('export interface DatosDeComponente {');
  for (const c of componentes) salidas.push(`  '${claveComp(c)}': ${c.nombre}V${c.version}Data;`);
  salidas.push('}');
  salidas.push('');
  return salidas.join('\n');
}

/** Contenido de cada archivo generado, por nombre. Lo usan el script y el test de frescura. */
export async function construir(): Promise<Record<string, string>> {
  const { envelope, cliente, componentes } = cargar();
  const v = validadores(envelope, cliente, componentes);
  return {
    'validadores.js': v.js,
    'validadores.d.ts': v.dts,
    'tipos.ts': await tipos(envelope, cliente, componentes),
    'procedencia.ts': procedencia(componentes),
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const archivos = await construir();
  mkdirSync(DIR_GENERADO, { recursive: true });
  for (const [nombre, contenido] of Object.entries(archivos)) writeFileSync(join(DIR_GENERADO, nombre), contenido);
  console.log(`generado/: ${Object.keys(archivos).join(', ')}`);
}
