# LangGraph and propose/confirm: what each one solves and how they combine

**English** | [Español](comparacion-langgraph.md)

They are not alternatives. [LangGraph](https://docs.langchain.com/oss/javascript/langgraph/interrupts) (and LangChain) provides an agent runtime: graph, state, persistence, pause and resume. `agentic-erp-core` defines the contract and the confirmation path for ERP writes: what gets proposed, who computes the amount, what the model sees and how the confirmation travels. Pausing a graph and authenticating a confirmation solve different problems, and they can be used together: the example [`examples/langgraph`](../examples/langgraph/README.md) shows it with code that runs in memory and without network. Identifiers in the code (`preparar_*` = prepare, `confirmar_*` = confirm, `Confirmador`, `Orquestador`, `Sesion`) are in Spanish.

## What the LangGraph and LangChain documentation says

Facts read in their documentation on 05/12/2026 (DD/MM/YYYY). Nothing is added from memory; if the documentation has changed, what it says today prevails.

- `interrupt(value)` pauses the graph. It requires a checkpointer and a `thread_id`; the value must be serializable and reaches the caller in `__interrupt__`. The graph resumes with `new Command({ resume })`, and the `resume` value becomes the return value of `interrupt()`. Source: https://docs.langchain.com/oss/javascript/langgraph/interrupts (read on 05/12/2026).
- On resume, the node runs again from its start, not from the `interrupt` line; that is why the documentation asks for effects before the `interrupt` to be idempotent or placed in another node. Same source (05/12/2026).
- After a long pause, the documentation recommends re-reading external state (price, inventory, policy) before the effect. Same source (05/12/2026).
- The checkpointer saves a snapshot of the state per step, organized by thread. Production implementations exist on Postgres, MongoDB and Redis, and `MemorySaver` is for testing. Source: https://docs.langchain.com/oss/javascript/langgraph/persistence (read on 05/12/2026).
- On those two pages we did not find, as of 05/12/2026, specific guidance on secrets or credentials in interrupt and resume values. This is an absence observed on that date, not a criticism: the documentation describes the mechanism, and what goes into those values is up to whoever builds the graph.
- LangChain offers a human-in-the-loop middleware configurable per tool, with the decisions `approve`, `edit`, `reject` and `respond`; `edit` lets the reviewer change the arguments of the call. Source: https://docs.langchain.com/oss/javascript/langchain/human-in-the-loop (read on 05/12/2026).
- In LangChain, tools receive data the model does not see through the runtime context (`runtime.context`). Source: https://docs.langchain.com/oss/javascript/langchain/runtime (read on 05/12/2026).
- Licenses: `@langchain/langgraph` and `@langchain/core` are MIT according to the npm registry (05/12/2026).

## What this repository does

Every ERP write is split into `preparar_*` and `confirmar_*`. The model only calls `preparar_*`; only the `Confirmador` calls `confirmar_*`, when the person sends a confirmation `ui.action`. The ERP server computes the amounts, the confirmation token never reaches the model or the traces, and a step-up credential travels from the screen to the server. The details, with code, are in [Propose/confirm pattern](propose-confirm-pattern.md), [ADR-001](adr/ADR-001-principios.md) (in Spanish) and [`CONTRACT.md`](../packages/mcp-contract/CONTRACT.md).

## Approving an action versus propose and confirm

The left column only contains what the pages cited above say; where those pages set no rule, the cell says so. The right column was checked against this repository's code and documents.

| | Approving an action (LangGraph / LangChain) | Propose and confirm (this repository) |
|---|---|---|
| Where the proposal lives | In the value the graph passes to `interrupt(value)`: serializable, it reaches the caller in `__interrupt__` and sits in the thread's checkpoint. | On the ERP server, which stores it when `preparar_*` runs; the orchestrator keeps it in the session's `ProposalStore`. |
| Who computes the amount | The pages read set no rule: it depends on what the graph puts in the value. With the middleware, `edit` lets the reviewer change the call's arguments. | The ERP server. The screen is hydrated from its output and whatever the model writes in those fields is discarded; on confirmation the stored proposal is applied, never data that arrives with the confirmation. |
| What the model sees | Tools can receive data the model does not see through `runtime.context`. What goes into the `interrupt` value is decided by the graph. | What `ProposalStore.paraLlm` returns: no token, no secrets. The model does not even have `confirmar_*` tools: the agent registry and the `AgentRunner` prevent it. |
| How the approval travels | Through the `resume` value (`new Command({ resume })`), which becomes the return value of `interrupt()`. The middleware offers `approve`, `edit`, `reject` and `respond`. | Through a `ui.action` from the screen to the session, with the confirmation token, an idempotency key and, if the proposal asks for it, the step-up authorization. It does not go through the model. |
| What is persisted | A snapshot of the state per step, organized by thread. `MemorySaver` is for testing; for production there are implementations on Postgres, MongoDB and Redis. | The session snapshot (`almacenSesiones`, ADR-003): the token only as a hash and no credential. The in-memory `ProposalStore` is the default; with several instances you need your own store. |
| What happens on resume | The paused node runs again from its start. Effects before the `interrupt` must be idempotent or live in another node; after a long pause, re-read external state. | The agent's run has already finished when the card is shown: nothing is suspended. On confirmation the `Confirmador` checks validity, token and expiry, and calls `confirmar_*` with the stored proposal. |
| Idempotency | Asked of whoever builds the graph, for whatever comes before the `interrupt`. | `confirmar_*` takes an `idempotency_key`; if the screen sends none, the `Confirmador` derives it from the person, the tenant and the proposal. Repeating returns the same result without repeating the effect. |
| Step-up | This comparison did not survey anything equivalent on the cited pages. | A proposal can require a `motivo` (reason), a `supervisor` authorization (user and credential), or both. The server verifies it; a correctable rejection does not consume the proposal. |

## Using them together

The graph can be the agent while the confirmation keeps going through the `Confirmador`. [`examples/langgraph`](../examples/langgraph/README.md) builds a three-node `StateGraph` (`preparar`, `esperar_persona`, `cerrar`) with a `MemorySaver`:

1. `preparar` asks the session for the proposal through direct mode (`sesion.comando`). Only the `proposal_id`, the title, the total computed by the server and the step-up level go into the graph state. The full envelope, which carries the token for the screen, is handed over outside the state.
2. `esperar_persona` calls `interrupt` with that summary. It is a separate node on purpose: on resume LangGraph re-runs the node from its start, and `preparar` must not run again.
3. The screen confirms directly against the session (`sesion.manejar` with the `ui.action`); the `Confirmador` verifies and the server writes. Only then is the graph resumed, with a value that carries no secrets: `{ desenlace, proposal_id }` (`desenlace` = outcome).
4. `cerrar` leaves the outcome in the state, first checking what the screen reported against what the session recorded.

The checkpointer saves a snapshot of the state per step, and those pages have no guidance on what to put in the state or in `resume`. As a precaution, the example assumes that anything that passes through them may end up persisted, which is why the confirmation does not travel through those values. The example's tests serialize everything the `MemorySaver` stored and verify that neither the token nor the credential appears.

Two notes for production:

- There are two stores: the graph's checkpointer and the session's (`almacenSesiones`, ADR-003). If the graph resumes in another process, the session must be resumed too (`Orquestador.retomar`), and the screen must keep the token it received, because the session snapshot only holds its hash.
- The example uses `MemorySaver` and an in-memory synthetic ERP: it is there to show the shape, not to operate.

## Where to go next

- [`examples/langgraph`](../examples/langgraph/README.md): the example and its tests.
- [Propose/confirm pattern](propose-confirm-pattern.md) and [ADR-001](adr/ADR-001-principios.md).
- [ADR-003: Session persistence](adr/ADR-003-persistencia-de-sesiones.md), which already contrasts a LangGraph checkpoint with the session snapshot (in Spanish).
