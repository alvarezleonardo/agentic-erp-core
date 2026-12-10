# Ventas

Ventas y análisis. El agente solo lee datos: no hay nada para confirmar.

Playbook: [`agentes/ventas/playbook.md`](../../examples/erp-sintetico/src/agentes/ventas/playbook.md). Código: [`agente.ts`](../../examples/erp-sintetico/src/agentes/ventas/agente.ts).

## Tools

Todas de lectura: `listar_metricas`, `consultar_metrica`, `serie_metrica`, `resumen_ventas`, `ranking_productos`, `detectar_anomalias`. Para el especialista, `sugerir_recomendaciones_ventas`. No tiene `preparar_*` ni `confirmar_*`.

## Componentes

`KpiTiles`, `DataTable`, `TrendChart`, `Recommendation` (solo en la ronda del especialista), más los comunes (`Clarification`, `ErrorNotice`, `StatusToast`).

## Especialista

Corre rondas de solo lectura sobre `sugerir_recomendaciones_ventas`, que usa la misma detección de anomalías de ventas (`detectar_anomalias`). Detecta una situación, `caida_de_ventas`: un día de los últimos 14 (contando hoy) cuyas ventas quedaron por debajo del 60 % de la mediana de ese mismo día de la semana en las cuatro semanas anteriores. La prioridad es alta por debajo del 40 % y media entre el 40 % y el 60 %. Emite como máximo las tres más graves (primero la prioridad, después la mayor caída), con evidencia (vendido, mediana y fecha). Con los datos de ejemplo emite una: la caída del 24/03/2026 (552,00 contra 2.213,50 esperados). Ventas no escribe: al aceptar, la persona va a `resumen_ventas` de ese día por artículo. No recomienda los picos de ventas.

## Qué le podés pedir

Si la persona no dice el período, el agente usa el mes en curso hasta la fecha de referencia del negocio. Ninguna de estas frases pide confirmación.

> cuánto vendimos este mes

Ve indicadores con la comparación contra el período anterior (`KpiTiles`).

> cómo venimos de margen en febrero

Ve el margen bruto del mes comparado con el anterior (`KpiTiles`).

> los 5 artículos más vendidos del trimestre

Ve el ranking en una tabla (`DataTable`).

> ventas por canal esta semana

Ve el desglose por canal en una tabla (`DataTable`). Las semanas van de lunes a domingo.

> cómo evolucionaron las ventas de marzo

Ve la evolución en el tiempo (`TrendChart`).

> hay algo raro en lo que va del año

Ve los hallazgos de anomalías en una tabla, cada uno con el porqué de la regla (`DataTable`).
