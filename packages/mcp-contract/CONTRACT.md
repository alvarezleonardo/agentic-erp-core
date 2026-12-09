# Contrato MCP para ERP

Este documento define lo que un servidor MCP de un ERP tiene que publicar para que `agentic-erp-core` pueda ponerle una capa agéntica encima. Los tipos están en `src/tipos.ts`, el JSON Schema en `schema/contract.schema.json` y la verificación automática en `verificarConformidad(tools)`.

La idea de fondo: **el agente propone y la persona decide**. El servidor es la autoridad sobre los montos, los permisos y los efectos. El orquestador nunca escribe en el ERP por su cuenta.

## 1. Reglas generales

1. Toda tool recibe `contexto` (objeto requerido) con `{ tenant, usuario, rol, sucursal?, origen? }`. Lo inyecta el orquestador; el modelo no lo ve ni lo fija. El servidor **debe** volver a verificar permisos con ese `contexto`.
2. Los campos reservados son `contexto`, `idempotency_key` e `id_intencion`. Se ocultan del esquema que ve el modelo.
3. Éxito: un objeto JSON (en `structuredContent` o como texto JSON). Error: respuesta MCP con `isError: true` y un objeto `{ codigo, mensaje, accion_sugerida? }`. Los códigos con significado fijo son: `PERMISO_DENEGADO`, `PROPUESTA_NO_ENCONTRADA`, `PROPUESTA_EXPIRADA`, `PROPUESTA_YA_CONFIRMADA`, `TOKEN_INVALIDO`, `STEP_UP_REQUERIDO`, `AUTORIZACION_INVALIDA`, `PARAMETRO_INVALIDO`, `NO_ENCONTRADO`. Un servidor puede agregar códigos propios. El orquestador también genera códigos por su cuenta, sin llegar al servidor: `PARAMETRO_INVALIDO` (los argumentos del modelo no cumplen el esquema de la tool, que se valida antes de llamar), `TOOL_NO_DISPONIBLE` (el transporte lanzó una excepción al llamar una tool) y `CONFIRMACION_SIN_RESPUESTA` (la excepción ocurrió al confirmar: no se sabe si el servidor aplicó el cambio, la propuesta sigue abierta y repetir la confirmación con la misma clave de idempotencia es seguro).
4. Dinero: `{ monto: "1234.50", moneda: "USD" }`. Siempre un string con dos decimales; el servidor calcula en centavos enteros.
5. Fechas: `AAAA-MM-DD`; instantes en ISO 8601 UTC.
6. Convención de nombres: lecturas con prefijo `listar_`, `obtener_`, `consultar_`, `resumen_`, `ranking_`, `serie_`, `detectar_`, `sugerir_` o `consumir_`. Escrituras en pares `preparar_X` / `confirmar_X`.

## 2. Capacidades y tools

Las métricas y los eventos son capacidades opt-in: el servidor declara cuáles ofrece (`capacidades`, por ejemplo `['metricas', 'eventos']`) y `verificarConformidad(tools, { capacidades })` exige solo las tools de las que declaró. Si no declara capacidades se asumen todas (comportamiento de v0.1.0).

| Capacidad | Tool | Para qué |
|---|---|---|
| `metricas` | `listar_metricas` | Catálogo de métricas de la capa semántica (`id`, `etiqueta`, `descripcion`, `unidad`). |
| `metricas` | `consultar_metrica` | Valores de una o más métricas en un período, con comparación opcional contra el período anterior. |
| `eventos` | `consumir_eventos` | Eventos del ERP con cursor. Sin cursor devuelve la posición actual y ningún evento, para no inundar al primer consumidor. |

Un servidor con `capacidades: []` solo necesita cumplir las reglas generales y los pares `preparar_`/`confirmar_`.

Opcionales con forma definida: `serie_metrica` (serie temporal) y `detectar_anomalias` (desvíos con motivo y evidencia).

## 3. Salidas de lectura

Las lecturas devuelven una de cuatro formas, que los componentes genéricos saben dibujar:

- **Tabla** (`SalidaTabla`): `{ titulo?, columnas: [{ id, etiqueta, tipo? }], filas: [{...}], total_filas? }`.
- **Detalle** (`SalidaDetalle`): `{ titulo, campos: [{ etiqueta, valor }] }`.
- **Serie** (`SalidaSerie`): `{ titulo?, unidad?, tipo?: 'linea' | 'barras', x: string[], series: [{ id, etiqueta, valores: string[] }] }`. `x` son las etiquetas del eje horizontal y cada serie trae un valor (string decimal) por cada una.

- **Recomendaciones** (`SalidaRecomendaciones`): `{ recomendaciones: [{ recomendacion_id, especialista, prioridad: 'alta' | 'media' | 'baja', situacion, titulo, evidencia: [{ etiqueta, valor: { tipo: 'moneda' | 'cantidad' | 'porcentaje' | 'fecha', valor, moneda? }, fuente: { origen, actualizado_en } }], accion?: { etiqueta, tool, args } }] }`. Se muestra con `Recommendation`. La evidencia (de 1 a 8 valores) la calcula el servidor y cada valor lleva su origen y su fecha. `accion` lleva el destino que arma el servidor: una `tool` que sea un `preparar_*` o una lectura (nunca un `confirmar_*`; el núcleo lo descarta) y sus `args`. El orquestador guarda esa `tool` y esos `args` al emitir la recomendación y la persona las resuelve por `recomendacion_id`; ni la pantalla ni el modelo los reciben (al modelo solo le llega la `etiqueta`). Los `args` los calcula el servidor con sus datos; no son importes elegidos por el modelo. Para sumar evidencia de otras lecturas de la misma corrida, el modelo nombra sus `source_id` en `data.fuentes_adicionales` y el servidor arma los ítems (hasta 4 lecturas y 8 valores en total). El modelo elige cuál mostrar con `recomendacion_id` y redacta `consejo` y `motivo`, que no pueden llevar ningún dígito. La devuelve `sugerir_recomendaciones_tesoreria` del ejemplo.

El orquestador guarda la lectura en el `ProposalStore` y el modelo recibe un `source_id`. Los datos que se muestran salen de esa fuente, no de lo que el modelo escriba.

## 4. Escrituras: preparar y confirmar

Cada escritura se expone como un par. Nada cambia hasta que la persona confirma.

### `preparar_X`

Valida, calcula y **guarda** una propuesta del lado del servidor. No tiene efectos. Devuelve:

```json
{
  "proposal_id": "prop_...",
  "confirmation_token": "cft_...",
  "expira_en": "2026-03-31T12:10:00.000Z",
  "titulo": "Orden de compra a Proveedor Norte",
  "resumen": [{ "etiqueta": "Plazo", "valor": "5 días" }],
  "lineas": [{ "descripcion": "...", "cantidad": "18", "precio_unitario": {...}, "importe": {...} }],
  "total": { "monto": "846.00", "moneda": "USD" },
  "advertencias": ["..."],
  "step_up": "supervisor",
  "requiere_step_up": true
}
```

- `confirmation_token` es secreto. Va **solo** a la superficie de la persona. El orquestador lo guarda en el `ProposalStore` y nunca se lo pasa al modelo.
- `total` y los importes de las líneas los calcula el servidor.
- `step_up` declara qué pide la confirmación además del token (ver «Step-up» más abajo): `none`, `motivo`, `supervisor` o `supervisor_y_motivo`. Sin el campo vale `requiere_step_up`.
- `requiere_step_up: true` es el campo anterior y equivale a `step_up: "supervisor"`. Un servidor que declara `supervisor` o `supervisor_y_motivo` envía también `requiere_step_up: true` para los orquestadores que solo conocen ese campo; con `motivo` solo no lo envía (un motivo no es la autorización de otra persona).
- La propuesta vence (`expira_en`). Si el servidor la rechaza como vencida, no se puede revivir: hay que preparar de nuevo.
- Idempotencia de `preparar_X`: un servidor que declara `idempotency_key` en el esquema de un `preparar_*` permite que el orquestador lo reintente ante una falla del transporte (excepción o tiempo agotado), mandando la misma clave y el mismo `id_intencion`; con la misma clave tiene que devolver la misma propuesta, no crear otra. Sin ese campo el orquestador no reintenta un `preparar_*`. Un `confirmar_*` no se reintenta solo nunca.

### `confirmar_X`

Entrada: `{ contexto, proposal_id, confirmation_token, idempotency_key, autorizacion?: { usuario?, pin?, motivo? } }`.

El servidor debe, en este orden:

1. Verificar el rol del contexto.
2. Encontrar la propuesta (`PROPUESTA_NO_ENCONTRADA`).
3. Comparar el token en tiempo constante (`TOKEN_INVALIDO`).
4. Si ya estaba confirmada: con la misma `idempotency_key` devolver el mismo resultado con `idempotente: true`; con otra, `PROPUESTA_YA_CONFIRMADA`.
5. Verificar vencimiento (`PROPUESTA_EXPIRADA`).
6. Si la propuesta tiene step-up: exigir lo que pide su nivel en `autorizacion` (`STEP_UP_REQUERIDO` si falta) y validarlo (`AUTORIZACION_INVALIDA` si el usuario o la credencial no sirven, `PARAMETRO_INVALIDO` si el motivo no cumple el largo). La credencial la verifica el servidor; el orquestador solo lo transporta.
7. Aplicar el efecto **a lo que dice la propuesta guardada**, nunca a datos que vengan en la confirmación.

Salida: `{ estado: "confirmado", idempotente, resultado, mensaje }`.

### Step-up

| `step_up` | La pantalla pide | `autorizacion` que viaja en `confirmar_*` |
|---|---|---|
| `none` | solo el toque de la persona | no hace falta |
| `motivo` | un texto obligatorio (hasta 200 caracteres) | `{ motivo }` |
| `supervisor` | usuario y credencial de otra persona con rol superior | `{ usuario, pin }` |
| `supervisor_y_motivo` | las dos cosas | `{ usuario, pin, motivo }` |

- Experimental: un servidor PUEDE pedir el motivo faltante por elicitation de MCP (`elicitation/create`, modo formulario) cuando el cliente declaró la capacidad, en el paso 6 y después de verificar token, idempotencia y supervisor. Si la persona rechaza o cancela, responde `STEP_UP_REQUERIDO` sin consumir la propuesta. El usuario y la credencial de un supervisor NUNCA se piden por elicitation: la especificación de MCP prohíbe pedir credenciales por formulario. Ver [ADR-004](../../docs/adr/ADR-004-elicitation-del-motivo.md).
- `autorizacion` (el valor anterior de la acción de la tarjeta) sigue aceptándose como alias de `supervisor`.
- La credencial y el motivo van de la pantalla al servidor dentro de `ui.action` → `confirmar_*`. **Nunca entran al modelo** y la credencial de confirmación **nunca queda en las trazas** (`redactar` y `quitarSecretos` cubren cualquier campo `pin`). El motivo sí puede quedar en trazas y en la auditoría del servidor.
- El orquestador solo comprueba que no falte nada y pasa al servidor únicamente lo que el nivel pide. Quién puede autorizar, que sea otra persona y que la credencial de confirmación sea correcta lo decide el servidor.
- Una confirmación rechazada por falta de step-up o por una credencial incorrecta **no consume** la propuesta: se puede reintentar.
- `pin.ts` incluye una referencia para guardar y verificar la credencial: `hashPin(pin, sal?)` (scrypt, formato `sal:hash`) y `verificarPin(pin, hash)` (comparación en tiempo constante). Verificá siempre, aunque el usuario no exista (contra un hash de relleno), para que el tiempo de respuesta no delate qué usuarios hay.

El orquestador **no expone** `confirmar_*` al modelo. Las llama el `Confirmador`, a pedido de la persona (`ui.action` con `action_id: "confirmar"`).

## 5. Conformidad

`verificarConformidad(tools, { capacidades? })` revisa, sin ejecutar nada: tools de las capacidades declaradas presentes, `contexto` requerido en todas, pares `preparar_`/`confirmar_` completos, la entrada de `confirmar_` con token e idempotencia, y que ningún campo con nombre de secreto (`pin`, `password`, `secret`) aparezca fuera de las tools `confirmar_*` (donde viaja dentro de `autorizacion`, junto con el motivo). Los hallazgos son de nivel `error` o `aviso`; solo los `error` hacen fallar la verificación.

`Herramientas.desde(cliente, opciones?)` ejecuta esta verificación al conectar: un servidor que no la pasa no se conecta y `desde` lanza un `Error` que lista los hallazgos de nivel `error` (los `aviso` no bloquean). `opciones.capacidades` se pasa tal cual a `verificarConformidad`; `opciones.verificar: false` saltea la verificación y es solo para pruebas con servidores falsos. El constructor `new Herramientas(tools, cliente)` no verifica nada.

## 6. Kit de servidor conforme

`@agentic-erp/mcp-contract` exporta las piezas que todo `preparar_*` / `confirmar_*` necesita, para no reescribirlas (son una referencia: un servidor puede hacerlas distinto mientras cumpla este documento):

| Función | Para qué |
|---|---|
| `canonico(obj)` | JSON canónico: claves ordenadas en todos los niveles, sin claves `undefined`. |
| `hashPayload(obj)` | SHA-256 (hex) del JSON canónico. Guardalo con la propuesta y recalculalo al confirmar: si no coincide, la propuesta fue alterada. |
| `emitirToken()` | Token de confirmación aleatorio con prefijo `cft_`. |
| `tokenCoincide(a, b)` | Comparación en tiempo constante, también con largos distintos. |
| `claveIdempotencia(contexto, proposalId)` | Clave derivada (misma persona, tenant y propuesta, misma clave) para cuando la superficie no manda la suya. |
| `hashEntrada(entrada)` | Hash de la entrada de una operación sin secretos (token, credencial), sin la clave de idempotencia y sin el contexto. |
| `RegistroIdempotencia` | Puerto de la tabla de idempotencia (`obtener` / `guardar`, aislado por tenant). `RegistroIdempotenciaMemoria` es la versión para pruebas. |
| `consultarIdempotencia` / `registrarIdempotencia` | Resuelven los tres casos: clave nueva (`nueva`), repetición exacta (`repetida`: devolver el resultado guardado con `idempotente: true`) y misma clave con otra entrada (`conflicto`: rechazar con `PARAMETRO_INVALIDO`). |

Un `confirmar_*` típico: verificar rol, encontrar la propuesta, `tokenCoincide`, `consultarIdempotencia`, vencimiento, step-up, aplicar el efecto de la propuesta guardada y `registrarIdempotencia`. Ver `examples/erp-sintetico/src/erp.ts`. Guardá el resultado de idempotencia solo cuando el efecto se aplicó: una credencial incorrecta o un token inválido no deben consumir la clave.

## 7. Versionado

El contrato sigue SemVer. Agregar una tool opcional o un campo opcional es menor. Cambiar la forma de una salida o un código de error es mayor. La versión mayor vive en el `$id` de `schema/contract.schema.json` (hoy `v0`: el contrato puede cambiar hasta la 1.0).
