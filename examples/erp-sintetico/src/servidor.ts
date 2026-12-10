import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { MAX_MOTIVO, type ContextoSesion, type Obj, type ToolMcp } from '@agentic-erp/mcp-contract';
import { ErpSintetico, ErrorErp, type OpcionesErp } from './erp.js';

const CONTEXTO = {
  type: 'object',
  required: ['tenant', 'usuario', 'rol'],
  additionalProperties: false,
  properties: {
    tenant: { type: 'string', minLength: 1 },
    usuario: { type: 'string', minLength: 1 },
    rol: { type: 'string', minLength: 1 },
    sucursal: { type: 'string' },
    origen: { enum: ['humano', 'agente'] },
  },
} as const;

const FECHA = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'Fecha AAAA-MM-DD.' } as const;

const entrada = (props: Obj, required: string[] = []): Obj => ({ type: 'object', properties: { contexto: CONTEXTO, ...props }, required: ['contexto', ...required], additionalProperties: false });

/** Pide el motivo de un step-up a la persona por otra vía (elicitation). Devuelve el texto o `undefined`. */
type PedirMotivo = (tool: string) => Promise<string | undefined>;

interface DefTool {
  nombre: string;
  descripcion: string;
  esquema: Obj;
  manejar: (a: Obj, ctx: ContextoSesion, erp: ErpSintetico, pedirMotivo?: PedirMotivo) => Obj | Promise<Obj>;
}

const confirmarEsquema = (): Obj =>
  entrada(
    {
      proposal_id: { type: 'string', description: 'Id de la propuesta a confirmar.' },
      confirmation_token: { type: 'string', minLength: 16 },
      idempotency_key: { type: 'string', minLength: 8, maxLength: 128 },
      autorizacion: {
        type: 'object',
        additionalProperties: false,
        description: 'Step-up: usuario y credencial de un supervisor y/o el motivo, según lo que pida la propuesta.',
        properties: { usuario: { type: 'string' }, pin: { type: 'string' }, motivo: { type: 'string', maxLength: 200 } },
      },
    },
    ['proposal_id', 'confirmation_token', 'idempotency_key'],
  );

/** El catálogo de tools del ERP sintético. Cumple el contrato de @agentic-erp/mcp-contract (se verifica en las pruebas). */
export const TOOLS: DefTool[] = [
  // ---- contrato: métricas, series, anomalías, eventos
  { nombre: 'listar_metricas', descripcion: 'Lista las métricas de negocio disponibles (ventas, unidades, margen, compras, faltante de caja) con su definición.', esquema: entrada({}), manejar: (_a, _c, erp) => erp.listarMetricas() },
  {
    nombre: 'consultar_metrica',
    descripcion: 'Calcula una o más métricas de negocio para un período, con la comparación contra el período anterior de igual duración. Devuelve indicadores listos para mostrar.',
    esquema: entrada({ metricas: { type: 'array', minItems: 1, items: { type: 'string' }, description: 'Ids de listar_metricas.' }, desde: FECHA, hasta: FECHA, comparar_con_anterior: { type: 'boolean' } }, ['metricas', 'desde', 'hasta']),
    manejar: (a, _c, erp) => ({ ...erp.consultarMetrica(a['metricas'], a['desde'], a['hasta'], a['comparar_con_anterior']) }),
  },
  {
    nombre: 'serie_metrica',
    descripcion: 'Serie temporal de una métrica por día o por semana, para graficar su evolución.',
    esquema: entrada({ metrica: { type: 'string' }, desde: FECHA, hasta: FECHA, granularidad: { enum: ['dia', 'semana'] } }, ['metrica', 'desde', 'hasta']),
    manejar: (a, _c, erp) => ({ ...erp.serieMetrica(a['metrica'], a['desde'], a['hasta'], a['granularidad']) }),
  },
  {
    nombre: 'detectar_anomalias',
    descripcion: 'Detecta comportamientos fuera de lo normal en un período: caídas o picos de ventas contra los mismos días de las semanas anteriores y diferencias en los arqueos de caja. Cada hallazgo explica por qué se marcó.',
    esquema: entrada({ desde: FECHA, hasta: FECHA }, ['desde', 'hasta']),
    manejar: (a, _c, erp) => ({ ...erp.detectarAnomalias(a['desde'], a['hasta']) }),
  },
  {
    nombre: 'consumir_eventos',
    descripcion: 'Lee los eventos de negocio posteriores a un cursor. Sin desde_secuencia no devuelve eventos: informa la posición actual.',
    esquema: entrada({ desde_secuencia: { type: 'integer', minimum: 0 }, tipos: { type: 'array', items: { type: 'string' } }, limite: { type: 'integer', minimum: 1, maximum: 500 } }),
    manejar: (a, _c, erp) => ({ ...erp.consumirEventos(a['desde_secuencia'], a['tipos'], a['limite']) }),
  },
  // ---- ventas
  {
    nombre: 'resumen_ventas',
    descripcion: 'Ventas de un período agrupadas por día, artículo, categoría o canal (tienda u online), con unidades, ingresos y margen.',
    esquema: entrada({ desde: FECHA, hasta: FECHA, agrupar_por: { enum: ['dia', 'articulo', 'categoria', 'canal'] } }, ['desde', 'hasta']),
    manejar: (a, _c, erp) => ({ ...erp.resumenVentas(a['desde'], a['hasta'], a['agrupar_por']) }),
  },
  {
    nombre: 'ranking_productos',
    descripcion: 'Ranking de artículos más vendidos en un período, ordenado por ingresos, unidades o margen.',
    esquema: entrada({ desde: FECHA, hasta: FECHA, orden: { enum: ['ingresos', 'unidades', 'margen'] }, limite: { type: 'integer', minimum: 1, maximum: 50 } }, ['desde', 'hasta']),
    manejar: (a, _c, erp) => ({ ...erp.rankingProductos(a['desde'], a['hasta'], a['orden'], a['limite']) }),
  },
  {
    nombre: 'sugerir_recomendaciones_ventas',
    descripcion:
      'Situaciones de ventas que merecen un consejo, detectadas con reglas del servidor: los días recientes cuyas ventas cayeron muy por debajo de lo habitual para ese día de la semana. Cada una trae su código, su prioridad, su evidencia con origen y fecha y la etiqueta de la lectura que ayuda a mirarla. Devuelve una lista vacía si no hay nada que avisar. Solo lectura: no hace ninguna operación.',
    esquema: entrada({}),
    manejar: (_a, _c, erp) => ({ ...erp.sugerirRecomendacionesVentas() }),
  },
  // ---- stock
  {
    nombre: 'buscar_articulos',
    descripcion: 'Busca artículos por nombre o categoría. Devuelve los códigos (articulo_id) con su stock. Usala antes de cualquier operación sobre un artículo.',
    esquema: entrada({ texto: { type: 'string', minLength: 2, description: 'Parte del nombre o la categoría.' } }, ['texto']),
    manejar: (a, _c, erp) => ({ ...erp.buscarArticulos(a['texto']) }),
  },
  {
    nombre: 'listar_stock',
    descripcion: 'Stock actual de todos los artículos, o solo los que están bajo el mínimo.',
    esquema: entrada({ solo_bajo_minimo: { type: 'boolean' } }),
    manejar: (a, _c, erp) => ({ ...erp.listarStock(a['solo_bajo_minimo']) }),
  },
  {
    nombre: 'obtener_articulo',
    descripcion: 'Ficha de un artículo: precio, costo, existencia, mínimo y proveedor.',
    esquema: entrada({ articulo_id: { type: 'string' } }, ['articulo_id']),
    manejar: (a, _c, erp) => ({ ...erp.obtenerArticulo(a['articulo_id']) }),
  },
  {
    nombre: 'sugerir_recomendaciones_stock',
    descripcion:
      'Situaciones de stock que merecen un consejo, detectadas con reglas del servidor: artículos sin existencia y artículos cuya existencia cubre muy pocos días de demanda. Cada una trae su código, su prioridad, su evidencia con origen y fecha y la etiqueta de la acción. Devuelve una lista vacía si no hay nada que avisar. Solo lectura: no hace ninguna operación.',
    esquema: entrada({}),
    manejar: (_a, _c, erp) => ({ ...erp.sugerirRecomendacionesStock() }),
  },
  {
    nombre: 'preparar_ajuste_stock',
    descripcion: 'Prepara el ajuste de la existencia de un artículo (conteo físico, rotura, hallazgo). No cambia nada hasta que la persona confirma. Indicá existencia_nueva o variacion, y el motivo.',
    esquema: entrada({ articulo_id: { type: 'string' }, existencia_nueva: { type: 'integer', minimum: 0 }, variacion: { type: 'integer' }, motivo: { type: 'string', minLength: 3, maxLength: 120 } }, ['articulo_id', 'motivo']),
    manejar: (a, c, erp) => ({ ...erp.prepararAjusteStock(a, c) }),
  },
  { nombre: 'confirmar_ajuste_stock', descripcion: 'Confirma un ajuste de stock preparado. Lo llama el orquestador tras el toque de la persona.', esquema: confirmarEsquema(), manejar: async (a, c, erp, pm) => ({ ...(await erp.confirmar('ajuste_stock', a, c, pm)) }) },
  // ---- compras
  { nombre: 'listar_proveedores', descripcion: 'Proveedores con su plazo de entrega y cantidad de artículos que proveen.', esquema: entrada({}), manejar: (_a, _c, erp) => ({ ...erp.listarProveedores() }) },
  {
    nombre: 'listar_ordenes_compra',
    descripcion: 'Órdenes de compra, opcionalmente filtradas por estado (pendiente o recibida), con su total.',
    esquema: entrada({ estado: { enum: ['pendiente', 'recibida'] } }),
    manejar: (a, _c, erp) => ({ ...erp.listarOrdenesCompra(a['estado']) }),
  },
  {
    nombre: 'sugerir_compra',
    descripcion: 'Qué comprar: los artículos bajo el mínimo con la cantidad sugerida y su costo estimado, opcionalmente de un solo proveedor.',
    esquema: entrada({ proveedor_id: { type: 'string' } }),
    manejar: (a, _c, erp) => ({ ...erp.sugerirCompra(a['proveedor_id']) }),
  },
  {
    nombre: 'sugerir_recomendaciones_compras',
    descripcion:
      'Situaciones de compras que merecen un consejo, detectadas con reglas del servidor: artículos bajo el mínimo sin orden de compra pendiente (con la cantidad y el proveedor que calcula el servidor) y órdenes pendientes que superaron el plazo de entrega de su proveedor. Cada una trae su código, su prioridad, su evidencia con origen y fecha y la etiqueta de la acción. Devuelve una lista vacía si no hay nada que avisar. Solo lectura: no hace ninguna operación.',
    esquema: entrada({}),
    manejar: (_a, _c, erp) => ({ ...erp.sugerirRecomendacionesCompras() }),
  },
  {
    nombre: 'preparar_orden_compra',
    descripcion: 'Prepara una orden de compra a UN proveedor con sus líneas (articulo_id y cantidad). El servidor calcula los precios y el total. No se emite hasta que la persona confirma.',
    esquema: entrada(
      { proveedor_id: { type: 'string' }, items: { type: 'array', minItems: 1, maxItems: 30, items: { type: 'object', required: ['articulo_id', 'cantidad'], additionalProperties: false, properties: { articulo_id: { type: 'string' }, cantidad: { type: ['integer', 'string'] } } } } },
      ['proveedor_id', 'items'],
    ),
    manejar: (a, c, erp) => ({ ...erp.prepararOrdenCompra(a, c) }),
  },
  { nombre: 'confirmar_orden_compra', descripcion: 'Confirma una orden de compra preparada. Lo llama el orquestador tras el toque de la persona.', esquema: confirmarEsquema(), manejar: async (a, c, erp, pm) => ({ ...(await erp.confirmar('orden_compra', a, c, pm)) }) },
  // ---- caja
  {
    nombre: 'estado_caja',
    descripcion: 'Estado de la caja de un día (por defecto hoy): apertura, ingresos, egresos, saldo esperado y, si hubo arqueo, lo contado y la diferencia.',
    esquema: entrada({ fecha: FECHA }),
    manejar: (a, _c, erp) => ({ ...erp.estadoCaja(a['fecha']) }),
  },
  {
    nombre: 'listar_movimientos_caja',
    descripcion: 'Movimientos de caja de un día (por defecto hoy).',
    esquema: entrada({ fecha: FECHA }),
    manejar: (a, _c, erp) => ({ ...erp.listarMovimientosCaja(a['fecha']) }),
  },
  {
    nombre: 'listar_arqueos',
    descripcion: 'Arqueos de caja de un período con lo esperado, lo contado y la diferencia.',
    esquema: entrada({ desde: FECHA, hasta: FECHA }, ['desde', 'hasta']),
    manejar: (a, _c, erp) => ({ ...erp.listarArqueos(a['desde'], a['hasta']) }),
  },
  {
    nombre: 'sugerir_recomendaciones_caja',
    descripcion:
      'Situaciones de caja que merecen un consejo, detectadas con reglas del servidor: los arqueos recientes que cerraron con faltante o sobrante. Cada una trae su código, su prioridad, su evidencia con origen y fecha y la etiqueta de la lectura que ayuda a mirarla. Devuelve una lista vacía si no hay nada que avisar. Solo lectura: no hace ninguna operación.',
    esquema: entrada({}),
    manejar: (_a, _c, erp) => ({ ...erp.sugerirRecomendacionesCaja() }),
  },
  {
    nombre: 'preparar_movimiento_caja',
    descripcion: 'Prepara un ingreso o un egreso de caja de hoy con su concepto e importe. Los egresos grandes necesitan autorización de un supervisor al confirmar. No se registra hasta que la persona confirma.',
    esquema: entrada({ tipo: { enum: ['ingreso', 'egreso'] }, concepto: { type: 'string', minLength: 3, maxLength: 80 }, importe: { type: ['string', 'number'], description: 'Importe tal como lo dijo la persona, sin símbolo de moneda.' } }, ['tipo', 'concepto', 'importe']),
    manejar: (a, c, erp) => ({ ...erp.prepararMovimientoCaja(a, c) }),
  },
  { nombre: 'confirmar_movimiento_caja', descripcion: 'Confirma un movimiento de caja preparado. Lo llama el orquestador tras el toque de la persona.', esquema: confirmarEsquema(), manejar: async (a, c, erp, pm) => ({ ...(await erp.confirmar('movimiento_caja', a, c, pm)) }) },
  // ---- facturación
  {
    nombre: 'buscar_clientes',
    descripcion: 'Busca clientes por nombre. Devuelve los códigos (cliente_id) con su condición de pago, límite de crédito y saldo pendiente. Usala antes de filtrar facturas por cliente.',
    esquema: entrada({ texto: { type: 'string', minLength: 2, description: 'Parte del nombre del cliente.' } }, ['texto']),
    manejar: (a, _c, erp) => ({ ...erp.buscarClientes(a['texto']) }),
  },
  {
    nombre: 'listar_facturas',
    descripcion: 'Facturas de venta, filtradas por cliente, período (fecha de emisión) y estado. Con solo_con_saldo trae únicamente las que tienen saldo pendiente. Devuelve importe y saldo de cada una.',
    esquema: entrada({ cliente_id: { type: 'string' }, desde: FECHA, hasta: FECHA, estado: { enum: ['emitida', 'anulada', 'parcialmente_cobrada', 'cobrada'] }, solo_con_saldo: { type: 'boolean' } }),
    manejar: (a, _c, erp) => ({ ...erp.listarFacturas(a) }),
  },
  {
    nombre: 'obtener_factura',
    descripcion: 'Detalle de una factura: cliente, fechas, importe, cobrado, notas de crédito, saldo pendiente y estado. Se la puede pedir por factura_id o por número (por ejemplo 0001-00001234). Devuelve también el factura_id.',
    esquema: entrada({ factura_id: { type: 'string' }, numero: { type: 'string', description: 'Número del comprobante, por ejemplo 0001-00001234.' } }),
    manejar: (a, _c, erp) => ({ ...erp.obtenerFactura(a) }),
  },
  {
    nombre: 'resumen_facturacion',
    descripcion: 'Total facturado en un período. Sin agrupar_por devuelve indicadores (facturado, notas de crédito, neto, comprobantes y saldo pendiente) con la comparación contra el período anterior; con agrupar_por devuelve una tabla por mes, cliente o tipo de comprobante (A o B).',
    esquema: entrada({ desde: FECHA, hasta: FECHA, agrupar_por: { enum: ['mes', 'cliente', 'tipo'] } }, ['desde', 'hasta']),
    manejar: (a, _c, erp) => ({ ...erp.resumenFacturacion(a['desde'], a['hasta'], a['agrupar_por']) }),
  },
  {
    nombre: 'preparar_nota_credito',
    descripcion: 'Prepara una nota de crédito sobre una factura, total (el saldo de la factura) o parcial (con importe). El motivo es obligatorio. El servidor calcula el importe y rechaza facturas anuladas o cobradas por completo. Las notas grandes necesitan la confirmación de un supervisor. No se emite hasta que la persona confirma.',
    esquema: entrada({ factura_id: { type: 'string' }, motivo: { type: 'string', minLength: 3, maxLength: 120 }, importe: { type: ['string', 'number'], description: 'Solo para una nota parcial: el importe tal como lo dijo la persona, sin símbolo de moneda. Sin importe, la nota es por el saldo completo.' } }, ['factura_id', 'motivo']),
    manejar: (a, c, erp) => ({ ...erp.prepararNotaCredito(a, c) }),
  },
  { nombre: 'confirmar_nota_credito', descripcion: 'Confirma una nota de crédito preparada. Lo llama el orquestador tras el toque de la persona.', esquema: confirmarEsquema(), manejar: async (a, c, erp, pm) => ({ ...(await erp.confirmar('nota_credito', a, c, pm)) }) },
  {
    nombre: 'sugerir_recomendaciones_facturacion',
    descripcion:
      'Situaciones de facturación que merecen un consejo, detectadas con reglas del servidor: facturas emitidas, vencidas y sin ningún cobro aplicado, las más atrasadas primero. Cada una trae su código, su prioridad, su evidencia con origen y fecha y la etiqueta de la acción. Devuelve una lista vacía si no hay nada que avisar. Solo lectura: no hace ninguna operación.',
    esquema: entrada({}),
    manejar: (_a, _c, erp) => ({ ...erp.sugerirRecomendacionesFacturacion() }),
  },
  // ---- clientes y cobranzas
  {
    nombre: 'estado_cuenta_cliente',
    descripcion: 'Estado de cuenta de un cliente: saldo pendiente, vencido y a vencer, límite de crédito y crédito disponible, y cada factura con saldo. Pide el cliente_id que devuelve buscar_clientes.',
    esquema: entrada({ cliente_id: { type: 'string' } }, ['cliente_id']),
    manejar: (a, _c, erp) => ({ ...erp.estadoCuentaCliente(a) }),
  },
  {
    nombre: 'listar_deudores',
    descripcion: 'Clientes con saldo vencido, con su deuda repartida por antigüedad de la factura desde su emisión (0-30, 31-60, 61-90 y más de 90 días). Con antiguedad_minima cuenta solo las facturas vencidas de más de esos días. Se ordena por saldo vencido (por defecto), antigüedad o nombre.',
    esquema: entrada({ antiguedad_minima: { type: 'integer', minimum: 0, description: 'Días de antigüedad desde la emisión; trae solo la deuda vencida de más de esos días.' }, orden: { enum: ['saldo_vencido', 'antiguedad', 'nombre'] }, limite: { type: 'integer', minimum: 1, maximum: 50 } }),
    manejar: (a, _c, erp) => ({ ...erp.listarDeudores(a) }),
  },
  {
    nombre: 'listar_cobranzas',
    descripcion: 'Cobros registrados, filtrados por cliente y período, con medio, importe y cantidad de facturas imputadas.',
    esquema: entrada({ cliente_id: { type: 'string' }, desde: FECHA, hasta: FECHA }),
    manejar: (a, _c, erp) => ({ ...erp.listarCobranzas(a) }),
  },
  {
    nombre: 'preparar_cobranza',
    descripcion: 'Prepara el cobro de un cliente con su medio (efectivo, transferencia o cheque) e importe. El servidor lo reparte entre las facturas con saldo, de la más vieja a la más nueva, y calcula lo que queda; rechaza importes mayores a la deuda. Si es en efectivo, al confirmar también ingresa a la caja. Los cobros grandes necesitan la confirmación de un supervisor. No se registra hasta que la persona confirma.',
    esquema: entrada({ cliente_id: { type: 'string' }, medio: { enum: ['efectivo', 'transferencia', 'cheque'] }, importe: { type: ['string', 'number'], description: 'Importe tal como lo dijo la persona, sin símbolo de moneda.' } }, ['cliente_id', 'medio', 'importe']),
    manejar: (a, c, erp) => ({ ...erp.prepararCobranza(a, c) }),
  },
  { nombre: 'confirmar_cobranza', descripcion: 'Confirma una cobranza preparada. Lo llama el orquestador tras el toque de la persona.', esquema: confirmarEsquema(), manejar: async (a, c, erp, pm) => ({ ...(await erp.confirmar('cobranza', a, c, pm)) }) },
  {
    nombre: 'sugerir_recomendaciones_cobranzas',
    descripcion:
      'Situaciones de cobranzas que merecen un consejo, detectadas con reglas del servidor: clientes que superaron su límite de crédito y clientes con deuda vencida de más de 60 días. Cada una trae su código, su prioridad, su evidencia con origen y fecha y la etiqueta de la acción. Devuelve una lista vacía si no hay nada que avisar. Solo lectura: no hace ninguna operación.',
    esquema: entrada({}),
    manejar: (_a, _c, erp) => ({ ...erp.sugerirRecomendacionesCobranzas() }),
  },
  // ---- pagos a proveedores
  {
    nombre: 'buscar_proveedores',
    descripcion: 'Busca proveedores por nombre. Devuelve los códigos (proveedor_id) con su plazo y lo que se les debe. Usala antes de cualquier consulta o pago a un proveedor: si coinciden varios, hay que preguntar cuál.',
    esquema: entrada({ texto: { type: 'string', minLength: 2, description: 'Parte del nombre del proveedor.' } }, ['texto']),
    manejar: (a, _c, erp) => ({ ...erp.buscarProveedores(a['texto']) }),
  },
  {
    nombre: 'listar_cuentas_a_pagar',
    descripcion: 'Facturas de proveedores con saldo pendiente, ordenadas por vencimiento, con importe, pagado y saldo de cada una. Se filtra por proveedor, solo las vencidas o las que vencen dentro de N días.',
    esquema: entrada({ proveedor_id: { type: 'string' }, solo_vencidas: { type: 'boolean' }, vence_en_dias: { type: 'integer', minimum: 0, maximum: 365, description: 'Solo las que vencen entre hoy y hoy más estos días.' }, limite: { type: 'integer', minimum: 1, maximum: 50 } }),
    manejar: (a, _c, erp) => ({ ...erp.listarCuentasAPagar(a) }),
  },
  {
    nombre: 'estado_cuenta_proveedor',
    descripcion: 'Estado de cuenta de un proveedor: saldo a pagar, vencido, lo que vence esta semana y después, pagos a la espera del débito bancario y cada factura con saldo. Pide el proveedor_id que devuelve buscar_proveedores.',
    esquema: entrada({ proveedor_id: { type: 'string' } }, ['proveedor_id']),
    manejar: (a, _c, erp) => ({ ...erp.estadoCuentaProveedor(a) }),
  },
  {
    nombre: 'vencimientos_proximos',
    descripcion: 'Agenda de pagos: facturas de proveedores que vencen entre hoy y los próximos N días (7 por defecto), con el total y lo que ya está vencido. Opcionalmente de un solo proveedor.',
    esquema: entrada({ dias: { type: 'integer', minimum: 0, maximum: 90 }, proveedor_id: { type: 'string' } }),
    manejar: (a, _c, erp) => ({ ...erp.vencimientosProximos(a) }),
  },
  {
    nombre: 'listar_pagos_proveedor',
    descripcion: 'Pagos a proveedores registrados, filtrados por proveedor y período, con medio, importe y si la transferencia sigue pendiente de débito bancario.',
    esquema: entrada({ proveedor_id: { type: 'string' }, desde: FECHA, hasta: FECHA }),
    manejar: (a, _c, erp) => ({ ...erp.listarPagosProveedor(a) }),
  },
  {
    nombre: 'preparar_pago_proveedor',
    descripcion: 'Prepara el pago a UN proveedor con su medio (efectivo o transferencia). Se indica el importe, o las facturas (facturas), o el alcance (vencidas, vencen_esta_semana); con facturas o alcance y sin importe se paga el saldo completo de ese conjunto. El servidor lo reparte de la factura que vence primero a la que vence último, calcula lo que queda y rechaza importes mayores a la deuda. En efectivo, al confirmar también sale de la caja; una transferencia queda pendiente de débito bancario. Los pagos grandes necesitan la confirmación de un supervisor y los más grandes también un motivo. No se registra hasta que la persona confirma.',
    esquema: entrada(
      {
        proveedor_id: { type: 'string' },
        medio: { enum: ['efectivo', 'transferencia'] },
        importe: { type: ['string', 'number'], description: 'Importe tal como lo dijo la persona, sin símbolo de moneda. Sin importe se paga el saldo completo de las facturas o el alcance.' },
        facturas: { type: 'array', minItems: 1, maxItems: 30, items: { type: 'string' }, description: 'Códigos (factura_id) o números de las facturas a pagar.' },
        alcance: { enum: ['vencidas', 'vencen_esta_semana'] },
      },
      ['proveedor_id', 'medio'],
    ),
    manejar: (a, c, erp) => ({ ...erp.prepararPagoProveedor(a, c) }),
  },
  { nombre: 'confirmar_pago_proveedor', descripcion: 'Confirma un pago a proveedor preparado. Lo llama el orquestador tras el toque de la persona.', esquema: confirmarEsquema(), manejar: async (a, c, erp, pm) => ({ ...(await erp.confirmar('pago_proveedor', a, c, pm)) }) },
  {
    nombre: 'sugerir_recomendaciones_pagos',
    descripcion:
      'Situaciones de pagos a proveedores que merecen un consejo, detectadas con reglas del servidor: facturas de proveedor cargadas más de una vez y facturas vencidas con saldo por pagar. Cada una trae su código, su prioridad, su evidencia con origen y fecha y la etiqueta de la acción. Devuelve una lista vacía si no hay nada que avisar. Solo lectura: no hace ninguna operación.',
    esquema: entrada({}),
    manejar: (_a, _c, erp) => ({ ...erp.sugerirRecomendacionesPagos() }),
  },
  // ---- tesorería y bancos
  {
    nombre: 'listar_cuentas_bancarias',
    descripcion: 'Cuentas bancarias propias con su moneda y su saldo actual. Devuelve los códigos (cuenta_id) que piden las demás tools de tesorería. Las cuentas en monedas distintas no se suman.',
    esquema: entrada({}),
    manejar: (_a, _c, erp) => ({ ...erp.listarCuentasBancarias() }),
  },
  {
    nombre: 'listar_movimientos_bancarios',
    descripcion: 'Movimientos del extracto bancario, filtrados por cuenta, período y tipo, del más reciente al más viejo. Cada importe va con signo (crédito positivo, débito negativo) y en la moneda de su cuenta.',
    esquema: entrada({
      cuenta_id: { type: 'string' },
      desde: FECHA,
      hasta: FECHA,
      tipo: { enum: ['deposito_caja', 'acreditacion_cliente', 'debito_proveedor', 'comision', 'impuesto', 'transferencia_interna'] },
      limite: { type: 'integer', minimum: 1, maximum: 200 },
    }),
    manejar: (a, _c, erp) => ({ ...erp.listarMovimientosBancarios(a) }),
  },
  {
    nombre: 'conciliar_depositos',
    descripcion: 'Concilia los egresos «Depósito bancario» de la caja de un período contra los créditos del banco. Devuelve los depósitos con diferencia (el banco acreditó otro importe) y los pendientes (todavía sin acreditar), con totales en el título; con incluir_conciliados también lista los que coinciden.',
    esquema: entrada({ desde: FECHA, hasta: FECHA, incluir_conciliados: { type: 'boolean' } }, ['desde', 'hasta']),
    manejar: (a, _c, erp) => ({ ...erp.conciliarDepositos(a) }),
  },
  {
    nombre: 'posicion_tesoreria',
    descripcion: 'Posición de tesorería de hoy: caja, saldo de los bancos por moneda, pagos a proveedores pendientes de débito, lo que vence a proveedores en los próximos 7 días y lo disponible antes y después de esos vencimientos. Todo calculado por el servidor.',
    esquema: entrada({}),
    manejar: (_a, _c, erp) => ({ ...erp.posicionTesoreria() }),
  },
  {
    nombre: 'sugerir_recomendaciones_tesoreria',
    descripcion:
      'Situaciones de tesorería que merecen un consejo, detectadas con reglas del servidor: la cuenta de pagos que no cubre lo vencido y lo de la semana, depósitos de caja acreditados con diferencia o sin acreditar, y saldo en pesos sin obligaciones. Cada una trae su código, su prioridad, su evidencia con origen y fecha y, si hay algo para hacer, la etiqueta de la acción. Devuelve una lista vacía si no hay nada que avisar. Solo lectura: no hace ninguna operación.',
    esquema: entrada({}),
    manejar: (_a, _c, erp) => ({ ...erp.sugerirRecomendacionesTesoreria() }),
  },
  {
    nombre: 'preparar_transferencia_interna',
    descripcion: 'Prepara una transferencia entre dos cuentas bancarias propias (cuenta_origen_id y cuenta_destino_id de listar_cuentas_bancarias) con su importe. El servidor rechaza cuentas de monedas distintas, la misma cuenta de los dos lados y un importe mayor al saldo de origen, y calcula los saldos que quedan. Las transferencias grandes necesitan la confirmación de un supervisor. No se registra hasta que la persona confirma.',
    esquema: entrada(
      {
        cuenta_origen_id: { type: 'string' },
        cuenta_destino_id: { type: 'string' },
        importe: { type: ['string', 'number'], description: 'Importe tal como lo dijo la persona, sin símbolo de moneda.' },
      },
      ['cuenta_origen_id', 'cuenta_destino_id', 'importe'],
    ),
    manejar: (a, c, erp) => ({ ...erp.prepararTransferenciaInterna(a, c) }),
  },
  { nombre: 'confirmar_transferencia_interna', descripcion: 'Confirma una transferencia interna preparada. Lo llama el orquestador tras el toque de la persona.', esquema: confirmarEsquema(), manejar: async (a, c, erp, pm) => ({ ...(await erp.confirmar('transferencia_interna', a, c, pm)) }) },
  // ---- precios y listas
  {
    nombre: 'listar_precios',
    descripcion: 'Precios vigentes por lista (Minorista, Mayorista, Distribuidores), categoría o artículo, con el costo y el margen % calculados por el servidor. Sin lista, trae todas. La lista se indica por nombre o código.',
    esquema: entrada({ lista: { type: 'string' }, categoria: { type: 'string' }, articulo_id: { type: 'string' } }),
    manejar: (a, _c, erp) => ({ ...erp.listarPrecios(a) }),
  },
  {
    nombre: 'historial_precios',
    descripcion: 'Historial de cambios de precio de un artículo (antes, después, variación, quién y por qué), del más reciente al más viejo. Con lista, solo esa lista. El artículo se busca antes con buscar_articulos.',
    esquema: entrada({ articulo_id: { type: 'string' }, lista: { type: 'string' }, limite: { type: 'integer', minimum: 1, maximum: 200 } }, ['articulo_id']),
    manejar: (a, _c, erp) => ({ ...erp.historialPrecios(a) }),
  },
  {
    nombre: 'articulos_margen_bajo',
    descripcion: 'Artículos cuyo margen (precio menos costo, sobre el precio) en alguna lista está por debajo de un mínimo, del peor al mejor; incluye los que están bajo el costo. Sin margen_minimo_pct usa el mínimo configurado del ERP.',
    esquema: entrada({ margen_minimo_pct: { type: ['string', 'number'], description: 'Margen mínimo en porcentaje, por ejemplo 15.' }, lista: { type: 'string' } }),
    manejar: (a, _c, erp) => ({ ...erp.articulosMargenBajo(a) }),
  },
  {
    nombre: 'sugerir_recomendaciones_precios',
    descripcion:
      'Situaciones de precios que merecen un consejo, detectadas con reglas del servidor: precios de lista por debajo del costo y márgenes por debajo del mínimo configurado. Cada una trae su código, su prioridad, su evidencia con origen y fecha y la etiqueta de la acción. No propone ningún precio nuevo. Devuelve una lista vacía si no hay nada que avisar. Solo lectura: no hace ninguna operación.',
    esquema: entrada({}),
    manejar: (_a, _c, erp) => ({ ...erp.sugerirRecomendacionesPrecios() }),
  },
  {
    nombre: 'preparar_cambio_precio',
    descripcion: 'Prepara el cambio de precio de uno o varios artículos en una lista (articulo_ids o toda una categoria). modo precio: valor es el precio nuevo; porcentaje: valor es el porcentaje (8 sube 8 %, -5 baja 5 %); margen: alinea el precio al margen valor % sobre el costo. El servidor calcula los precios nuevos (redondeo a 5 centavos), rechaza precios en cero o negativos, advierte si algún artículo queda bajo el costo y calcula el margen resultante. Los cambios de más del umbral de variación, los masivos y los que dejan un precio bajo el costo necesitan la confirmación de un supervisor (y el motivo en el último caso). No se registra hasta que la persona confirma.',
    esquema: entrada(
      {
        lista: { type: 'string', description: 'Nombre o código de la lista.' },
        modo: { enum: ['precio', 'porcentaje', 'margen'] },
        valor: { type: ['string', 'number'], description: 'Precio nuevo, porcentaje o margen, tal como lo dijo la persona, sin símbolos.' },
        articulo_ids: { type: 'array', minItems: 1, maxItems: 100, items: { type: 'string' } },
        categoria: { type: 'string' },
        motivo: { type: 'string', minLength: 3, maxLength: 200 },
      },
      ['lista', 'modo', 'valor'],
    ),
    manejar: (a, c, erp) => ({ ...erp.prepararCambioPrecio(a, c) }),
  },
  { nombre: 'confirmar_cambio_precio', descripcion: 'Confirma un cambio de precios preparado. Lo llama el orquestador tras el toque de la persona.', esquema: confirmarEsquema(), manejar: async (a, c, erp, pm) => ({ ...(await erp.confirmar('cambio_precio', a, c, pm)) }) },
  // ---- gestión del día (solo lectura)
  {
    nombre: 'cierre_del_dia',
    descripcion: 'Cierre de un día (por defecto hoy): ventas contra el mismo día de la semana anterior, caja con su arqueo y diferencia, cobranzas y pagos del día, saldos bancarios y la lista de pendientes para mañana. Todo calculado por el servidor.',
    esquema: entrada({ fecha: FECHA }),
    manejar: (a, _c, erp) => ({ ...erp.cierreDelDia(a) }),
  },
  {
    nombre: 'resumen_gestion',
    descripcion: 'Indicadores de gestión de un período (por defecto el mes en curso): ventas y margen, facturado, cobrado, pagado, deuda vencida de clientes y con proveedores, y la posición de tesorería por moneda. Con la comparación contra el período anterior cuando corresponde.',
    esquema: entrada({ desde: FECHA, hasta: FECHA }),
    manejar: (a, _c, erp) => ({ ...erp.resumenGestion(a) }),
  },
  {
    nombre: 'alertas_del_dia',
    descripcion: 'Lista priorizada (alta, media, baja) de lo que hay que mirar hoy: anomalías de ventas y caja, depósitos sin acreditar o con diferencia, facturas de proveedor por vencer, clientes excedidos o con deuda vieja, artículos bajo el mínimo y márgenes bajos. Cada alerta dice por qué y qué área la resuelve.',
    esquema: entrada({}),
    manejar: (_a, _c, erp) => ({ ...erp.alertasDelDia() }),
  },
  {
    nombre: 'sugerir_recomendaciones_gestion',
    descripcion:
      'Las alertas más importantes del día entre todas las áreas, como recomendaciones: cada una trae su código, su prioridad, el área de origen en el título, su evidencia con origen y fecha y, si hay una lectura para mirarla, la etiqueta de la acción. Gestión no prepara nada: solo prioriza. Devuelve una lista vacía si no hay alertas. Solo lectura: no hace ninguna operación.',
    esquema: entrada({}),
    manejar: (_a, _c, erp) => ({ ...erp.sugerirRecomendacionesGestion() }),
  },
];

export const toolsMcp = (): ToolMcp[] => TOOLS.map((t) => ({ nombre: t.nombre, descripcion: t.descripcion, esquema: t.esquema }));

/**
 * Crea un servidor MCP con el ERP sintético. Valida la entrada de cada tool contra su JSON Schema y traduce los
 * `ErrorErp` a respuestas `isError` con la forma ErrorTool del contrato. `erp` queda expuesto para inspección en pruebas.
 */
export function crearServidorMcp(opciones: OpcionesErp = {}): { servidor: Server; erp: ErpSintetico } {
  const erp = new ErpSintetico(opciones);
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  const validadores = new Map(TOOLS.map((t) => [t.nombre, ajv.compile(t.esquema)]));
  const servidor = new Server({ name: 'erp-sintetico', version: '0.1.0' }, { capabilities: { tools: {} } });

  servidor.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: TOOLS.map((t) => ({ name: t.nombre, description: t.descripcion, inputSchema: t.esquema as { type: 'object'; [k: string]: unknown } })),
  }));

  servidor.setRequestHandler(CallToolRequestSchema, async (req) => {
    const responder = (datos: Obj, esError = false) => ({ content: [{ type: 'text' as const, text: JSON.stringify(datos) }], ...(esError ? { isError: true } : {}) });
    const def = TOOLS.find((t) => t.nombre === req.params.name);
    if (!def) return responder({ codigo: 'TOOL_DESCONOCIDA', mensaje: `No existe la tool ${req.params.name}.` }, true);
    const args = (req.params.arguments ?? {}) as Obj;
    const valida = validadores.get(def.nombre)!;
    if (!valida(args)) {
      const detalle = (valida.errors ?? []).map((e) => `${e.instancePath || '(raiz)'} ${e.message}`).join('; ');
      return responder({ codigo: 'PARAMETRO_INVALIDO', mensaje: `Parámetros inválidos: ${detalle}`, accion_sugerida: 'Corregí los parámetros y probá de nuevo.' }, true);
    }
    const ctx = args['contexto'] as ContextoSesion;
    // Solo si el cliente declaró elicitation en modo formulario. Se pide únicamente el motivo: la spec prohíbe pedir
    // credenciales por formulario, así que usuario y credencial del supervisor nunca pasan por acá.
    const pedirMotivo: PedirMotivo | undefined = servidor.getClientCapabilities()?.elicitation?.form ? (tool) => pedirMotivoPorElicitation(servidor, tool) : undefined;
    try {
      return responder(await def.manejar(args, ctx, erp, pedirMotivo));
    } catch (e) {
      if (e instanceof ErrorErp) return responder({ codigo: e.codigo, mensaje: e.message, ...(e.accion_sugerida ? { accion_sugerida: e.accion_sugerida } : {}) }, true);
      return responder({ codigo: 'ERROR_INTERNO', mensaje: 'El servidor falló al procesar la operación.' }, true);
    }
  });
  return { servidor, erp };
}

/** Pide el motivo con `elicitation/create`. Todo lo que no sea un `accept` con un motivo válido es `undefined`. */
async function pedirMotivoPorElicitation(servidor: Server, tool: string): Promise<string | undefined> {
  try {
    const r = await servidor.elicitInput({
      mode: 'form',
      message: `Para confirmar la operación (${tool.replaceAll('_', ' ')}) hace falta que indiques el motivo.`,
      requestedSchema: { type: 'object', properties: { motivo: { type: 'string', title: 'Motivo', minLength: 3, maxLength: MAX_MOTIVO } }, required: ['motivo'] },
    });
    const motivo = r.action === 'accept' ? r.content?.['motivo'] : undefined;
    if (typeof motivo !== 'string') return undefined;
    const texto = motivo.trim();
    return texto.length >= 3 && texto.length <= MAX_MOTIVO ? texto : undefined;
  } catch {
    // El cliente no contestó bien, venció el tiempo o se cortó: se trata como si no hubiera motivo.
    return undefined;
  }
}
