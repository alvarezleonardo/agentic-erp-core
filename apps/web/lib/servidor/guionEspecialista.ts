import { llamada, ultimoResultado, type PasoGuion } from '@agentic-erp/llm';
import { ESPECIALISTA_TESORERIA, obtenerEspecialista, TOOL_RECOMENDACIONES_TESORERIA } from '@ejemplo/erp-sintetico';

type Obj = Record<string, unknown>;
type Texto = { consejo: string; motivo: string };

/**
 * Lo que el modelo guionado "redacta" por situacion. En la demo es texto fijo, escrito de antemano en el repo: el modelo no es real.
 * Cada texto son dos oraciones (consejo y motivo) y ninguno lleva digitos: el contrato de la Recommendation los rechaza en `consejo` y
 * `motivo` (las cifras las pone el servidor). Cubre las situaciones de las diez areas; gestion ademas emite codigos derivados de las
 * alertas del dia, y cualquier codigo sin texto propio usa `TEXTO_GENERICO`.
 */
export const TEXTOS_GUIONADOS: Readonly<Record<string, Texto>> = {
  // Tesoreria
  deposito_con_diferencia: {
    consejo: 'Conviene revisar con el banco por qué el depósito acreditado no coincide con lo que salió de la caja.',
    motivo: 'La caja y el extracto no cierran para ese día. La inflación se muestra como contexto, no como causa.',
  },
  deposito_sin_acreditar: {
    consejo: 'Conviene reclamar al banco el depósito que todavía no figura en el extracto.',
    motivo: 'El servidor no encuentra ese depósito en el extracto. La inflación se muestra como contexto.',
  },
  pesos_sin_uso: {
    consejo: 'Conviene darle un destino al saldo en pesos antes de que la inflación lo siga erosionando.',
    motivo: 'No hay obligaciones en pesos a la vista y el saldo quedó parado.',
  },
  pagos_sin_cobertura: {
    consejo: 'Conviene reforzar la cuenta de pagos antes de los próximos vencimientos.',
    motivo: 'El saldo, descontados los débitos pendientes, no cubre lo que vence en los próximos días.',
  },
  // Caja
  arqueo_con_diferencia: {
    consejo: 'Conviene revisar los movimientos de la caja de ese día antes de dar el arqueo por cerrado.',
    motivo: 'Lo contado en el arqueo no coincide con lo que el sistema esperaba encontrar.',
  },
  // Cobranzas (y las alertas equivalentes de gestión)
  cliente_excedido: {
    consejo: 'Conviene frenar nuevas ventas a crédito a este cliente hasta que regularice su saldo.',
    motivo: 'Su saldo pendiente superó el límite de crédito que tiene asignado.',
  },
  limite_excedido: {
    consejo: 'Conviene frenar nuevas ventas a crédito a este cliente hasta que regularice su saldo.',
    motivo: 'Su saldo pendiente superó el límite de crédito que tiene asignado.',
  },
  deuda_muy_vencida: {
    consejo: 'Conviene contactar al cliente para acordar un plan de pago de la deuda más antigua.',
    motivo: 'Tiene facturas vencidas hace mucho tiempo y cuanto más pasa, más difícil es cobrarlas.',
  },
  deuda_vieja: {
    consejo: 'Conviene contactar al cliente para acordar un plan de pago de la deuda más antigua.',
    motivo: 'Tiene facturas vencidas hace mucho tiempo y cuanto más pasa, más difícil es cobrarlas.',
  },
  // Pagos
  factura_duplicada: {
    consejo: 'Conviene confirmar con el proveedor cuál es la factura válida antes de pagar ninguna de las dos.',
    motivo: 'Hay dos facturas abiertas con el mismo número e importe, lo que suele ser una carga doble.',
  },
  pago_vencido: {
    consejo: 'Conviene regularizar el pago con el proveedor para evitar recargos y problemas de abastecimiento.',
    motivo: 'La factura ya pasó su fecha de vencimiento y sigue con saldo pendiente.',
  },
  facturas_vencidas: {
    consejo: 'Conviene ordenar los pagos vencidos empezando por los proveedores más críticos.',
    motivo: 'Hay facturas de proveedores que pasaron su vencimiento sin pagarse.',
  },
  vencimiento_proximo: {
    consejo: 'Conviene preparar el pago antes de la fecha de vencimiento para no caer en mora.',
    motivo: 'La factura vence muy pronto y todavía tiene saldo pendiente.',
  },
  // Facturación
  factura_sin_cobro: {
    consejo: 'Conviene reclamar el cobro de la factura emitida antes de que la deuda se enfríe.',
    motivo: 'La factura está vencida y no tiene ningún cobro registrado.',
  },
  // Compras
  reposicion_sin_orden: {
    consejo: 'Conviene preparar una orden de compra para reponer el artículo con la cantidad que sugiere el servidor.',
    motivo: 'El artículo está por debajo del mínimo y no hay ninguna orden pendiente que lo cubra.',
  },
  orden_demorada: {
    consejo: 'Conviene consultar al proveedor por la orden de compra que todavía no llegó.',
    motivo: 'La orden superó el plazo de entrega habitual de ese proveedor.',
  },
  // Stock
  sin_existencia: {
    consejo: 'Conviene reponer cuanto antes el artículo agotado para no perder ventas.',
    motivo: 'No queda existencia y cada día sin stock es una venta que no se concreta.',
  },
  cobertura_baja: {
    consejo: 'Conviene adelantar la reposición del artículo antes de que se agote.',
    motivo: 'Con la demanda diaria actual, la existencia alcanza solo para unos pocos días.',
  },
  stock_bajo_minimo: {
    consejo: 'Conviene revisar los artículos bajo el mínimo y programar su reposición.',
    motivo: 'La existencia de esos artículos es menor al mínimo configurado.',
  },
  // Precios
  precio_bajo_costo: {
    consejo: 'Conviene corregir el precio de la lista antes de seguir vendiendo a pérdida.',
    motivo: 'El precio vigente es menor que el costo del artículo.',
  },
  margen_bajo: {
    consejo: 'Conviene revisar el precio de la lista para recuperar el margen mínimo.',
    motivo: 'El margen quedó por debajo del mínimo configurado para esa lista.',
  },
  // Ventas
  caida_de_ventas: {
    consejo: 'Conviene mirar qué artículos explican la baja antes de decidir una acción comercial.',
    motivo: 'Lo vendido ese día quedó muy por debajo de lo habitual para ese día de la semana.',
  },
  pico_de_ventas: {
    consejo: 'Conviene verificar que el stock alcance para sostener ese ritmo de ventas.',
    motivo: 'Lo vendido ese día superó con holgura lo habitual para ese día de la semana.',
  },
};

/** Respaldo para un codigo de situacion sin texto propio (por ejemplo, un tipo de alerta nuevo en gestion). Tampoco lleva digitos. */
export const TEXTO_GENERICO: Texto = {
  consejo: 'Conviene revisar esta situación con el detalle que muestra la evidencia.',
  motivo: 'El servidor la detectó con sus reglas fijas y la memoria no la tiene silenciada.',
};

export const textoDeSituacion = (codigo: string): Texto => TEXTOS_GUIONADOS[codigo] ?? TEXTO_GENERICO;

/** Las situaciones que la ronda dejo permitir, leidas del contexto que el despliegue le pasa al agente. `undefined` si no se pueden leer. */
function permitidasDe(mensajes: readonly { role: string; text?: string }[]): string[] | undefined {
  for (const m of mensajes) {
    const f = m.role === 'user' && typeof m.text === 'string' ? /Situaciones que se pueden recomendar hoy: «?([a-z0-9_, ]+)»?\./.exec(m.text) : null;
    if (f?.[1]) return f[1].split(',').map((x) => x.trim());
  }
  return undefined;
}

/** Primera recomendacion de la lectura (en el orden que devolvio el servidor) cuya situacion esta permitida. */
function primeraPermitida(lectura: Obj, permitidas: string[] | undefined): Obj | undefined {
  const lista = Array.isArray(lectura['recomendaciones']) ? (lectura['recomendaciones'] as Obj[]) : [];
  return lista.find((r) => !permitidas || permitidas.includes(String(r['situacion'])));
}

const SIN_NOVEDADES = () => llamada('report_error', { codigo: 'SIN_NOVEDADES', mensaje: 'No hay nada que valga la pena recomendar hoy.' });

/**
 * Guion de una ronda del especialista de tesoreria en la demo (determinista, sin red): lee las situaciones del servidor, consulta la
 * inflacion (valor fijo del repo), y muestra la primera situacion permitida con la inflacion como evidencia adicional. Si el modelo
 * real esta activo en local, este guion no se usa.
 */
export function guionRondaTesoreria(): PasoGuion[] {
  return [
    llamada(TOOL_RECOMENDACIONES_TESORERIA, {}),
    llamada('consultar_indicador', { indicador: 'inflacion_mensual' }),
    (req) => {
      const lectura = ultimoResultado(req, TOOL_RECOMENDACIONES_TESORERIA);
      const inflacion = ultimoResultado(req, 'consultar_indicador');
      const rec = primeraPermitida(lectura, permitidasDe(req.messages as { role: string; text?: string }[]));
      if (!rec) return SIN_NOVEDADES();
      return llamada('render_ui', {
        component: 'Recommendation',
        proposal_id: lectura['source_id'],
        data: { recomendacion_id: rec['recomendacion_id'], fuentes_adicionales: [inflacion['source_id']], ...textoDeSituacion(String(rec['situacion'])) },
      });
    },
  ];
}

/**
 * Guion generico de la ronda de CUALQUIER especialista del catalogo: llama a su herramienta de deteccion, elige la primera situacion
 * permitida en el orden que devolvio el servidor y la muestra con `Recommendation`, con el texto guionado de su codigo (o el generico).
 */
export function guionRondaGenerica(herramientaDeteccion: string): PasoGuion[] {
  return [
    llamada(herramientaDeteccion, {}),
    (req) => {
      const lectura = ultimoResultado(req, herramientaDeteccion);
      const rec = primeraPermitida(lectura, permitidasDe(req.messages as { role: string; text?: string }[]));
      if (!rec) return SIN_NOVEDADES();
      return llamada('render_ui', {
        component: 'Recommendation',
        proposal_id: lectura['source_id'],
        data: { recomendacion_id: rec['recomendacion_id'], ...textoDeSituacion(String(rec['situacion'])) },
      });
    },
  ];
}

/** El guion de la ronda de un especialista del catalogo: el de tesoreria conserva el suyo (con la inflacion); el resto, el generico. */
export function guionRonda(nombre: string): PasoGuion[] {
  const esp = obtenerEspecialista(nombre);
  return esp.nombre === ESPECIALISTA_TESORERIA ? guionRondaTesoreria() : guionRondaGenerica(esp.herramientaDeteccion);
}
