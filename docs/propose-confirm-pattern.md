# The propose/confirm pattern: AI agents that can touch an ERP without touching the money

**English** | [Español](patron-proponer-confirmar.md)

This page explains, with real code from `agentic-erp-core`, how to give an AI agent access to an ERP (through MCP, the Model Context Protocol) without letting the model move money or confirm anything on its own. It is the pattern the rest of the repository stands on: [ADR-001](adr/ADR-001-principios.md) (in Spanish) sets it as a principle and the tests verify it. Identifiers in the code (`preparar_*` = prepare, `confirmar_*` = confirm, `Confirmador`, `Orquestador`) are in Spanish.

## The problem

An agent backed by a language model can read the ERP and assemble an action, but it can also be wrong, invent a figure, or be fooled by text it reads (prompt injection). If the same tool that "builds" a payment also executes it, any of those mistakes ends in money moved.

The pattern cuts that path: **the model proposes, the server computes, the person decides.**

## The rule

Every ERP write is exposed as a pair of tools:

- `preparar_X` (prepare): validates, computes and **stores** a proposal on the server side. It has no side effects.
- `confirmar_X` (confirm): applies the stored proposal. It requires the confirmation token and an idempotency key.

And a single access rule holds:

1. **The model may only call `preparar_*`** (and read tools). Never `confirmar_*`.
2. **Only the `Confirmador` calls `confirmar_*`**, and only when the person sends an explicit confirmation `ui.action` from the screen.

This is not an instruction in the prompt: it is a mechanism in the code.

- `definirAgente` rejects an agent that declares a `confirmar_*` tool ([`packages/core/src/agentes.ts`](../packages/core/src/agentes.ts)):

  ```ts
  const confirmar = def.tools.filter((t) => t.startsWith('confirmar_'));
  if (confirmar.length) throw new Error(`El agente ${def.nombre} no puede llamar ${confirmar.join(', ')}: las confirmaciones las hace la persona`);
  ```

- If the model invents a `confirmar_*` call anyway, the `AgentRunner` blocks it and does not run it ([`packages/core/src/AgentRunner.ts`](../packages/core/src/AgentRunner.ts)):

  ```ts
  // Los confirmar_* no existen para el modelo: los llama solo el orquestador tras un toque humano.
  if (esConfirmar(call.name)) return bloqueada('confirmar_no_expuesto', 'Ese tool no está disponible: las confirmaciones las hace la persona tocando el botón en pantalla.');
  ```

  (The comment reads: "`confirmar_*` do not exist for the model: only the orchestrator calls them, after a human tap." The message tells the model that confirmations are made by the person tapping the button on screen.)

- In direct mode (the surface sends a `comando` instead of text), a `confirmar_*` is also always rejected; a `preparar_*` by command only builds the proposal ([`packages/core/src/Orquestador.ts`](../packages/core/src/Orquestador.ts)).

## Flow

```mermaid
sequenceDiagram
    actor P as Person
    participant S as Surface (screen)
    participant O as Orquestador
    participant M as Model (LLM)
    participant PS as ProposalStore
    participant C as Confirmador
    participant E as ERP MCP server

    P->>S: "register a cash withdrawal of 85 for cleaning"
    S->>O: user.input
    O->>M: context + read tools and preparar_* tools
    M->>O: call to preparar_movimiento_caja
    O->>E: preparar_movimiento_caja
    E-->>O: proposal_id, confirmation_token, expira_en, total (computed by the server)
    O->>PS: stores the proposal (the token stays only here)
    O->>M: output without token or secrets
    M->>O: render_ui(ConfirmationCard, proposal_id)
    O->>S: ui.render (amount hydrated from the server, not from the model)
    P->>S: taps "Confirm" (and, if required, supervisor credential and reason)
    S->>O: ui.action "confirmar" + token + idempotency key
    O->>C: confirmar(proposal, token, authorization)
    C->>PS: checks the proposal is open, the token and expiry
    C->>E: confirmar_movimiento_caja
    E-->>C: confirmed (idempotent if repeated)
    C-->>S: result
```

The model takes part only up to the `ConfirmationCard`. The confirmation arrow comes from the screen.

## Guarantees that exist in the code

Each point was checked against the repository code; the end-to-end security test file is [`tests/seguridad.test.ts`](../tests/seguridad.test.ts).

**The model does not see the token or the credential.** The `confirmation_token` lives in the `ProposalStore`; whatever is handed to the model goes through `ProposalStore.paraLlm`, which strips secrets ([`packages/core/src/ProposalStore.ts`](../packages/core/src/ProposalStore.ts)). A step-up credential travels from the screen to the server inside `confirmar_*` and does not enter the traces. Contract conformance also rejects fields named like secrets outside `confirmar_*` tools ([`packages/mcp-contract/src/conformidad.ts`](../packages/mcp-contract/src/conformidad.ts)).

**The server sets the amounts.** `preparar_*` returns a `total` and line amounts computed by the server; the `Compositor` hydrates the screen from that output and discards whatever the model writes in those fields or in a `speech` containing figures (ADR-001, principle 2). On confirmation, the server applies the effect of the **stored proposal**, never data that arrives in the confirmation ([`CONTRACT.md`](../packages/mcp-contract/CONTRACT.md), section 4).

**Idempotency.** `confirmar_*` receives an `idempotency_key`. If the surface does not send one, the `Confirmador` derives it from the person, the tenant and the proposal (`claveIdempotencia`), so a double tap never executes twice. Repeating the confirmation with the same key returns the same result with `idempotente: true`; the same key with a different input is rejected with `PARAMETRO_INVALIDO`. The `@agentic-erp/mcp-contract` kit includes `consultarIdempotencia` and `registrarIdempotencia` ([`packages/mcp-contract/src/kit.ts`](../packages/mcp-contract/src/kit.ts)).

**Expiry.** Every proposal carries `expira_en`. The `Confirmador` rejects an expired proposal with `PROPUESTA_EXPIRADA`, and it cannot be revived: it has to be prepared again. The synthetic ERP expires proposals after 10 minutes by default (`vigenciaMin`, in `examples/erp-sintetico/src/erp.ts`); this is configurable.

**Random token, compared in constant time.** `emitirToken()` generates a random token with the `cft_` prefix and `tokenCoincide` compares it in constant time. A confirmation using another proposal's token is rejected (`TOKEN_INVALIDO`).

**One proposal per intent and tool.** When a new proposal for the same intent and tool is stored, the previous open one becomes `reemplazada` (replaced); cancelling or dismissing abandons it. Only an open proposal can be confirmed (`PROPUESTA_NO_VIGENTE` otherwise).

**The model learns what happened, without the data.** The confirmation comes from the screen and the model never sees it, so `MemoriaSesion` records the outcome of each proposal (`confirmada`, `cancelada`, `vencida`, `rechazada` or `abandonada`) and adds it to the context of the next intent as `Propuestas recientes: preparar_x prop_0001 confirmada.`. Only the tool, the id and the outcome travel, never amounts, reasons, users, credentials or tokens. A correctable rejection (wrong credential, missing authorization, no answer from the server) records nothing because the proposal stays open. The shared prompt tells the agent that only `confirmada` was carried out ([`packages/core/src/memoria.ts`](../packages/core/src/memoria.ts)).

**Step-up.** A proposal can additionally require a reason (`motivo`), the authorization of a `supervisor` (user and credential of another person with a higher role) or both. The orchestrator only checks that nothing is missing and passes to the server what the level asks for; who may authorize, and whether the credential is correct, is decided by the server. A rejection for missing step-up or a wrong credential does not consume the proposal: it can be retried.

**Proposal integrity (example ERP).** The synthetic ERP stores a `hashPayload` of the effect when preparing and recomputes it on confirmation; if it does not match, it rejects with `PROPUESTA_ALTERADA`. It also lets only the person who prepared the proposal confirm it. These two are decisions of the example server, not of the core.

**An autonomous round opens no new path.** The core can run an agent with no person (`Sesion.correrRonda`; the treasury example triggers it with `correrRondaTesoreria`). That run is read-only by construction: the model is not given any `preparar_*` tool and, if it calls one anyway, it is blocked with `tool_bloqueada` (`ronda_solo_lectura`), so there is never a `propuesta_guardada` or anything to confirm. It cannot show a `ConfirmationCard`. Every one of its trace events carries `iniciada_por: "servidor"`, it does not write to the session memory or touch the person's open proposals, it goes through the same queue as the person's turns, and it has a spend cap and a step cap. What it produces is a notice: the action it suggests only exists when a person asks for it and goes through the path above. Details in the [README](../README.md#autonomous-rounds) and in [`docs/ejemplos/ronda.md`](ejemplos/ronda.md) (in Spanish); tests in [`tests/rondas.test.ts`](../tests/rondas.test.ts) and [`tests/seguridad.test.ts`](../tests/seguridad.test.ts).

**An accepted recommendation opens no new path either.** A round can show a `Recommendation`; its action executes nothing. The screen sends only `recomendacion_id`. The server looks the destination up in a per-tenant registry (stored at emission, with its own validity of 24 hours by default, outside the session snapshot), checks the permission of the role of the person who accepts (not the round's, which is read-only) and prepares the operation as a command of that person, without the `iniciada_por: "servidor"` mark: the result is a proposal confirmable through the usual path. The destination can only be a `preparar_*` or a read, never a `confirmar_*`; an accepted or dismissed recommendation is not actioned again and an unknown id only produces a notice. Details in [`docs/ejemplos/especialista.md`](ejemplos/especialista.md) (in Spanish); tests in [`packages/core/tests/recomendaciones.test.ts`](../packages/core/tests/recomendaciones.test.ts).

**Everything ends in a final directive and is audited.** Every run ends in `render_ui`, `clarify` or `report_error`; every step leaves a JSONL trace with secrets redacted ([`docs/ejemplos/auditoria.md`](ejemplos/auditoria.md), in Spanish).

## Minimal example

Real code from the README. It runs in memory with no network, using a scripted LLM (`ScriptedProvider`):

```ts
const llm = new ScriptedProvider([
  llamada('preparar_movimiento_caja', { tipo: 'egreso', concepto: 'Limpieza', importe: '85' }),
  llamada('render_ui', { component: 'ConfirmationCard' }),
]);
const d = await crearDespliegue({ llm });
const sesion = d.orquestador.crearSesion(contextoDe('operador'));
const sobres = await sesion.texto('registrá un egreso de caja de 85 por limpieza');
// sobres incluye una ConfirmationCard con el total puesto por el servidor.
// Nada se escribió todavía: falta que la persona mande ui.action "confirmar".
```

(The comments say: the envelopes include a `ConfirmationCard` with the total set by the server; nothing has been written yet, the person still has to send `ui.action` "confirmar".)

The scripted model only calls `preparar_movimiento_caja` and `render_ui`. The cash agent does not even have a confirmation tool in its list ([`examples/erp-sintetico/src/agentes/caja/agente.ts`](../examples/erp-sintetico/src/agentes/caja/agente.ts)). Confirmation arrives later, as an action by the person, and the `Confirmador` resolves it:

```ts
// packages/core/src/Orquestador.ts
if (accion === 'confirmar') {
  // (...)
  const r = await this.confirmador.confirmar(
    {
      proposalId,
      tokenSuperficie: typeof conf['confirmation_token'] === 'string' ? conf['confirmation_token'] : undefined,
      idempotencyKey: typeof conf['idempotency_key'] === 'string' ? conf['idempotency_key'] : undefined,
      autorizacion: step ? autorizacionDe(step) : undefined,
    },
    this.contexto,
    traceId,
  );
```

To see it running end to end, with a supervisor credential and a runtime check of every guarantee: `npm run demo`.

## What it does not solve

- It is a pattern for **safe writes**, not a complete permissions system: permissions are checked in the orchestrator and again on the server, which is the authority (ADR-001, principle 6).
- Today the orchestrator's `ProposalStore` is in memory; persistence for multi-instance deployments is listed as pending in the [README](../README.md#pending).
- It adds friction on purpose: every write needs two calls and a tap from the person.

## Where to go next

- [ADR-001: Core principles](adr/ADR-001-principios.md) and [ADR-002: One orchestrator with scoped agents](adr/ADR-002-un-orquestador.md) (Spanish).
- [`CONTRACT.md`](../packages/mcp-contract/CONTRACT.md): the MCP contract an ERP has to meet (prepare/confirm, step-up, idempotency).
- [`packages/core/src/Confirmador.ts`](../packages/core/src/Confirmador.ts) and [`packages/core/src/ProposalStore.ts`](../packages/core/src/ProposalStore.ts).
- The project [README](../README.md).
