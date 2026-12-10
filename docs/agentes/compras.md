# Compras

Proveedores, órdenes de compra y qué reponer.

Playbook: [`agentes/compras/playbook.md`](../../examples/erp-sintetico/src/agentes/compras/playbook.md). Código: [`agente.ts`](../../examples/erp-sintetico/src/agentes/compras/agente.ts).

## Tools

- Lectura: `listar_proveedores`, `listar_ordenes_compra`, `sugerir_compra`, `buscar_articulos`, `obtener_articulo`.
- Escritura: `preparar_orden_compra`. Solo arma la propuesta; la confirma la persona desde la pantalla (`confirmar_orden_compra`, que el agente no tiene). Cada orden es de un solo proveedor. Pueden prepararla los roles supervisor y gerente; un operador recibe un aviso de permisos.

## Componentes

`DataTable`, `ConfirmationCard`, `FormCard`, más los comunes (`Clarification`, `ErrorNotice`, `StatusToast`).

## Qué le podés pedir

> qué tengo que comprar

Ve la compra sugerida según los artículos bajo el mínimo (`DataTable`). No pide confirmación.

> las órdenes de compra pendientes

Ve las órdenes existentes (`DataTable`). No pide confirmación.

> qué proveedores tenemos

Ve los proveedores con su plazo de entrega (`DataTable`). No pide confirmación.

> sugerime la compra a Tecnoparts

Ve la sugerencia acotada a ese proveedor (`DataTable`). No pide confirmación.

> mostrame lo que hay bajo mínimo y qué tendría que comprar

Toca dos áreas: primero stock y después compras, en ese orden. Ve la tabla de la compra sugerida (`DataTable`).

> armame la orden de compra de los teclados a Tecnoparts, 18 unidades

Ve la orden propuesta para revisar (`ConfirmationCard`). Pide la confirmación de quien la armó (supervisor o gerente); las cantidades las dice la persona, el agente no las calcula.

## Especialista

El área tiene un especialista de reposición (`compras`) que corre su ronda por su cuenta, sin persona y de solo lectura, con la herramienta `sugerir_recomendaciones_compras`. Detecta dos situaciones, con hasta tres recomendaciones por situación:

- `reposicion_sin_orden`: un artículo bajo su mínimo que no figura en ninguna orden de compra pendiente. Prioridad alta si no queda existencia y media si queda algo. La cantidad y el costo salen de `sugerir_compra`. Al aceptar, se prepara una orden de compra al proveedor del artículo con esa cantidad; la confirmación sigue siendo de la persona.
- `orden_demorada`: una orden pendiente que superó el plazo de entrega de su proveedor (prioridad media). Al aceptar, se abre la lectura de las órdenes pendientes.

El especialista habla de qué pedir y a quién; la existencia de hoy es tema del especialista de stock. Su memoria es propia: lo que la persona descarta no vuelve a recomendarse durante el plazo de silencio.
