# Ejemplo: un grafo de LangGraph.js con proponer/confirmar

[English](#english) | **Español**

Muestra que el patrón [proponer/confirmar](../../docs/patron-proponer-confirmar.md) no depende del orquestador propio de este repositorio: un grafo de [LangGraph.js](https://docs.langchain.com/oss/javascript/langgraph/interrupts) puede ser el "agente", y la confirmación sigue pasando por el `Confirmador`, sin que el token ni la credencial entren al estado del grafo (que LangGraph guarda en su checkpointer). La comparación completa está en [docs/comparacion-langgraph.md](../../docs/comparacion-langgraph.md).

No usa modelo, red ni claves: el ERP es el sintético de [`examples/erp-sintetico`](../erp-sintetico), en memoria.

## Cómo correrlo

```bash
npm run ejemplo:langgraph   # camino feliz, imprime cada paso (sin token ni credencial)
npx vitest run examples/langgraph
```

## Flujo

```
START
  |
  v
preparar          pide la propuesta a la sesion (sesion.comando, modo directo)
  |               estado: proposal_id, titulo, total (del servidor), step_up
  |               afuera del estado: alMostrar(sobre) -> la pantalla recibe el token
  v
esperar_persona   interrupt({ resumen sin token })   <- el grafo se pausa
  |
  |   pantalla --ui.action confirmar (token, clave, credencial)--> sesion --> Confirmador --> ERP
  |   pantalla --Command({ resume: { desenlace, proposal_id } })--> grafo
  v
cerrar            compara lo que avisó la pantalla con lo que registró la sesión
  |               estado: desenlace = confirmada | cancelada | inconsistente
  v
END
```

## Por qué la confirmación no viaja por el valor de `resume`

El estado del grafo y el valor de `resume` pasan por el checkpointer, que guarda una foto por paso. Si el token o la credencial viajaran ahí, quedarían persistidos. Por eso la pantalla confirma directo contra la sesión (`sesion.manejar` con el `ui.action`) y recién después reanuda el grafo con un valor sin secretos. `preparar` y `esperar_persona` son nodos separados porque, al reanudar, LangGraph vuelve a ejecutar el nodo pausado desde el inicio y `preparar` no debe repetirse.

## Archivos

- `src/grafo.ts`: el `StateGraph` (`crearGrafo`) y `reanudar`.
- `src/escenario.ts`: ERP sintético + sesión + grafo, y la "pantalla" que confirma o cancela.
- `src/demo.ts`: el camino feliz.
- `tests/grafo.test.ts`: camino feliz, el checkpoint sin secretos, credencial incorrecta, cancelación, doble toque, `preparar` una sola vez y sin red.

## English

This example shows that the [propose/confirm pattern](../../docs/propose-confirm-pattern.md) does not depend on this repository's own orchestrator: a [LangGraph.js](https://docs.langchain.com/oss/javascript/langgraph/interrupts) graph can be the agent while the confirmation still goes through the `Confirmador`, and neither the token nor the credential enters the graph state (which LangGraph persists in its checkpointer). The graph has three nodes (`preparar`, `esperar_persona`, `cerrar`) and a `MemorySaver`. The screen confirms directly against the session, and only then resumes the graph with a value that carries no secrets. No model, network or keys are used. Run it with `npm run ejemplo:langgraph`. Comparison: [docs/langgraph-comparison.md](../../docs/langgraph-comparison.md).
