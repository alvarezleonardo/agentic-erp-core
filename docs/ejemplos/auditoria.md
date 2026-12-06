# Auditoría: trazas reales

Cada intención deja una traza JSONL (`Trace`, ver [`packages/core/src/trace.ts`](../../packages/core/src/trace.ts)): una línea por evento, con los secretos redactados. Acá hay tres corridas completas con el ERP sintético (v0.2.0, 06/12/2026), con el modelo guionado. Para que el archivo se regenere sin diferencias, el ejemplo usa relojes de paso fijo (los `ts` avanzan 1 ms por evento y cada `duracion_ms` es de 7 ms: no son tiempos reales) y numera los ids de traza e intención en el orden en que aparecen. Todo lo demás sale tal cual de `Trace`. Con relojes reales, `duracion_ms` mide la llamada al modelo, a la tool, al router o al servidor, y los ids son aleatorios.

Para reproducirlas: `npm run ejemplo:auditoria` (código en [`examples/erp-sintetico/src/auditoria.ts`](../../examples/erp-sintetico/src/auditoria.ts)). La política es la de la demo: los egresos desde 50,00 piden la confirmación de un supervisor. La frase en los tres casos es `registrá un egreso de caja de 85 por limpieza`.

## 1. Camino feliz

El modelo propone el egreso, el servidor arma la tarjeta, supervisor1 confirma y se escribe un movimiento en el ERP.

```jsonl
{"ts":"2026-12-06T12:00:00.001Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"intencion_inicio","texto":"registrá un egreso de caja de 85 por limpieza","rol":"operador"}
{"ts":"2026-12-06T12:00:00.002Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"router","plan":["caja"],"origen":"reglas","duracion_ms":7}
{"ts":"2026-12-06T12:00:00.003Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"agente_inicio","agente":"caja","tools":5}
{"ts":"2026-12-06T12:00:00.004Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"llm_respuesta","agente":"caja","paso":1,"llamadas":["preparar_movimiento_caja"],"texto":false,"duracion_ms":7}
{"ts":"2026-12-06T12:00:00.005Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"tool_llamada","agente":"caja","tool":"preparar_movimiento_caja","args":{"tipo":"egreso","concepto":"Limpieza","importe":"85"}}
{"ts":"2026-12-06T12:00:00.006Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"propuesta_guardada","agente":"caja","tool":"preparar_movimiento_caja","proposal_id":"prop_0001","duracion_ms":7}
{"ts":"2026-12-06T12:00:00.007Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"llm_respuesta","agente":"caja","paso":2,"llamadas":["render_ui"],"texto":false,"duracion_ms":7}
{"ts":"2026-12-06T12:00:00.008Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"directiva_final","agente":"caja","directiva":"render_ui","componente":"ConfirmationCard","fuente":"prop_0001","valida":true}
{"ts":"2026-12-06T12:00:00.009Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"intencion_fin","resultado":"ok","duracion_ms":63,"llamadas_modelo":2,"entrada_tok":0,"salida_tok":0,"costo_usd":null,"tools":1}
{"ts":"2026-12-06T12:00:00.010Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"confirmacion_enviada","proposal_id":"prop_0001","tool":"confirmar_movimiento_caja","step_up":"supervisor","con_autorizacion":true}
{"ts":"2026-12-06T12:00:00.011Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"confirmacion_aplicada","proposal_id":"prop_0001","tool":"confirmar_movimiento_caja","idempotente":false,"duracion_ms":7}
```

Qué se lee en la traza:

- `tool_llamada`: los `args` que mandó el modelo son `tipo`, `concepto` e `importe` como los dijo la persona. El total que ve el supervisor lo calcula el servidor; no está en lo que pidió el modelo.
- `directiva_final` con `fuente: "prop_0001"` y `valida: true`: la tarjeta se renderizó a partir de la propuesta guardada, no de lo que escribió el modelo.
- `intencion_fin` con `resultado: "ok"`: cierra la intención con la duración total, las llamadas al modelo (2) y las tools (1). Con este modelo guionado no hay tokens ni costo (`costo_usd: null`); un proveedor real suma `modelo`, `entrada_tok` y `salida_tok` a cada `llm_respuesta`.
- `confirmacion_enviada` con `step_up: "supervisor"` y `con_autorizacion: true`: la confirmación llegó con credencial de supervisor, que no figura en la traza.
- `confirmacion_aplicada` con `idempotente: false`: es la primera escritura. Movimientos nuevos en el ERP: 1.

## 2. Autorización inválida

Misma propuesta, pero el supervisor confirma con una autorización inválida. El servidor rechaza, no se escribe nada.

```jsonl
{"ts":"2026-12-06T12:00:00.001Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"intencion_inicio","texto":"registrá un egreso de caja de 85 por limpieza","rol":"operador"}
{"ts":"2026-12-06T12:00:00.002Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"router","plan":["caja"],"origen":"reglas","duracion_ms":7}
{"ts":"2026-12-06T12:00:00.003Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"agente_inicio","agente":"caja","tools":5}
{"ts":"2026-12-06T12:00:00.004Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"llm_respuesta","agente":"caja","paso":1,"llamadas":["preparar_movimiento_caja"],"texto":false,"duracion_ms":7}
{"ts":"2026-12-06T12:00:00.005Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"tool_llamada","agente":"caja","tool":"preparar_movimiento_caja","args":{"tipo":"egreso","concepto":"Limpieza","importe":"85"}}
{"ts":"2026-12-06T12:00:00.006Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"propuesta_guardada","agente":"caja","tool":"preparar_movimiento_caja","proposal_id":"prop_0001","duracion_ms":7}
{"ts":"2026-12-06T12:00:00.007Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"llm_respuesta","agente":"caja","paso":2,"llamadas":["render_ui"],"texto":false,"duracion_ms":7}
{"ts":"2026-12-06T12:00:00.008Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"directiva_final","agente":"caja","directiva":"render_ui","componente":"ConfirmationCard","fuente":"prop_0001","valida":true}
{"ts":"2026-12-06T12:00:00.009Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"intencion_fin","resultado":"ok","duracion_ms":63,"llamadas_modelo":2,"entrada_tok":0,"salida_tok":0,"costo_usd":null,"tools":1}
{"ts":"2026-12-06T12:00:00.010Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"confirmacion_enviada","proposal_id":"prop_0001","tool":"confirmar_movimiento_caja","step_up":"supervisor","con_autorizacion":true}
{"ts":"2026-12-06T12:00:00.011Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"confirmacion_rechazada","proposal_id":"prop_0001","codigo":"AUTORIZACION_INVALIDA","origen":"servidor","duracion_ms":7}
```

Qué se lee en la traza:

- Los primeros 10 eventos son idénticos al caso feliz: hasta la tarjeta no hay diferencia.
- `confirmacion_rechazada` con `codigo: "AUTORIZACION_INVALIDA"` y `origen: "servidor"`: el rechazo lo decide el servidor MCP, no el orquestador. No hay `confirmacion_aplicada`.
- Movimientos nuevos en el ERP: 0. La persona ve un aviso ("Usuario o credencial de autorización incorrectos.").

## 3. Reintento con la misma `idempotency_key`

Se confirma bien y se envía de nuevo exactamente la misma confirmación (mismo token, misma clave de idempotencia).

```jsonl
{"ts":"2026-12-06T12:00:00.001Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"intencion_inicio","texto":"registrá un egreso de caja de 85 por limpieza","rol":"operador"}
{"ts":"2026-12-06T12:00:00.002Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"router","plan":["caja"],"origen":"reglas","duracion_ms":7}
{"ts":"2026-12-06T12:00:00.003Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"agente_inicio","agente":"caja","tools":5}
{"ts":"2026-12-06T12:00:00.004Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"llm_respuesta","agente":"caja","paso":1,"llamadas":["preparar_movimiento_caja"],"texto":false,"duracion_ms":7}
{"ts":"2026-12-06T12:00:00.005Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"tool_llamada","agente":"caja","tool":"preparar_movimiento_caja","args":{"tipo":"egreso","concepto":"Limpieza","importe":"85"}}
{"ts":"2026-12-06T12:00:00.006Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"propuesta_guardada","agente":"caja","tool":"preparar_movimiento_caja","proposal_id":"prop_0001","duracion_ms":7}
{"ts":"2026-12-06T12:00:00.007Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"llm_respuesta","agente":"caja","paso":2,"llamadas":["render_ui"],"texto":false,"duracion_ms":7}
{"ts":"2026-12-06T12:00:00.008Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"directiva_final","agente":"caja","directiva":"render_ui","componente":"ConfirmationCard","fuente":"prop_0001","valida":true}
{"ts":"2026-12-06T12:00:00.009Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"intencion_fin","resultado":"ok","duracion_ms":63,"llamadas_modelo":2,"entrada_tok":0,"salida_tok":0,"costo_usd":null,"tools":1}
{"ts":"2026-12-06T12:00:00.010Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"confirmacion_enviada","proposal_id":"prop_0001","tool":"confirmar_movimiento_caja","step_up":"supervisor","con_autorizacion":true}
{"ts":"2026-12-06T12:00:00.011Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"confirmacion_aplicada","proposal_id":"prop_0001","tool":"confirmar_movimiento_caja","idempotente":false,"duracion_ms":7}
{"ts":"2026-12-06T12:00:00.012Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"confirmacion_idempotente","proposal_id":"prop_0001"}
```

Qué se lee en la traza:

- Hay un solo `confirmacion_enviada` y un solo `confirmacion_aplicada` (con `idempotente: false`): el reintento no registra un segundo envío al servidor.
- `confirmacion_idempotente` para `prop_0001`: el segundo envío se reconoció como repetido y devolvió el resultado anterior.
- Movimientos nuevos en el ERP: 1, no 2. La persona ve el mismo toast de éxito las dos veces.

## Qué no está en la traza

En las tres corridas se verificó con código (no a ojo) que ni el `confirmation_token` ni la autorización del supervisor aparecen en la traza completa. La credencial enviada se busca como valor JSON entre comillas, porque los ids podrían contener esos mismos dígitos por casualidad. En la corrida de la autorización inválida se buscó la credencial que se envió. Resultado: `sinSecretos: true` en las tres.

Vuelta al [README](../../README.md#auditoría).
