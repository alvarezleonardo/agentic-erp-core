// Generado por scripts/generar.ts desde los x-source y x-hidden de contracts/genui. No editar.
// campos: quien puso cada campo (servidor = con x-source propio o heredado; modelo = sin x-source).
// fuentes: el valor de x-source de los campos que lo declaran (proposal | query).
// ocultos: campos con x-hidden, que la interfaz nunca dibuja.

export type QuienPusoElCampo = 'servidor' | 'modelo';

export interface ProcedenciaDeComponente {
  readonly campos: Readonly<Record<string, QuienPusoElCampo>>;
  readonly fuentes: Readonly<Record<string, string>>;
  readonly ocultos: readonly string[];
}

export const PROCEDENCIA: Readonly<Record<string, ProcedenciaDeComponente>> = {
  'Clarification@1': {
    campos: {"pregunta":"modelo","opciones":"modelo","opciones[].id":"modelo","opciones[].etiqueta":"modelo"},
    fuentes: {},
    ocultos: [],
  },
  'ConfirmationCard@1': {
    campos: {"proposal_id":"servidor","titulo":"servidor","resumen":"servidor","resumen[].etiqueta":"servidor","resumen[].valor":"servidor","lineas":"servidor","lineas[].descripcion":"servidor","lineas[].cantidad":"servidor","lineas[].precio_unitario":"servidor","lineas[].importe":"servidor","total":"servidor","advertencias":"servidor","requiere_step_up":"servidor","step_up":"servidor","expira_en":"servidor","confirmation_token":"servidor"},
    fuentes: {"proposal_id":"proposal","titulo":"proposal","resumen":"proposal","lineas":"proposal","total":"proposal","advertencias":"proposal","requiere_step_up":"proposal","step_up":"proposal","expira_en":"proposal","confirmation_token":"proposal"},
    ocultos: ["confirmation_token"],
  },
  'DataTable@1': {
    campos: {"titulo":"modelo","columnas":"servidor","columnas[].id":"servidor","columnas[].etiqueta":"servidor","columnas[].tipo":"servidor","filas":"servidor","total_filas":"servidor","truncada":"servidor"},
    fuentes: {"columnas":"query","filas":"query","total_filas":"query","truncada":"query"},
    ocultos: [],
  },
  'DetailCard@1': {
    campos: {"titulo":"servidor","campos":"servidor","campos[].etiqueta":"servidor","campos[].valor":"servidor"},
    fuentes: {"titulo":"query","campos":"query"},
    ocultos: [],
  },
  'ErrorNotice@1': {
    campos: {"codigo":"modelo","mensaje":"modelo","accion_sugerida":"modelo","reintentable":"modelo"},
    fuentes: {},
    ocultos: [],
  },
  'FormCard@1': {
    campos: {"titulo":"modelo","descripcion":"modelo","campos":"modelo","campos[].id":"modelo","campos[].etiqueta":"modelo","campos[].tipo":"modelo","campos[].requerido":"modelo","campos[].valor":"modelo","campos[].opciones":"modelo","campos[].opciones[].id":"modelo","campos[].opciones[].etiqueta":"modelo"},
    fuentes: {},
    ocultos: [],
  },
  'KpiTiles@1': {
    campos: {"titulo":"modelo","periodo":"servidor","periodo.desde":"servidor","periodo.hasta":"servidor","periodo.etiqueta":"servidor","fuente":"servidor","fuente.origen":"servidor","fuente.actualizado_en":"servidor","kpis":"servidor","kpis[].id":"servidor","kpis[].etiqueta":"servidor","kpis[].valor":"servidor","kpis[].comparacion":"servidor","kpis[].comparacion.variacion_pct":"servidor","kpis[].comparacion.periodo_anterior":"servidor","kpis[].comparacion.valor_anterior":"servidor","kpis[].tendencia":"servidor","kpis[].sentido_favorable":"servidor"},
    fuentes: {"periodo":"query","fuente":"query","kpis":"query"},
    ocultos: [],
  },
  'Recommendation@1': {
    campos: {"recomendacion_id":"servidor","especialista":"servidor","prioridad":"servidor","situacion":"servidor","titulo":"servidor","evidencia":"servidor","evidencia[].etiqueta":"servidor","evidencia[].valor":"servidor","evidencia[].fuente":"servidor","evidencia[].fuente.origen":"servidor","evidencia[].fuente.actualizado_en":"servidor","accion":"servidor","accion.etiqueta":"servidor","fuentes_adicionales":"modelo","consejo":"modelo","motivo":"modelo"},
    fuentes: {"recomendacion_id":"query","especialista":"query","prioridad":"query","situacion":"query","titulo":"query","evidencia":"query","accion":"query"},
    ocultos: [],
  },
  'StatusToast@1': {
    campos: {"nivel":"modelo","titulo":"modelo","mensaje":"modelo","monto":"servidor"},
    fuentes: {"monto":"proposal"},
    ocultos: [],
  },
  'TrendChart@1': {
    campos: {"titulo":"modelo","unidad":"servidor","tipo":"modelo","x":"servidor","series":"servidor","series[].id":"servidor","series[].etiqueta":"servidor","series[].valores":"servidor"},
    fuentes: {"unidad":"query","x":"query","series":"query"},
    ocultos: [],
  },
};
