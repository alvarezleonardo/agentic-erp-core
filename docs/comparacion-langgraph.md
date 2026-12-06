# LangGraph y proponer/confirmar: qué resuelve cada uno y cómo se combinan

[English](langgraph-comparison.md) | **Español**

No son alternativas. [LangGraph](https://docs.langchain.com/oss/javascript/langgraph/interrupts) (y LangChain) ofrece el runtime de un agente: grafo, estado, persistencia, pausa y reanudación. `agentic-erp-core` define el contrato y el camino de confirmación para escrituras en un ERP: qué se propone, quién calcula el monto, qué ve el modelo y por dónde se confirma. Una pausa del grafo y una confirmación autenticada resuelven problemas distintos, y se pueden usar juntas: el ejemplo [`examples/langgraph`](../examples/langgraph/README.md) lo muestra con código que corre en memoria y sin red.

## Qué dice la documentación de LangGraph y LangChain

Hechos leídos en su documentación el 05/12/2026. No se agrega nada de memoria; si la documentación cambió, vale lo que diga hoy.

- `interrupt(value)` pausa el grafo. Requiere un checkpointer y un `thread_id`; el valor debe ser serializable y llega al llamador en `__interrupt__`. Se reanuda con `new Command({ resume })` y el valor de `resume` pasa a ser el retorno de `interrupt()`. Fuente: https://docs.langchain.com/oss/javascript/langgraph/interrupts (leída el 05/12/2026).
- Al reanudar, el nodo se ejecuta de nuevo desde el inicio, no desde la línea del `interrupt`; por eso la documentación pide que los efectos anteriores al `interrupt` sean idempotentes o estén en otro nodo. Misma fuente (05/12/2026).
- Después de una pausa larga, la documentación recomienda releer el estado externo (precio, inventario, política) antes del efecto. Misma fuente (05/12/2026).
- El checkpointer guarda una foto del estado por paso, organizada por thread. Hay implementaciones para producción sobre Postgres, MongoDB y Redis, y `MemorySaver` es para pruebas. Fuente: https://docs.langchain.com/oss/javascript/langgraph/persistence (leída el 05/12/2026).
- En esas dos páginas no encontramos, al 05/12/2026, una guía específica sobre secretos o credenciales en los valores de interrupt y de resume. Es una ausencia observada en esa fecha, no una crítica: la documentación describe el mecanismo, y qué se pone en esos valores lo decide quien arma el grafo.
- LangChain ofrece un middleware de human-in-the-loop configurable por tool, con las decisiones `approve`, `edit`, `reject` y `respond`; `edit` permite a quien revisa cambiar los argumentos de la llamada. Fuente: https://docs.langchain.com/oss/javascript/langchain/human-in-the-loop (leída el 05/12/2026).
- En LangChain, las tools reciben datos que el modelo no ve por el contexto de ejecución (`runtime.context`). Fuente: https://docs.langchain.com/oss/javascript/langchain/runtime (leída el 05/12/2026).
- Licencias: `@langchain/langgraph` y `@langchain/core` son MIT según el registro de npm (05/12/2026).

## Qué hace este repositorio

Cada escritura del ERP se parte en `preparar_*` y `confirmar_*`. El modelo solo llama a `preparar_*`; solo el `Confirmador` llama a `confirmar_*`, cuando la persona manda un `ui.action` de confirmación. El servidor del ERP calcula los montos, el token de confirmación no llega al modelo ni a las trazas, y la credencial de un step-up viaja de la pantalla al servidor. El detalle, con código, está en [Patrón proponer/confirmar](patron-proponer-confirmar.md), [ADR-001](adr/ADR-001-principios.md) y [`CONTRACT.md`](../packages/mcp-contract/CONTRACT.md).

## Aprobar una acción frente a proponer y confirmar

La columna de la izquierda solo contiene lo que dicen las páginas citadas arriba; donde esas páginas no fijan una regla, la celda lo dice. La de la derecha se verificó en el código y los documentos de este repositorio.

| | Aprobar una acción (LangGraph / LangChain) | Proponer y confirmar (este repositorio) |
|---|---|---|
| Dónde vive la propuesta | En el valor que el grafo pasa a `interrupt(value)`: serializable, llega al llamador en `__interrupt__` y queda en el checkpoint del thread. | En el servidor del ERP, que la guarda al ejecutar `preparar_*`; el orquestador la mantiene en el `ProposalStore` de la sesión. |
| Quién calcula el monto | Las páginas leídas no fijan una regla: depende de lo que el grafo ponga en el valor. Con el middleware, `edit` permite a quien revisa cambiar los argumentos de la llamada. | El servidor del ERP. La pantalla se hidrata desde su salida y se descarta lo que el modelo escriba en esos campos; al confirmar se aplica la propuesta guardada, nunca datos que vengan en la confirmación. |
| Qué ve el modelo | Las tools pueden recibir datos que el modelo no ve por `runtime.context`. Qué entra en el valor de `interrupt` lo decide el grafo. | Lo que devuelve `ProposalStore.paraLlm`: sin token ni secretos. El modelo ni siquiera tiene tools `confirmar_*`: el registro de agentes y el `AgentRunner` lo impiden. |
| Cómo viaja la aprobación | Por el valor de `resume` (`new Command({ resume })`), que pasa a ser el retorno de `interrupt()`. El middleware ofrece `approve`, `edit`, `reject` y `respond`. | Por un `ui.action` de la pantalla a la sesión, con el token de confirmación, una clave de idempotencia y, si la propuesta lo pide, la autorización del step-up. No pasa por el modelo. |
| Qué se persiste | Una foto del estado por paso, organizada por thread. `MemorySaver` es para pruebas; para producción hay implementaciones sobre Postgres, MongoDB y Redis. | La foto de la sesión (`almacenSesiones`, ADR-003): el token solo como hash y sin la credencial. El `ProposalStore` en memoria es el valor por defecto; con varias instancias hace falta un almacén propio. |
| Qué pasa al reanudar | El nodo pausado se ejecuta de nuevo desde el inicio. Los efectos previos al `interrupt` deben ser idempotentes o estar en otro nodo; tras una pausa larga conviene releer el estado externo. | La corrida del agente ya terminó cuando se muestra la tarjeta: no hay nada suspendido. Al confirmar, el `Confirmador` verifica vigencia, token y expiración, y llama a `confirmar_*` con la propuesta guardada. |
| Idempotencia | Se pide a quien arma el grafo, para lo que quede antes del `interrupt`. | `confirmar_*` recibe una `idempotency_key`; si la pantalla no manda una, el `Confirmador` la deriva de la persona, el tenant y la propuesta. Repetir devuelve el mismo resultado sin repetir el efecto. |
| Step-up | Esta comparación no relevó nada equivalente en las páginas citadas. | La propuesta puede exigir un `motivo`, la autorización de un `supervisor` (usuario y credencial) o ambos. Lo verifica el servidor; un rechazo corregible no consume la propuesta. |

## Usarlos juntos

El grafo puede ser el agente y la confirmación seguir pasando por el `Confirmador`. [`examples/langgraph`](../examples/langgraph/README.md) arma un `StateGraph` de tres nodos (`preparar`, `esperar_persona`, `cerrar`) con un `MemorySaver`:

1. `preparar` pide la propuesta a la sesión por el modo directo (`sesion.comando`). Al estado del grafo van solo el `proposal_id`, el título, el total que calculó el servidor y el nivel de step-up. El sobre completo, que trae el token para la pantalla, se entrega por fuera del estado.
2. `esperar_persona` llama a `interrupt` con ese resumen. Está en un nodo aparte a propósito: al reanudar, LangGraph repite el nodo desde el inicio, y `preparar` no debe volver a ejecutarse.
3. La pantalla confirma directo contra la sesión (`sesion.manejar` con el `ui.action`); el `Confirmador` verifica y el servidor escribe. Recién después se reanuda el grafo con un valor sin secretos: `{ desenlace, proposal_id }`.
4. `cerrar` deja el desenlace en el estado, comprobando antes lo que la pantalla avisó contra lo que la sesión registró.

El checkpointer guarda una foto del estado por paso, y no hay una guía en esas páginas sobre qué conviene poner en el estado o en `resume`. Por prudencia, el ejemplo da por hecho que todo lo que pase por ahí puede quedar persistido, y por eso la confirmación no viaja por esos valores. Las pruebas del ejemplo serializan todo lo que guarda el `MemorySaver` y verifican que no aparecen ni el token ni la credencial.

Dos notas para llevarlo a producción:

- Hay dos almacenes: el checkpointer del grafo y el de la sesión (`almacenSesiones`, ADR-003). Si el grafo se reanuda en otro proceso, la sesión también tiene que retomarse (`Orquestador.retomar`), y la pantalla tiene que conservar el token que recibió, porque la foto de la sesión solo guarda su hash.
- El ejemplo usa `MemorySaver` y un ERP sintético en memoria: sirve para entender la forma, no para operar.

## Dónde seguir

- [`examples/langgraph`](../examples/langgraph/README.md): el ejemplo y sus pruebas.
- [Patrón proponer/confirmar](patron-proponer-confirmar.md) y [ADR-001](adr/ADR-001-principios.md).
- [ADR-003: Persistencia de sesiones](adr/ADR-003-persistencia-de-sesiones.md), que ya contrasta el checkpoint de LangGraph con la foto de la sesión.
