# Stock

Existencias, artículos bajo el mínimo y ajustes de inventario.

Playbook: [`agentes/stock/playbook.md`](../../examples/erp-sintetico/src/agentes/stock/playbook.md). Código: [`agente.ts`](../../examples/erp-sintetico/src/agentes/stock/agente.ts).

## Tools

- Lectura: `buscar_articulos`, `listar_stock`, `obtener_articulo`.
- Escritura: `preparar_ajuste_stock`. Solo arma la propuesta; la confirma la persona desde la pantalla (`confirmar_ajuste_stock`, que el agente no tiene). Pueden prepararla los roles operador, supervisor y gerente.

## Componentes

`DataTable`, `DetailCard`, `ConfirmationCard`, `FormCard`, más los comunes (`Clarification`, `ErrorNotice`, `StatusToast`).

## Qué le podés pedir

> qué artículos están bajo el mínimo

Ve la lista de artículos con existencia menor al mínimo (`DataTable`). No pide confirmación.

> cuánto stock hay de teclados

Ve la ficha del artículo (`DetailCard`). No pide confirmación.

> ajustá el stock del teclado mecánico a 12 unidades por conteo físico

Ve la propuesta de ajuste para revisar (`ConfirmationCard`). Pide la confirmación de quien lo pidió; no hace falta un supervisor.

> ajustá el stock de accesorios

Si el nombre calza con varios artículos, el agente no elige: pregunta cuál (`Clarification`).

> ajustá el stock del teclado a 12

Si falta el motivo, el agente lo pide en un formulario y no lo inventa (`FormCard`).

> ajustá el stock del escritorio gamer a 3 por conteo

Si no hay ningún artículo con ese nombre, avisa que no lo encontró (`ErrorNotice`) y no prepara nada.

## Especialista

El área tiene un especialista de existencias (`stock`) que corre su ronda por su cuenta, sin persona y de solo lectura, con la herramienta `sugerir_recomendaciones_stock`. Detecta dos situaciones, con hasta tres recomendaciones por situación:

- `sin_existencia`: un artículo con existencia cero (prioridad alta).
- `cobertura_baja`: un artículo con existencia cuya cobertura, existencia dividida por su demanda diaria promedio, es menor a 3 días (prioridad media; el que no tiene existencia sale solo como `sin_existencia`).

Al aceptar, se abre la ficha del artículo (`obtener_articulo`): no prepara nada. El especialista habla de lo que falta hoy y no de órdenes de compra, que son tema del especialista de compras. Su memoria es propia: lo que la persona descarta no vuelve a recomendarse durante el plazo de silencio.
