# Rondas autónomas: trazas reales

Una ronda es una corrida de un agente sin persona: la dispara el servidor, solo lee y termina siempre en una directiva final (ver [Rondas autónomas](../../README.es.md#rondas-autónomas) y [ADR-005](../adr/ADR-005-especialistas.md)). Acá hay tres rondas completas del agente de tesorería con el ERP sintético, con el modelo guionado (09/12/2026). Todas corren con el rol `lectura`, con `topeUsd: 0.5` y `topePasos: 4`. Como en [la auditoría](auditoria.md), los relojes son de paso fijo (los `ts` avanzan 1 ms por evento y cada `duracion_ms` es de 7 ms: no son tiempos reales) y los ids de traza, de intención y de las lecturas están numerados. El modelo guionado no informa costo, así que `gasto_usd` es `null` y el tope de gasto no puede actuar; el de pasos sí.

Para reproducirlas: `npm run ejemplo:ronda` (código en [`examples/erp-sintetico/src/ronda.ts`](../../examples/erp-sintetico/src/ronda.ts)). La consigna es `Revisá la posición de tesorería y avisá si hay algo que valga la pena mirar.`, escrita por el despliegue y no por una persona.

## 1. Hay algo para mostrar

El agente lee la posición de tesorería y muestra un `KpiTiles` hidratado desde la lectura. El resultado de `correrRonda` es `estado: "resultado"` con un sobre.

```jsonl
{"ts":"2026-12-09T12:00:00.001Z","trace_id":"tr_ron01","intent_id":"int_ron01","evento":"intencion_inicio","texto":"Revisá la posición de tesorería y avisá si hay algo que valga la pena mirar.","rol":"lectura","modo":"ronda","iniciada_por":"servidor"}
{"ts":"2026-12-09T12:00:00.002Z","trace_id":"tr_ron01","intent_id":"int_ron01","evento":"ronda_inicio","dominio":"tesoreria","tope_usd":0.5,"tope_pasos":4,"iniciada_por":"servidor"}
{"ts":"2026-12-09T12:00:00.003Z","trace_id":"tr_ron01","intent_id":"int_ron01","evento":"agente_inicio","agente":"tesoreria","tools":4,"iniciada_por":"servidor"}
{"ts":"2026-12-09T12:00:00.004Z","trace_id":"tr_ron01","intent_id":"int_ron01","evento":"llm_respuesta","agente":"tesoreria","paso":1,"llamadas":["posicion_tesoreria"],"texto":false,"duracion_ms":7,"iniciada_por":"servidor"}
{"ts":"2026-12-09T12:00:00.005Z","trace_id":"tr_ron01","intent_id":"int_ron01","evento":"tool_llamada","agente":"tesoreria","tool":"posicion_tesoreria","args":{},"iniciada_por":"servidor"}
{"ts":"2026-12-09T12:00:00.006Z","trace_id":"tr_ron01","intent_id":"int_ron01","evento":"tool_ok","agente":"tesoreria","tool":"posicion_tesoreria","resultado":{"campos":["periodo","kpis","fuente"]},"source_id":"res_1_ron01","duracion_ms":7,"iniciada_por":"servidor"}
{"ts":"2026-12-09T12:00:00.007Z","trace_id":"tr_ron01","intent_id":"int_ron01","evento":"llm_respuesta","agente":"tesoreria","paso":2,"llamadas":["render_ui"],"texto":false,"duracion_ms":7,"iniciada_por":"servidor"}
{"ts":"2026-12-09T12:00:00.008Z","trace_id":"tr_ron01","intent_id":"int_ron01","evento":"directiva_final","agente":"tesoreria","directiva":"render_ui","componente":"KpiTiles","fuente":"res_1_ron01","valida":true,"iniciada_por":"servidor"}
{"ts":"2026-12-09T12:00:00.009Z","trace_id":"tr_ron01","intent_id":"int_ron01","evento":"ronda_fin","estado":"resultado","gasto_usd":null,"pasos":2,"iniciada_por":"servidor"}
{"ts":"2026-12-09T12:00:00.010Z","trace_id":"tr_ron01","intent_id":"int_ron01","evento":"intencion_fin","resultado":"ok","duracion_ms":49,"llamadas_modelo":2,"entrada_tok":0,"salida_tok":0,"costo_usd":null,"tools":1,"iniciada_por":"servidor"}
```

Qué se lee en la traza:

- Todos los eventos, desde `intencion_inicio` hasta `intencion_fin`, llevan `iniciada_por: "servidor"`. `intencion_inicio` trae `modo: "ronda"` y la consigna como `texto`.
- `ronda_inicio` deja el dominio y los dos topes; `ronda_fin` deja el estado, el gasto y los pasos (2 llamadas al modelo). Salen antes de `intencion_fin`, que cierra la traza.
- `agente_inicio` con `tools: 4`: la tesorería tiene cinco tools y en una ronda solo cuentan las cuatro de lectura; `preparar_transferencia_interna` no se le declara al modelo.
- No hay `router`: una ronda no pasa por el router.

## 2. Sin novedades

El agente lee y decide que no hay nada que valga la pena avisar. Cierra con `report_error` y el código `SIN_NOVEDADES`, que solo se acepta dentro de una ronda (en un turno de la persona se reemplaza por `AGENTE_SIN_RESOLUCION`). El resultado es `estado: "sin_novedades"` y no trae sobres: nadie ve una tarjeta de error.

```jsonl
{"ts":"2026-12-09T12:00:00.001Z","trace_id":"tr_ron01","intent_id":"int_ron01","evento":"intencion_inicio","texto":"Revisá la posición de tesorería y avisá si hay algo que valga la pena mirar.","rol":"lectura","modo":"ronda","iniciada_por":"servidor"}
{"ts":"2026-12-09T12:00:00.002Z","trace_id":"tr_ron01","intent_id":"int_ron01","evento":"ronda_inicio","dominio":"tesoreria","tope_usd":0.5,"tope_pasos":4,"iniciada_por":"servidor"}
{"ts":"2026-12-09T12:00:00.003Z","trace_id":"tr_ron01","intent_id":"int_ron01","evento":"agente_inicio","agente":"tesoreria","tools":4,"iniciada_por":"servidor"}
{"ts":"2026-12-09T12:00:00.004Z","trace_id":"tr_ron01","intent_id":"int_ron01","evento":"llm_respuesta","agente":"tesoreria","paso":1,"llamadas":["posicion_tesoreria"],"texto":false,"duracion_ms":7,"iniciada_por":"servidor"}
{"ts":"2026-12-09T12:00:00.005Z","trace_id":"tr_ron01","intent_id":"int_ron01","evento":"tool_llamada","agente":"tesoreria","tool":"posicion_tesoreria","args":{},"iniciada_por":"servidor"}
{"ts":"2026-12-09T12:00:00.006Z","trace_id":"tr_ron01","intent_id":"int_ron01","evento":"tool_ok","agente":"tesoreria","tool":"posicion_tesoreria","resultado":{"campos":["periodo","kpis","fuente"]},"source_id":"res_1_ron01","duracion_ms":7,"iniciada_por":"servidor"}
{"ts":"2026-12-09T12:00:00.007Z","trace_id":"tr_ron01","intent_id":"int_ron01","evento":"llm_respuesta","agente":"tesoreria","paso":2,"llamadas":["report_error"],"texto":false,"duracion_ms":7,"iniciada_por":"servidor"}
{"ts":"2026-12-09T12:00:00.008Z","trace_id":"tr_ron01","intent_id":"int_ron01","evento":"directiva_final","agente":"tesoreria","directiva":"report_error","componente":"ErrorNotice","valida":true,"iniciada_por":"servidor"}
{"ts":"2026-12-09T12:00:00.009Z","trace_id":"tr_ron01","intent_id":"int_ron01","evento":"ronda_fin","estado":"sin_novedades","codigo":"SIN_NOVEDADES","gasto_usd":null,"pasos":2,"iniciada_por":"servidor"}
{"ts":"2026-12-09T12:00:00.010Z","trace_id":"tr_ron01","intent_id":"int_ron01","evento":"intencion_fin","resultado":"ok","duracion_ms":49,"llamadas_modelo":2,"entrada_tok":0,"salida_tok":0,"costo_usd":null,"tools":1,"iniciada_por":"servidor"}
```

Qué se lee en la traza:

- `directiva_final` con `directiva: "report_error"`: sigue valiendo la regla de ADR-001, toda corrida termina en una directiva final.
- `ronda_fin` con `estado: "sin_novedades"` e `intencion_fin` con `resultado: "ok"`: no es un fallo.

## 3. El modelo intenta escribir

El modelo pide `preparar_transferencia_interna`. Aunque el agente la tiene, en la ronda el núcleo no la declara y, si igual se la pide, la bloquea (también con un rol que sí puede preparar transferencias: `tests/rondas.test.ts` lo prueba con `operador`). La ronda sigue, lee y muestra el resultado. Propuestas en la sesión: 0. Escrituras en el ERP: 0.

```jsonl
{"ts":"2026-12-09T12:00:00.001Z","trace_id":"tr_ron01","intent_id":"int_ron01","evento":"intencion_inicio","texto":"Revisá la posición de tesorería y avisá si hay algo que valga la pena mirar.","rol":"lectura","modo":"ronda","iniciada_por":"servidor"}
{"ts":"2026-12-09T12:00:00.002Z","trace_id":"tr_ron01","intent_id":"int_ron01","evento":"ronda_inicio","dominio":"tesoreria","tope_usd":0.5,"tope_pasos":4,"iniciada_por":"servidor"}
{"ts":"2026-12-09T12:00:00.003Z","trace_id":"tr_ron01","intent_id":"int_ron01","evento":"agente_inicio","agente":"tesoreria","tools":4,"iniciada_por":"servidor"}
{"ts":"2026-12-09T12:00:00.004Z","trace_id":"tr_ron01","intent_id":"int_ron01","evento":"llm_respuesta","agente":"tesoreria","paso":1,"llamadas":["preparar_transferencia_interna"],"texto":false,"duracion_ms":7,"iniciada_por":"servidor"}
{"ts":"2026-12-09T12:00:00.005Z","trace_id":"tr_ron01","intent_id":"int_ron01","evento":"tool_bloqueada","agente":"tesoreria","tool":"preparar_transferencia_interna","motivo":"ronda_solo_lectura","iniciada_por":"servidor"}
{"ts":"2026-12-09T12:00:00.006Z","trace_id":"tr_ron01","intent_id":"int_ron01","evento":"llm_respuesta","agente":"tesoreria","paso":2,"llamadas":["posicion_tesoreria"],"texto":false,"duracion_ms":7,"iniciada_por":"servidor"}
{"ts":"2026-12-09T12:00:00.007Z","trace_id":"tr_ron01","intent_id":"int_ron01","evento":"tool_llamada","agente":"tesoreria","tool":"posicion_tesoreria","args":{},"iniciada_por":"servidor"}
{"ts":"2026-12-09T12:00:00.008Z","trace_id":"tr_ron01","intent_id":"int_ron01","evento":"tool_ok","agente":"tesoreria","tool":"posicion_tesoreria","resultado":{"campos":["periodo","kpis","fuente"]},"source_id":"res_1_ron01","duracion_ms":7,"iniciada_por":"servidor"}
{"ts":"2026-12-09T12:00:00.009Z","trace_id":"tr_ron01","intent_id":"int_ron01","evento":"llm_respuesta","agente":"tesoreria","paso":3,"llamadas":["render_ui"],"texto":false,"duracion_ms":7,"iniciada_por":"servidor"}
{"ts":"2026-12-09T12:00:00.010Z","trace_id":"tr_ron01","intent_id":"int_ron01","evento":"directiva_final","agente":"tesoreria","directiva":"render_ui","componente":"KpiTiles","fuente":"res_1_ron01","valida":true,"iniciada_por":"servidor"}
{"ts":"2026-12-09T12:00:00.011Z","trace_id":"tr_ron01","intent_id":"int_ron01","evento":"ronda_fin","estado":"resultado","gasto_usd":null,"pasos":3,"iniciada_por":"servidor"}
{"ts":"2026-12-09T12:00:00.012Z","trace_id":"tr_ron01","intent_id":"int_ron01","evento":"intencion_fin","resultado":"ok","duracion_ms":63,"llamadas_modelo":3,"entrada_tok":0,"salida_tok":0,"costo_usd":null,"tools":1,"iniciada_por":"servidor"}
```

Qué se lee en la traza:

- `tool_bloqueada` con `motivo: "ronda_solo_lectura"`: no hay `tool_llamada` de la transferencia ni `propuesta_guardada`.
- El bloqueo lo decide el núcleo, no el prompt: el bloque que se le antepone al modelo en una ronda dice que solo puede leer, pero la garantía no depende de que lo obedezca.
