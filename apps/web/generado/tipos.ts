// Generado por scripts/generar.ts desde contracts/genui. No editar.

/**
 * Todo mensaje del orquestador a la superficie. El modelo elige QUÉ mostrar; los datos y los montos vienen del servidor (x-source) y las acciones de un catálogo cerrado.
 */
export type SobreGenUi = {
  v: "1.0";
  type: "ui.render" | "ui.update" | "ui.dismiss" | "ui.toast" | "agent.status";
  message_id: string;
  session_id: string;
  intent_id: string;
  slot?: "main" | "toast";
  component?: string;
  component_version?: number;
  data?: {};
  /**
   * @maxItems 6
   */
  actions?: SobreGenUiAction[];
  speech?: string;
  lifecycle?: {
    dismiss_on?: ("action_done" | "new_intent" | "timeout")[];
    ttl_ms?: number;
  };
  status?: "pensando" | "ejecutando" | "listo" | "error";
  meta?: {
    trace_id?: string;
    agent?: string;
  };
};

export interface SobreGenUiAction {
  id: string;
  label: string;
  kind: "primary" | "secondary" | "ghost" | "danger";
  /**
   * Solo el catálogo del servidor decide qué acciones confirman.
   */
  confirms?: boolean;
  /**
   * Qué pide la superficie dentro del componente antes de confirmar: motivo (texto obligatorio), supervisor (usuario y credencial de otra persona con rol superior) o supervisor_y_motivo. autorizacion es el nombre anterior de supervisor y se sigue aceptando.
   */
  step_up?: "none" | "motivo" | "supervisor" | "supervisor_y_motivo" | "autorizacion";
}

export type MensajeUserInput = {
  [k: string]: unknown | undefined;
} & {
  v: "1.0" | "1.1";
  type: "user.input";
  message_id: string;
  /**
   * Lo que dijo la persona. Con `comando` es opcional: la descripción legible que queda en la auditoría.
   */
  text?: string;
  context?: {};
  /**
   * Modo directo (1.1): el orquestador ejecuta esta tool sin pasar por el modelo, con los permisos y el contexto de la sesión. Nunca confirmar_*: confirmar es siempre un ui.action de la persona.
   */
  comando?: {
    tool: string;
    /**
     * Argumentos de la tool, sin contexto ni claves de idempotencia: los pone el orquestador.
     */
    args?: {};
  };
};

export interface MensajeUiAction {
  v: "1.0" | "1.1";
  type: "ui.action";
  message_id: string;
  intent_id: string;
  proposal_id?: string;
  /**
   * Para Recommendation: la recomendación sobre la que se acciona. La pantalla devuelve solo este id; la acción se resuelve en el servidor.
   */
  recomendacion_id?: string;
  action_id: string;
  /**
   * Para Clarification: la opción elegida.
   */
  option_id?: string;
  confirmation?: {
    confirmation_token: string;
    idempotency_key?: string;
    /**
     * Lo que pidió el step-up de la tarjeta: usuario y pin (supervisor), motivo, o ambos. Viaja al servidor; nunca al modelo.
     */
    step_up?: {
      usuario?: string;
      pin?: string;
      motivo?: string;
    };
  };
}

export interface MensajeUiDismissed {
  v: "1.0" | "1.1";
  type: "ui.dismissed";
  message_id: string;
  intent_id: string;
  reason?: "user" | "timeout" | "superseded";
}

export interface MensajeClientHello {
  v: "1.0" | "1.1";
  type: "client.hello";
  message_id: string;
  supported_components?: {
    [k: string]: number[] | undefined;
  };
}

export type MensajeCliente = MensajeUserInput | MensajeUiAction | MensajeUiDismissed | MensajeClientHello;

/**
 * Pregunta cuando hay ambigüedad. Las opciones son ids reales devueltos por un tool de la misma intención: el orquestador las verifica.
 */
export interface ClarificationV1Data {
  pregunta: string;
  /**
   * @minItems 2
   * @maxItems 12
   */
  opciones: [
    {
      id: string;
      etiqueta: string;
    },
    {
      id: string;
      etiqueta: string;
    },
    ...{
      id: string;
      etiqueta: string;
    }[]
  ];
}

/**
 * Tarjeta de confirmación de una escritura. Se hidrata SOLO desde un preparar_*: el modelo no escribe ni un campo de la propuesta. El token viaja a la superficie (x-hidden) y vuelve en ui.action.
 */
export interface ConfirmationCardV1Data {
  proposal_id: string;
  titulo: string;
  resumen?: {
    etiqueta: string;
    valor: string;
  }[];
  /**
   * @maxItems 100
   */
  lineas?: {
    descripcion: string;
    cantidad?: string;
    precio_unitario?: {
      monto: string;
      moneda: string;
    };
    importe?: {
      monto: string;
      moneda: string;
    };
  }[];
  total?: {
    monto: string;
    moneda: string;
  };
  advertencias?: string[];
  requiere_step_up?: boolean;
  /**
   * Qué pide la tarjeta al confirmar: un motivo escrito, usuario y credencial de un supervisor, o ambos. Ausente = alcanza con confirmar. La credencial y el motivo viajan en ui.action (confirmation.step_up), nunca por el modelo.
   */
  step_up?: "motivo" | "supervisor" | "supervisor_y_motivo";
  expira_en: string;
  confirmation_token: string;
}

/**
 * Tabla de solo lectura hidratada desde una lectura tabular (SalidaTabla del contrato). Las celdas de dinero son objetos {monto, moneda} del servidor.
 */
export interface DataTableV1Data {
  titulo?: string;
  /**
   * @minItems 1
   * @maxItems 20
   */
  columnas: [
    {
      id: string;
      etiqueta: string;
      tipo?: "texto" | "numero" | "dinero" | "fecha" | "porcentaje" | "estado";
    },
    ...{
      id: string;
      etiqueta: string;
      tipo?: "texto" | "numero" | "dinero" | "fecha" | "porcentaje" | "estado";
    }[]
  ];
  /**
   * @maxItems 200
   */
  filas: {}[];
  total_filas?: number;
  truncada?: boolean;
}

/**
 * Ficha de un registro (par etiqueta/valor) hidratada desde SalidaDetalle.
 */
export interface DetailCardV1Data {
  titulo: string;
  /**
   * @minItems 1
   * @maxItems 40
   */
  campos: [
    {
      etiqueta: string;
      valor: string;
    },
    ...{
      etiqueta: string;
      valor: string;
    }[]
  ];
}

/**
 * Informa que no se pudo resolver la intención. El código sale de un tool de la intención o es uno propio del orquestador.
 */
export interface ErrorNoticeV1Data {
  codigo: string;
  mensaje: string;
  accion_sugerida?: string;
  reintentable?: boolean;
}

/**
 * Formulario para completar datos que faltan. El modelo define los campos; no lleva montos ni confirma nada: al enviar, el orquestador vuelve a preparar y la persona confirma en una ConfirmationCard.
 */
export interface FormCardV1Data {
  titulo: string;
  descripcion?: string;
  /**
   * @minItems 1
   * @maxItems 12
   */
  campos: [
    {
      id: string;
      etiqueta: string;
      tipo: "texto" | "numero" | "fecha" | "seleccion" | "si_no";
      requerido?: boolean;
      valor?: string | number | boolean | null;
      /**
       * @maxItems 30
       */
      opciones?: {
        id: string;
        etiqueta: string;
      }[];
    },
    ...{
      id: string;
      etiqueta: string;
      tipo: "texto" | "numero" | "fecha" | "seleccion" | "si_no";
      requerido?: boolean;
      valor?: string | number | boolean | null;
      /**
       * @maxItems 30
       */
      opciones?: {
        id: string;
        etiqueta: string;
      }[];
    }[]
  ];
}

/**
 * Indicadores con comparación y tendencia. Valores y variaciones los calcula el servidor (capa semántica de métricas); la superficie solo los formatea.
 */
export interface KpiTilesV1Data {
  titulo?: string;
  periodo?: {
    desde: string;
    hasta: string;
    etiqueta?: string;
  };
  fuente?: {
    origen: string;
    actualizado_en?: string;
  };
  /**
   * @minItems 1
   * @maxItems 12
   */
  kpis: [
    {
      id: string;
      etiqueta: string;
      valor: KpiTilesValor;
      comparacion?: {
        variacion_pct: string;
        periodo_anterior?: string;
        valor_anterior?: KpiTilesValor;
      };
      tendencia?: "sube" | "baja" | "estable";
      sentido_favorable?: "mayor_es_mejor" | "menor_es_mejor";
    },
    ...{
      id: string;
      etiqueta: string;
      valor: KpiTilesValor;
      comparacion?: {
        variacion_pct: string;
        periodo_anterior?: string;
        valor_anterior?: KpiTilesValor;
      };
      tendencia?: "sube" | "baja" | "estable";
      sentido_favorable?: "mayor_es_mejor" | "menor_es_mejor";
    }[]
  ];
}
export interface KpiTilesValor {
  tipo: "moneda" | "cantidad" | "porcentaje" | "minutos";
  valor: string;
  moneda?: string;
}

/**
 * Consejo de un especialista con su evidencia al lado. El texto (`consejo`, `motivo`) lo redacta el modelo y no puede llevar ningún dígito; toda cifra va en `evidencia`, que sale de una lectura del servidor con su origen y su fecha. La pantalla no recibe ni `tool` ni `args`: la acción se resuelve en el servidor por `recomendacion_id`. Se hidrata desde una lectura con la forma `{ recomendaciones: [...] }`.
 */
export interface RecommendationV1Data {
  recomendacion_id: string;
  especialista: string;
  prioridad: "alta" | "media" | "baja";
  /**
   * Código de la situación que detectó el servidor con sus reglas.
   */
  situacion: string;
  titulo: string;
  /**
   * @minItems 1
   * @maxItems 8
   */
  evidencia: [
    {
      etiqueta: string;
      valor: RecommendationValor;
      fuente: {
        origen: string;
        actualizado_en: string;
      };
    },
    ...{
      etiqueta: string;
      valor: RecommendationValor;
      fuente: {
        origen: string;
        actualizado_en: string;
      };
    }[]
  ];
  /**
   * Lo que se ofrece hacer, dicho para la persona. No lleva tool ni args: al aceptar, la pantalla devuelve solo el recomendacion_id.
   */
  accion?: {
    etiqueta: string;
  };
  /**
   * Entrada del modelo, no se muestra: `source_id` de otras lecturas de la misma corrida con forma de métricas. El servidor suma a la evidencia, con su origen y su fecha, los valores de esas lecturas (hasta completar 8). El Compositor consume este campo: no viaja en el mensaje a la pantalla.
   *
   * @maxItems 4
   */
  fuentes_adicionales?: string[];
  /**
   * Texto del modelo. Ningún dígito: las cifras viajan en la evidencia.
   */
  consejo: string;
  /**
   * Texto del modelo. Por qué el consejo, sin ningún dígito.
   */
  motivo?: string;
}
export interface RecommendationValor {
  tipo: "moneda" | "cantidad" | "porcentaje" | "fecha";
  /**
   * Decimal en string; una fecha va como YYYY-MM-DD.
   */
  valor: string;
  moneda?: string;
}

/**
 * Aviso breve. Si lleva un importe, sale del servidor.
 */
export interface StatusToastV1Data {
  nivel: "info" | "exito" | "aviso" | "error";
  titulo?: string;
  mensaje: string;
  monto?: {
    monto: string;
    moneda: string;
  };
}

/**
 * Gráfico de líneas o barras hidratado desde SalidaSerie. Los valores son strings decimales del servidor.
 */
export interface TrendChartV1Data {
  titulo?: string;
  unidad?: string;
  tipo?: "linea" | "barras";
  /**
   * @minItems 1
   * @maxItems 400
   */
  x: [string, ...string[]];
  /**
   * @minItems 1
   * @maxItems 6
   */
  series: [
    {
      id: string;
      etiqueta: string;
      valores: string[];
    },
    ...{
      id: string;
      etiqueta: string;
      valores: string[];
    }[]
  ];
}

export type NombreComponente = 'Clarification' | 'ConfirmationCard' | 'DataTable' | 'DetailCard' | 'ErrorNotice' | 'FormCard' | 'KpiTiles' | 'Recommendation' | 'StatusToast' | 'TrendChart';

/** Datos de cada componente segun su version. */
export interface DatosDeComponente {
  'Clarification@1': ClarificationV1Data;
  'ConfirmationCard@1': ConfirmationCardV1Data;
  'DataTable@1': DataTableV1Data;
  'DetailCard@1': DetailCardV1Data;
  'ErrorNotice@1': ErrorNoticeV1Data;
  'FormCard@1': FormCardV1Data;
  'KpiTiles@1': KpiTilesV1Data;
  'Recommendation@1': RecommendationV1Data;
  'StatusToast@1': StatusToastV1Data;
  'TrendChart@1': TrendChartV1Data;
}
