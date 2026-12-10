import { ContractValidator } from '@agentic-erp/core';
import { crearDespliegue, HOY } from '@ejemplo/erp-sintetico';
import { buscarFrase, catalogo } from './catalogo';
import { directorioContratos } from './contratos';
import { correrRondaDeLaSesion } from './especialista';
import { procesarMensaje } from './mensajes';
import { ProveedorDeSesion } from './proveedor';
import { RegistroSesiones, SesionWeb } from './sesiones';
import { TrazaEnVivo } from './trazaEnVivo';
import type { LineaNdjson } from './tipos';
import { camposOcultos } from '@/lib/genui/procedencia';

type Obj = Record<string, unknown>;

export interface Ejemplo {
  componente: string;
  /** Id de la frase del catalogo que lo produjo. */
  fraseId: string;
  frase: string;
  rol: string;
  /** Cuando hizo falta mas de una frase (p. ej. confirmar una propuesta para obtener el toast). */
  pasos: string[];
  /** El sobre real. `generarEjemplos` lo entrega sin los campos x-hidden. */
  sobre: Obj;
  /** Reloj del ERP sintetico en ese momento: lo que la tarjeta necesita para contar su vencimiento. */
  ahoraDelServidor: string;
  /**
   * `corrida`: sale de correr una frase del catalogo por el orquestador. `ronda`: sale de la ronda del especialista de tesoreria
   * (corrida por el servidor, sin persona, con el modelo guionado); la pagina lo rotula como tal.
   */
  origen: 'corrida' | 'ronda';
}

interface Pedido {
  componente: string;
  fraseId: string;
  /** Confirma la propuesta de la frase y se queda con el toast. */
  confirmando?: boolean;
}

const PEDIDOS: Pedido[] = [
  { componente: 'ConfirmationCard', fraseId: 'caj-05' },
  { componente: 'ConfirmationCard', fraseId: 'sto-03' },
  { componente: 'KpiTiles', fraseId: 'ven-01' },
  { componente: 'TrendChart', fraseId: 'ven-05' },
  { componente: 'DataTable', fraseId: 'ven-03' },
  { componente: 'DetailCard', fraseId: 'sto-02' },
  { componente: 'FormCard', fraseId: 'sto-06' },
  { componente: 'Clarification', fraseId: 'sto-05' },
  { componente: 'ErrorNotice', fraseId: 'sto-07' },
  { componente: 'StatusToast', fraseId: 'caj-04', confirmando: true },
];

/** Quita de un sobre los campos x-hidden (segun el schema): el catalogo no los necesita y no deben viajar al HTML. */
export function sinOcultos(sobre: Obj): Obj {
  const copia = JSON.parse(JSON.stringify(sobre)) as Obj;
  const data = copia['data'] as Obj | undefined;
  if (data && typeof copia['component'] === 'string') {
    for (const ruta of camposOcultos(copia['component'], Number(copia['component_version']))) delete data[ruta];
  }
  return copia;
}

async function correr(sw: SesionWeb, rol: string, mensaje: Obj): Promise<LineaNdjson[]> {
  const lineas: LineaNdjson[] = [];
  await sw.ejecutar(() => procesarMensaje(sw, rol, mensaje, (l) => lineas.push(l)));
  return lineas;
}

const sobresDe = (l: LineaNdjson[]): Obj[] => l.flatMap((x) => (x.tipo === 'sobre' ? [x.sobre] : []));
let n = 0;

/**
 * Corre en el servidor las frases del catalogo de guiones (con el modelo guionado, NUNCA el real) y devuelve los sobres
 * que salen de verdad del orquestador. Usa un registro propio y descartable: no toca las sesiones de la API.
 */
export async function generarEjemplos(): Promise<Ejemplo[]> {
  return (await generarEjemplosCompletos()).map((e) => ({ ...e, sobre: sinOcultos(e.sobre) }));
}

/** Igual que `generarEjemplos` pero con los sobres tal como salen del orquestador (con el token). Solo para pruebas. */
export async function generarEjemplosCompletos(): Promise<Ejemplo[]> {
  const reg = new RegistroSesiones({
    max: 1,
    crearSesion: async (id, ahora) => {
      const proveedor = new ProveedorDeSesion(undefined);
      const traza = new TrazaEnVivo();
      const d = await crearDespliegue({ llm: proveedor, trace: traza, orquestador: { validador: new ContractValidator(directorioContratos()) } });
      return new SesionWeb(id, d, proveedor, traza, ahora);
    },
  });
  try {
    const sw = await reg.crear();
    const ahoraDelServidor = `${HOY}T12:00:00.000Z`;
    const entradas = catalogo();
    const ejemplos: Ejemplo[] = [];
    for (const p of PEDIDOS) {
      const entrada = entradas.find((e) => e.id === p.fraseId);
      const frase = entrada && buscarFrase(entrada.texto);
      if (!entrada || !frase) throw new Error(`Catalogo de ejemplos: no existe la frase ${p.fraseId}`);
      const lineas = await correr(sw, entrada.rol, { v: '1.0', type: 'user.input', message_id: `m_ej_${++n}`, text: entrada.texto });
      const pasos = [entrada.texto];
      let sobres = sobresDe(lineas);
      if (p.confirmando) {
        const tarjeta = sobres.find((s) => s['component'] === 'ConfirmationCard');
        const data = tarjeta?.['data'] as Obj | undefined;
        if (!tarjeta || !data) throw new Error(`Catalogo de ejemplos: ${p.fraseId} no devolvio una ConfirmationCard para confirmar`);
        const confirmar: Obj = {
          v: '1.1',
          type: 'ui.action',
          message_id: `m_ej_${++n}`,
          intent_id: tarjeta['intent_id'],
          action_id: 'confirmar',
          proposal_id: data['proposal_id'],
          confirmation: { confirmation_token: data['confirmation_token'], idempotency_key: `idk_catalogo_${n}` },
        };
        pasos.push('Confirmar la propuesta (acción de la tarjeta)');
        sobres = sobresDe(await correr(sw, entrada.rol, confirmar));
      }
      const sobre = sobres.find((s) => s['component'] === p.componente);
      if (!sobre) throw new Error(`Catalogo de ejemplos: ${p.fraseId} no produjo un ${p.componente}`);
      ejemplos.push({ componente: p.componente, fraseId: p.fraseId, frase: entrada.texto, rol: entrada.rol, pasos, sobre, ahoraDelServidor, origen: 'corrida' });
    }
    // El décimo componente sale de la ronda de un especialista (el de tesoreria), no de una frase: la corre el servidor, con el modelo guionado y sin red.
    const ronda = await sw.ejecutar(() => correrRondaDeLaSesion(sw, 'tesoreria'));
    if (ronda.estado !== 'recomendacion' || !ronda.recomendacion) throw new Error(`Catalogo de ejemplos: la ronda del especialista no produjo una Recommendation (estado ${ronda.estado})`);
    ejemplos.push({ componente: 'Recommendation', fraseId: 'ronda-tesoreria', frase: '', rol: '', pasos: [], sobre: ronda.recomendacion.sobre, ahoraDelServidor, origen: 'ronda' });
    return ejemplos;
  } finally {
    await reg.cerrarTodo();
  }
}
