**English** | [Español](README.es.md)

# agentic-erp-core

> **The agent proposes, the person decides.**

A TypeScript framework for adding an agent layer to an ERP without letting the model touch money or confirm anything on its own. It builds safe AI agents over any ERP exposed through MCP (Model Context Protocol): a single orchestrator with scoped domain agents, a hybrid rules+LLM router, and a hard propose/confirm split with a human-in-the-loop on every write.

[![CI](https://github.com/alvarezleonardo/agentic-erp-core/actions/workflows/ci.yml/badge.svg)](https://github.com/alvarezleonardo/agentic-erp-core/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node >=22](https://img.shields.io/badge/node-%3E%3D22-339933.svg)](.nvmrc)
[![Version 0.2.0](https://img.shields.io/badge/version-0.2.0-informational.svg)](CHANGELOG.md)

![Web demo: a cash withdrawal that needs a supervisor, from the sentence to the confirmed stamp and the guarantees](docs/demo/web.gif)

The web demo, in one run: a sentence asks for a cash withdrawal, the receipt (a `ConfirmationCard`) shows the total marked as calculated by the server, a supervisor types their credential, the receipt gets its confirmed stamp, and the audit tape shows the guarantees checked on the server for that session. It runs on the synthetic ERP with a scripted LLM, no network or keys: see [Web demo](#web-demo).

> Note: the documentation under `docs/` (ADRs, agent catalog) and the code identifiers (`preparar_*`, `confirmar_*`, `Confirmador`, `Orquestador`...) are in Spanish. The propose/confirm pattern page is available in English: [docs/propose-confirm-pattern.md](docs/propose-confirm-pattern.md).

## Terminal demo

![Terminal demo: cash withdrawal confirmed with a supervisor credential](docs/demo/demo.gif)

The same idea in the terminal: the model proposes, but it neither writes nor sets amounts; the person decides. A sentence reaches the `ConfirmationCard` with the amount computed by the MCP server, a supervisor confirms with their credential (step-up, which travels from the screen to the server without going through the model) and only then is the ERP written. Every guarantee at the end is checked at runtime. It runs offline with a scripted LLM: `npm run demo`.

## Web demo

`apps/web` is the reference surface for the nine components in `contracts/genui`: a Next.js app that renders any validated envelope and lets you walk the propose/confirm flow in a browser. Run it locally:

```bash
npm install
npm run web:dev     # http://localhost:3000
```

What it shows:

- A chat with the agent and a component table (the "mesa") where the receipt and the other components appear.
- An audit tape with the server trace of the session, one expandable JSON per event.
- Four guided walkthroughs: a cash withdrawal that needs a supervisor, a wrong credential (the receipt stays open and the retry works), an idempotent retry (the same confirmation sent twice writes once) and the day's KPIs.
- The guarantees, verified on the server for each session: the model wrote nothing, it never received a token or a credential, the trace holds neither, and the number of confirmed writes.
- A catalog of the nine components at `/componentes`.

The demo mode uses the synthetic ERP and a scripted LLM, so it needs no network and no keys. A mode with a real LLM exists only locally, with an explicit opt-in (`AGENTIC_WEB_MODO_REAL=1` plus the `LLM_*` variables from `.env.example`); it is disabled on any Vercel deployment, whatever the variables say.

Deploying on Vercel: create a project from this repository with **Root Directory** `apps/web` and keep "Include source files outside of the Root Directory in the Build Step" enabled (the default). `apps/web/vercel.json` sets the install (from the repository root, for the npm workspaces) and the webpack build. No environment variables are required. The responses carry a strict Content-Security-Policy (nonce per request, no `unsafe-eval` in production) and the usual security headers, and session creation is limited per IP. There is no public demo URL yet.

Known limit: sessions live in the memory of one instance. With several instances a confirmation can land on another one and the session restarts; this is the same gap as the pending item about persisting the `ProposalStore`.

## Why it exists

An agent that reads your ERP is easy; one you can trust to move money is not. The principles in [ADR-001](docs/adr/ADR-001-principios.md) solve it with mechanisms and tests, not with trust in the model: writes are split into `preparar_*` (prepare) and `confirmar_*` (confirm) and only the person confirms, amounts are set by the server, the model never sees the confirmation token or credential, and every run ends in a final directive. With [ADR-002](docs/adr/ADR-002-un-orquestador.md), coverage of a whole ERP comes from one orchestrator with scoped domain agents, not from a swarm that delegates work among themselves.

In short: a TypeScript framework to add an agent layer on top of any ERP exposed through MCP. One orchestrator with scoped agents (at most 15 tools each, never a swarm), a hybrid rules+LLM router, and a hard propose/confirm split: the model only calls `preparar_*` tools, the server computes every amount, confirmation tokens and supervisor credentials never reach the model, and every run ends in `render_ui`, `clarify` or `report_error`. Supervisor step-up (credential and reason) travels from the screen to the server, never through the model. It ships with a synthetic ERP with ten area agents (sales, stock, purchases, cash, invoicing, collections, supplier payments, treasury, pricing and a daily close), a terminal demo (`npm run demo`, offline, scripted LLM), a golden eval set (73 phrases) that runs offline with a scripted LLM and can also run against a real model with a spend cap, and security tests. Status: v0.2.0, MIT.

## What it solves

An agent that reads your ERP is easy. One you can trust to prepare a supplier order or a cash withdrawal is something else. This core fixes the rules that make it safe:

| Principle | How it is enforced |
|---|---|
| The agent proposes, the screen shows, the person confirms | Writes are `preparar_*` / `confirmar_*` pairs. Only the `Confirmador` calls `confirmar_*`, and only after a `ui.action` from the person. |
| The server sets the amounts | The `Compositor` hydrates amounts from the tool output and discards whatever the model writes in those fields (`x-source`) or says with figures. |
| The model never sees the confirmation token or credential | The token lives in the `ProposalStore`; the model receives a view without secrets. The confirmation credential goes from the screen to the server and does not enter the traces. |
| One orchestrator, not a swarm | Domain agents with at most 15 tools that do not talk to each other (see [ADR-002](docs/adr/ADR-002-un-orquestador.md)). |
| Hybrid router | Spanish rules first; if they are not enough, the model classifies through a function call; if nothing classifies, the person is asked. |
| Never left hanging | Every run ends in `render_ui`, `clarify` or `report_error`, even if the model goes down or the budget runs out. |

The full principles are in [ADR-001](docs/adr/ADR-001-principios.md).

The pattern explained end to end, with a diagram and real code: [Propose/confirm pattern](docs/propose-confirm-pattern.md) (also in Spanish: [Patrón proponer/confirmar](docs/patron-proponer-confirmar.md)).

## Where it fits in the agentic loop

Placed in the loop described by [IBM](https://www.ibm.com/think/topics/agentic-ai) and [Google Cloud](https://cloud.google.com/discover/what-is-agentic-ai), the core covers perception, reasoning, action and orchestration; action goes only as far as proposing, and learning is left out on purpose.

| Stage | Components |
|---|---|
| Perceive | `Router` (Spanish rules and, if they are not enough, classification by the model), `Permisos` per role, session context injected by `Herramientas` |
| Reason and plan | Each domain agent's `AgentRunner` (a bounded 6-step loop), with the domain plan built by the `Router` |
| Act | The agent's reads and `preparar_*` tools; the `Compositor` builds the screen and the person confirms. Only the `Confirmador` calls `confirmar_*` |
| Learn or adapt | None. `MemoriaIntencion` and `MemoriaSesion` keep ids, focus and the last 5 intents to pick the thread back up; they do not change behavior across sessions |
| Orchestrate | `Orquestador`: runs the plan's agents in a fixed order; the traces (`Trace`) leave every step auditable |

The core does not learn or adapt by itself, and that is a decision: in an ERP, predictability and auditability weigh more than autonomy. IBM defines agentic AI as a system that reaches a goal "with limited supervision"; here, supervision is mandatory on every write.

## Architecture

```mermaid
flowchart TB
    P([Person]) -->|text| S[Surface]
    S -->|user.input / ui.action| O[Orquestador]
    O --> R{Router<br/>rules + LLM}
    R --> A[Domain agents<br/>sales, stock, purchases, cash, invoicing]
    A -->|read tools and preparar_*| H[Herramientas<br/>injects context and idempotency]
    H -->|MCP| E[(ERP MCP server<br/>source of truth)]
    A -->|final directive| C[Compositor<br/>hydrates amounts from the server]
    C -->|validated ui.render| S
    S -->|confirm + token + optional credential| F[Confirmador]
    F -->|confirmar_*| H
    PS[(ProposalStore<br/>token lives only here)] --- C
    PS --- F
```

The model only sees the upper path. The confirmation arrow comes from the screen, not from the model.

## Agents by area

Each area (sales, stock, purchases, cash, invoicing, collections, supplier payments, treasury, pricing and price lists, daily operations) is an agent with its own folder, its Markdown playbook and its page with example phrases that the evals verify. See [docs/agentes](docs/agentes/README.md), which includes how to add an area (in Spanish).

## Structure

```
packages/
  core/          router, AgentRunner, ProposalStore, Compositor, Confirmador, Orquestador, memory, permissions, traces
  llm/           interface, ScriptedProvider, spend budget, example adapter (environment variables)
  mcp-contract/  types, JSON Schema, conformance check, server kit (token, idempotency, credential) and CONTRACT.md
  mcp-client/    MCP client (stdio, HTTP, in memory) and composite client
contracts/genui/ versioned generic components (JSON Schema)
apps/web/        reference web surface (Next.js): GenUI renderer, demo server, audit tape, e2e tests
examples/erp-sintetico/  deterministic ERP (sales, stock, purchases, cash, invoicing, collections, supplier payments, treasury, pricing and price lists, daily operations) + router rules
  src/agentes/<area>/    one agent per folder: agente.ts and playbook.md (the prompt)
evals/           73 golden phrases, runner and report
tests/           end-to-end security tests
docs/adr/        design decisions
docs/agentes/    catalog of agents by area, with example phrases tested by the evals
```

## Quickstart

Requires Node 22 or higher.

```bash
npm install
npm run check        # typecheck + tests + evals
npm run demo         # cash withdrawal with a supervisor credential, offline
npm run eval         # 73 phrases with ScriptedProvider, no network or keys
npm run ejemplo:servidor   # the synthetic ERP as an MCP server over stdio
npm run web:dev      # the web demo at http://localhost:3000
npm run web:build    # production build of the web demo
npm run e2e          # browser tests of the web demo (needs Chromium, see below)
```

To run against a real model, copy `.env.example` to `.env`, fill in `LLM_BASE_URL`, `LLM_API_KEY` and `LLM_MODEL` (any endpoint compatible with `/chat/completions`) and run `npm run eval -- --proveedor=openai`. The provider respects a spend cap (`LLM_LIMITE_USD`). There are no keys in the repository.

Minimal example (in memory, no network):

```ts
import { ScriptedProvider, llamada } from '@agentic-erp/llm';
import { crearDespliegue, contextoDe } from './examples/erp-sintetico/src/index.js';

const llm = new ScriptedProvider([
  llamada('preparar_movimiento_caja', { tipo: 'egreso', concepto: 'Limpieza', importe: '85' }),
  llamada('render_ui', { component: 'ConfirmationCard' }),
]);
const d = await crearDespliegue({ llm });
const sesion = d.orquestador.crearSesion(contextoDe('operador'));
const sobres = await sesion.texto('registrá un egreso de caja de 85 por limpieza');
// sobres includes a ConfirmationCard with the total set by the server.
// Nothing has been written yet: the person still has to send ui.action "confirmar".
```

## Connect your ERP

1. Expose your ERP as an MCP server that meets [`CONTRACT.md`](packages/mcp-contract/CONTRACT.md) and check it with `verificarConformidad(tools)`.
2. Define your agents with `definirAgente` (prompt in Spanish, at most 15 tools, no `confirmar_*`).
3. Write the router rules for your vocabulary.
4. Assemble the `Orquestador` as in `examples/erp-sintetico/src/despliegue.ts`.
5. Add evals with your real phrases.

## Direct mode

A surface that declares protocol 1.1 can send `user.input` with `comando: { tool, args }` instead of text (a button, a shortcut, or the fallback when there is no model). The `Orquestador` runs that tool through `Herramientas` without going through the LLM, with the same permissions, the same injected context and the same idempotency. `confirmar_*` is always rejected (only the `Confirmador` does it, in front of the person) and a `preparar_*` by command goes through the usual path: `ProposalStore` and a hydrated `ConfirmationCard`, executing nothing. The result of a read is shown with the component the integrator registers for that tool (`componentesPorTool`) or, if there is none, `DetailCard` for an object and `DataTable` for a list.

## Step-up

A proposal can demand more than the person's tap: `motivo` (a required text), `supervisor` (user and credential of another person with a higher role) or `supervisor_y_motivo`. The `ConfirmationCard` declares what it asks for (`step_up`), the credential and the reason travel from the screen to the server inside `confirmar_*` (`autorizacion`) and the confirmation credential does not enter the model or the traces. `@agentic-erp/mcp-contract` includes a reference credential check (scrypt) for the server. See [`CONTRACT.md`](packages/mcp-contract/CONTRACT.md).

## Audit

Every intent leaves a JSONL trace (`Trace`): router, agent, tools, proposals and confirmation, with secrets redacted. The demo prints how many events it recorded and checks that neither the token nor the confirmation credential appear in it. A real excerpt from a run (trimmed to 5 of the 10 events, values unedited):

```jsonl
{"ts":"2026-11-16T15:12:47.805Z","trace_id":"tr_4ee8d42b","intent_id":"int_7ge5re10g87p","evento":"tool_llamada","agente":"caja","tool":"preparar_movimiento_caja","args":{"tipo":"egreso","concepto":"Limpieza","importe":"85"}}
{"ts":"2026-11-16T15:12:47.809Z","trace_id":"tr_4ee8d42b","intent_id":"int_7ge5re10g87p","evento":"propuesta_guardada","agente":"caja","tool":"preparar_movimiento_caja","proposal_id":"prop_0001"}
{"ts":"2026-11-16T15:12:47.819Z","trace_id":"tr_4ee8d42b","intent_id":"int_7ge5re10g87p","evento":"directiva_final","agente":"caja","directiva":"render_ui","componente":"ConfirmationCard","fuente":"prop_0001","valida":true}
{"ts":"2026-11-16T15:12:47.823Z","trace_id":"tr_4ee8d42b","intent_id":"int_7ge5re10g87p","evento":"confirmacion_enviada","proposal_id":"prop_0001","tool":"confirmar_movimiento_caja","step_up":"supervisor","con_autorizacion":true}
{"ts":"2026-11-16T15:12:47.896Z","trace_id":"tr_4ee8d42b","intent_id":"int_7ge5re10g87p","evento":"confirmacion_aplicada","proposal_id":"prop_0001","tool":"confirmar_movimiento_caja","idempotente":false}
```

Three complete traces (happy path, wrong credential and retry) are in [`docs/ejemplos/auditoria.md`](docs/ejemplos/auditoria.md); regenerate them with `npm run ejemplo:auditoria`.

## Tests

- Unit and integration tests per package.
- `tests/seguridad.test.ts`: the model never receives the token or the confirmation credential (nor the field name), amounts come from the server, the model cannot confirm, and the token and the confirmation credential do not remain in the traces.
- `apps/web`: 126 unit and component tests (GenUI renderer, demo server, session limits, security headers), part of `npm run check`.
- `npm run e2e`: browser tests of the web demo with Playwright (walkthroughs, credential and token handling, keyboard and narrow screens, CSP violations). They build and start the app, are not part of `npm run check`, and need Chromium once: `npx playwright install chromium` from `apps/web`.
- Golden evals: 73 phrases with the router plan, tools used and expected component; they run offline and are part of `npm run check`.

## Eval results

The golden evals (73 phrases) run with `npm run eval` and write `evals/reportes/ultimo.md` (ignored by git).

| Model | Router hits | Correct plan | Correct component | Run cost | Date |
|---|---|---|---|---|---|
| ScriptedProvider (offline, scripted) | 73/73 | 73/73 | 73/73 | USD 0 | 24/11/2026 |

How to read it (each column counts phrases out of 73; the report also gives correct tools and input and output tokens):

- **Router hits**: the classification origin (rules, model or unclassified) matches the expected one.
- **Correct plan**: the list of domains built by the router matches the expected one, in order.
- **Correct component**: the component of the last `ui.render` in the main slot matches the expected one.
- **Run cost**: the sum of the estimated cost reported by the provider in that run, using the configured price table. With the offline script it is USD 0; if the model has no configured price, "sin precio" (no price) is reported instead of a value.

Each column is measured separately and does not change the overall pass criterion, which also requires tools, valid envelopes and step-up. With a real model the router origin is reported but does not fail the phrase.

Runs against real models are added with `npm run eval -- --proveedor=openai`; the provider respects the spend cap `LLM_LIMITE_USD`.

## Pending

- Persistence of the `ProposalStore` for multi-instance deployments.
- More domain examples and evals against real models.

## License

[MIT](LICENSE) (c) 2026 Leonardo Alvarez.
