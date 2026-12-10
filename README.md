**English** | [Español](README.es.md)

# agentic-erp-core

> **The agent proposes, the person decides.**

An open source TypeScript framework for putting AI agents on top of an ERP over MCP, without taking the decision away from the person. It brings an orchestrator, per-area agents, propose and confirm, a closed catalog of screens, autonomous rounds with memory and audit traces. MIT license.

**[Project site](https://alvarezleonardo.github.io/agentic-erp-core/en/)**: what it is and why it matters, in two minutes.

[![CI](https://github.com/alvarezleonardo/agentic-erp-core/actions/workflows/ci.yml/badge.svg)](https://github.com/alvarezleonardo/agentic-erp-core/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node >=22](https://img.shields.io/badge/node-%3E%3D22-339933.svg)](.nvmrc)
[![Version 0.5.0](https://img.shields.io/badge/version-0.5.0-informational.svg)](CHANGELOG.md)

![Web demo: the mesa with the ten specialists, the treasury specialist recommends with its evidence, the purchasing specialist is opened and recommends a purchase order, the person accepts as supervisor, the confirmation card appears with the amount computed by the server and they confirm](docs/demo/web.gif)

> Note: the documentation under `docs/` (ADRs, agent catalog) and the code identifiers (`preparar_*`, `confirmar_*`, `Confirmador`, `Orquestador`...) are in Spanish, and so is the demo UI. The propose/confirm pattern page is available in English: [docs/propose-confirm-pattern.md](docs/propose-confirm-pattern.md).

Contents: [What the framework brings](#what-the-framework-brings) · [How it fits with agent frameworks](#how-it-fits-with-agent-frameworks) · [A scene](#a-scene) · [Why it matters](#why-it-matters) · [Try it](#try-it) · [What is not proven](#what-is-not-proven) · [Where to go next](#where-to-go-next) · [Terminal demo](#terminal-demo) · [Web demo](#web-demo) · [Architecture](#architecture) · [Quickstart](#quickstart) · [Pending](#pending)

## What the framework brings

The core knows nothing about your ERP: it talks to it over MCP. What it brings is everything needed around the model so it can work without taking the decision.

- **[Orchestrator and per-area agents](#architecture)**: A single entry point. It routes with rules and, if those are not enough, with the model. Each agent has its own prompt, its tools and the components it may show.
- **[Propose and confirm](#step-up)**: The model prepares the operation and a person confirms it from the screen. The confirmation token never goes through the model and a double tap does not run twice. When needed, a reason or a supervisor's approval is requested.
- **[Closed-catalog screens](#recommendation-component)**: Ten components with a versioned contract, which the model picks and whose figures the server fills in.
- **[Permissions and sessions](#session-persistence)**: Roles per tool, checked before calling and again on the server. The session is saved and can be resumed in another process.
- **[Autonomous rounds and specialists](#autonomous-rounds)**: Read-only runs started by the server, with a step cap and a spend cap (when the provider reports cost), versioned templates and a memory of what was accepted or dismissed.
- **[Direct mode](#direct-mode)**: One tool and its arguments, without going through the model, for what needs no interpretation.
- **[Audit and observability](#audit)**: Every intent leaves a trace with secrets redacted, exportable to OpenTelemetry.
- **[Evaluations](#eval-results)**: Sample phrases and round cases that run on every change with a scripted model.

## How it fits with agent frameworks

It does not replace an agent engine. It handles the part that cannot fail in a business system: who confirms, with which amounts, and what gets recorded. The same patterns as agent frameworks, with the confirmation kept outside the model:

| Pattern | In agentic-erp-core |
|---|---|
| Tool calling | Area agents with tools from the MCP server, up to 15 per agent |
| Routing | Router with rules and, if they are not enough, the model |
| Orchestrator and workers | One orchestrator and one agent per area |
| Human-in-the-loop | Propose and confirm: the model prepares, a person confirms |
| State and memory | Sessions that can be resumed and memory per specialist |
| MCP | Contract, client and an example server |
| Evaluation | Example phrases and round cases that run on every change with a scripted model |
| RAG | Not included |

Status with each framework:

- **LangGraph and LangChain**: they combine. There is a runnable example ([examples/langgraph](examples/langgraph/README.md)) and a [documented comparison](docs/langgraph-comparison.md). The graph can be the agent while the confirmation still goes through the `Confirmador`, and neither the token nor the confirmation credential enters the graph state.
- **MCP**: native. It is the contract an ERP's MCP server meets, with its conformance check; there is a client (stdio, HTTP and in-memory) and an example server over stdio on a synthetic ERP.
- **CrewAI, AG2, BeeAI and LlamaIndex**: there is no example yet. The confirmation contract does not depend on the agent engine.

## A scene

You open the session and, before typing anything, there is already advice waiting. Nobody asked for it: the treasury specialist reviewed the accounts on its own and says "Conviene reforzar la cuenta de pagos antes de los próximos vencimientos" (it is worth topping up the payments account before the coming due dates). Next to it comes the evidence: the balance of the payments account (USD 7,456.31), what falls due this week (USD 8,770.50), the shortfall (USD 1,314.19) and the month's inflation, with its source, the central bank. Every figure says where it comes from and as of when. The model wrote none of them.

You accept. Not a cent has moved yet: a receipt appears for a transfer between your own accounts, with the amount the server computed. Only when you tap Confirm is it written. If you dismiss it instead, the specialist remembers and does not come back with the same thing for a while (14 days by default).

That is what separates a team of specialists from an ordinary chat query. A query answers when someone asks, does not remember yesterday and can state anything with confidence. A specialist has a role (it only reads), memory (what you accepted and what you dismissed) and limits (spend and step caps, no permission to write). There is one per area (ten in the example ERP); the scene is the treasury one.

If it is useful to you, a star on GitHub helps more people find it.

## Why it matters

An agent that reads your system is easy. One you can trust when money is involved is not. Here that does not depend on the model behaving: the code and the tests enforce it.

- **The model proposes, the person decides.** Writes are split into prepare and confirm. Only a person confirms; the model has no way to.
- **The server computes the amounts.** If the model writes an amount into an amount field, it is discarded.
- **The confirmation token and credential never reach the model.** They do not end up in the traces either.
- **In a recommendation, the model writes no number.** The advice and the reason cannot contain digits; the figures come from the server, with origin and date.

The end-to-end security tests are in [`tests/seguridad.test.ts`](tests/seguridad.test.ts).

## Try it

With Node 22 or higher, no network and no keys (the demo's model is a script):

```bash
git clone https://github.com/alvarezleonardo/agentic-erp-core.git
cd agentic-erp-core
npm ci
npm run web:dev    # http://localhost:3000
```

If port 3000 is taken: `PORT=3100 npm run web:dev`. When it opens, the first recommendation is the one in the scene: pick a role with permission (operador, supervisor or gerente), tap Aceptar and confirm. On open only treasury has reviewed; pick another specialist in the mesa (for example purchasing) to run its round, or tap "Revisar todos". To see the treasury specialist in the terminal: `npm run ejemplo:especialista`.

## What is not proven

- There are no results against a real model: everything published runs with a scripted model. The runner and its thresholds exist, but there are no published runs yet.
- There are ten specialists, one per area, but the prompts of the other nine copy treasury's with the area changed (treasury is also the only one that reads an external indicator, inflation), and no specialist was measured against a real model. There is no scheduler that decides when each round runs: that is up to whoever deploys. In the demo the treasury round runs when the session opens and the rest run when the person asks.
- Inflation comes from an indicators server that in the demo answers with a fixed value. The INDEC fallback is missing.
- There is no public URL for the demo.

## Where to go next

- [Web demo](#web-demo): what each screen shows and how to deploy it.
- [Specialist example](docs/ejemplos/especialista.md) (in Spanish): the treasury flow, the situations and the real output, and how to run the round of any of the ten.
- [ADR-005, specialists](docs/adr/ADR-005-especialistas.md) (in Spanish): the design decisions and what is missing.
- [Agents by area](docs/agentes/README.md) (in Spanish): the ten agents of the synthetic ERP and how to add one.
- [Propose/confirm pattern](docs/propose-confirm-pattern.md): the mechanism explained end to end.

## Terminal demo

![Terminal demo: cash withdrawal confirmed with a supervisor credential](docs/demo/demo.gif)

The same idea in the terminal: the model proposes, but it neither writes nor sets amounts; the person decides. A sentence reaches the `ConfirmationCard` with the amount computed by the MCP server, a supervisor confirms with their credential (step-up, which travels from the screen to the server without going through the model) and only then is the ERP written. Every guarantee at the end is checked at runtime. It runs offline with a scripted LLM: `npm run demo`.

## Web demo

`apps/web` is the reference surface for the ten components in `contracts/genui`: a Next.js app that renders any validated envelope and lets you walk the propose/confirm flow in a browser. Run it locally:

```bash
npm install
npm run web:dev     # http://localhost:3000
```

What it shows:

- The day's report ("Parte del día"): when a session opens, the server runs the `alertas_del_dia` read on its own (an automatic review, with no model and nobody typing) and the mesa already holds the notices grouped by priority. Each one offers what to do (prepare the payment, the purchase order or the price change, or open the detail) and, once tapped, ends in the usual receipt that a person confirms. The notices and the recommended arguments are computed by the server with fixed rules.
- The specialists: the mesa lists the ten (treasury, cash, collections, payments, invoicing, purchasing, stock, pricing, sales and management) with the state of each one. Right after the report the server runs the treasury round on its own; the other nine wait until the person opens them (or taps "Revisar todos", which runs the missing ones one after the other). Each round is read-only, with spend and step caps and its own memory per session, and the mesa shows its recommendation with the `Recommendation` component: advice, reason, evidence with origin and date and the action it offers (treasury also brings inflation as evidence). A round does not count as a message from the person and all its trace events carry `iniciada_por: "servidor"`. "Accept" sends only the `recomendacion_id`, with the role chosen on the card: the server checks that role's permission and, if it has it, prepares the operation the usual way (or opens the read); if not, it shows a notice and the card stays. "Dismiss" withdraws it and records it. "Revisar de nuevo" runs another round of that specialist and, after a dismissal, the dismissed situation is not repeated and the screen says so. "What the specialist remembers" shows its memory (situation, date and outcome; preferences) and lets you delete it, specialist by specialist. In the demo the model is a script: the advice text is written beforehand and the figures, their source and their date are computed by the server. With the ERP seed the first treasury recommendation is `pagos_sin_cobertura`, so "Accept" with a role that has permission shows the confirmation card of an internal transfer for the shortfall the server computes; purchasing offers a purchase order, which needs a supervisor or a manager. The other specialists open a read.
- A chat with the agent and a component table (the "mesa") where the receipt and the other components appear.
- An audit tape with the server trace of the session, one expandable JSON per event.
- Four guided walkthroughs: a cash withdrawal that needs a supervisor, a wrong credential (the receipt stays open and the retry works), an idempotent retry (the same confirmation sent twice writes once) and the day's KPIs.
- The guarantees, verified on the server for each session: the model wrote nothing, it never received a token or a credential, the trace holds neither, and the number of confirmed writes.
- A catalog of the ten components at `/componentes`. Nine come from running catalog phrases and `Recommendation` comes from the treasury specialist's round (with the scripted model, no network), and it is labeled as such.

The demo mode uses the synthetic ERP and a scripted LLM, so it needs no network and no keys. A mode with a real LLM exists only locally, with an explicit opt-in (`AGENTIC_WEB_MODO_REAL=1` plus the `LLM_*` variables from `.env.example`); it is disabled on any Vercel deployment, whatever the variables say. The same goes for the specialist's round: in the demo it runs with the scripted model, and only locally, with that opt-in, can it run with a real model (then it is launched separately so it does not delay the first screen). The specialist's memory and recommendations live in process memory and inside each demo session: a visitor cannot see or delete another's, and they are lost when the session expires or restarts.

Deploying on Vercel: create a project from this repository with **Root Directory** `apps/web` and keep "Include source files outside of the Root Directory in the Build Step" enabled (the default). `apps/web/vercel.json` sets the install (from the repository root, for the npm workspaces) and the webpack build. No environment variables are required. The responses carry a strict Content-Security-Policy (nonce per request, no `unsafe-eval` in production) and the usual security headers, and session creation is limited per IP. There is no public demo URL yet.

Known limit: sessions live in the memory of one instance. With several instances a confirmation can land on another one and the session restarts; this is the same gap as the pending item about persisting the `ProposalStore`.

## Why it exists

An agent that reads your ERP is easy; one you can trust to move money is not. The principles in [ADR-001](docs/adr/ADR-001-principios.md) solve it with mechanisms and tests, not with trust in the model: writes are split into `preparar_*` (prepare) and `confirmar_*` (confirm) and only the person confirms, amounts are set by the server, the model never sees the confirmation token or credential, and every run ends in a final directive. With [ADR-002](docs/adr/ADR-002-un-orquestador.md), coverage of a whole ERP comes from one orchestrator with scoped domain agents, not from a swarm that delegates work among themselves.

In short: a TypeScript framework to add an agent layer on top of any ERP exposed through MCP. One orchestrator with scoped agents (at most 15 tools each, never a swarm), a hybrid rules+LLM router, and a hard propose/confirm split: the model only calls `preparar_*` tools, the server computes every amount, confirmation tokens and supervisor credentials never reach the model, and every run ends in `render_ui`, `clarify` or `report_error`. Supervisor step-up (credential and reason) travels from the screen to the server, never through the model. It ships with a synthetic ERP with ten area agents (sales, stock, purchases, cash, invoicing, collections, supplier payments, treasury, pricing and a daily close), a terminal demo (`npm run demo`, offline, scripted LLM), a golden eval set (73 phrases) that runs offline with a scripted LLM and can also run against a real model with a spend cap, and security tests. Status: v0.5.0, MIT. The core can run read-only autonomous rounds; the web demo triggers one (the treasury specialist's).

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

The full principles are in [ADR-001](docs/adr/ADR-001-principios.md). Session persistence is in [ADR-003](docs/adr/ADR-003-persistencia-de-sesiones.md). MCP elicitation for the step-up reason (experimental; the client opts in with `alPedirDatos` in `ClienteMcp`) is in [ADR-004](docs/adr/ADR-004-elicitation-del-motivo.md). The plan for specialists that advise with evidence and remember between days is in [ADR-005](docs/adr/ADR-005-especialistas.md); its memory, store, rounds, the `Recommendation` component, the definition of a specialist in the core, the ten specialists of the example ERP and their view in the web demo are built; there are also round evals and a security test of the full flow; the INDEC fallback and a round scheduler are still missing.

The pattern explained end to end, with a diagram and real code: [Propose/confirm pattern](docs/propose-confirm-pattern.md) (also in Spanish: [Patrón proponer/confirmar](docs/patron-proponer-confirmar.md)). How it combines with LangGraph: [LangGraph and propose/confirm](docs/langgraph-comparison.md) (also in Spanish: [LangGraph y proponer/confirmar](docs/comparacion-langgraph.md)).

## Where it fits in the agentic loop

Placed in the loop described by [IBM](https://www.ibm.com/think/topics/agentic-ai) and [Google Cloud](https://cloud.google.com/discover/what-is-agentic-ai), the core covers perception, reasoning, action and orchestration; action goes only as far as proposing, and learning is limited to explicit rules over a closed memory.

| Stage | Components |
|---|---|
| Perceive | `Router` (Spanish rules and, if they are not enough, classification by the model), `Permisos` per role, session context injected by `Herramientas` |
| Reason and plan | Each domain agent's `AgentRunner` (a bounded 6-step loop), with the domain plan built by the `Router` |
| Act | The agent's reads and `preparar_*` tools; the `Compositor` builds the screen and the person confirms. Only the `Confirmador` calls `confirmar_*`. In an autonomous round (see below) only the reads |
| Learn or adapt | No model is tuned. What changes between days is explicit rules over a closed memory: `MemoriaEspecialista` keeps, per `(tenant, specialist)`, the last recommendations with their outcome (identifiers, no free text or amounts) and preferences from a fixed set, and the deployment decides with them (for example, not repeating a situation the person rejected recently). `MemoriaIntencion` and `MemoriaSesion` remain only for picking the thread back up inside a session. The example ERP's specialists use it (see [Specialists by area](#specialists-by-area)) |
| Orchestrate | `Orquestador`: runs the plan's agents in a fixed order; the traces (`Trace`) leave every step auditable |

The core tunes no model and rewrites no instructions, and that is a decision: in an ERP, predictability and auditability weigh more than autonomy. What it does is remember outcomes and apply explicit rules over that memory (see [Specialist memory](#specialist-memory)). IBM defines agentic AI as a system that reaches a goal "with limited supervision"; here, supervision is mandatory on every write. The one thing the core can do without a person is a read-only round (`Sesion.correrRonda`, see [Autonomous rounds](#autonomous-rounds)): its result is a notice or a recommendation, never an action.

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

The same setup, left to right, with the paths the previous diagram leaves out: confirmation goes a separate way (thick line), autonomous rounds enter the agent directly without the router, and everything leaves traces. The colors match the site: green for the person; amber with a dashed border for what the model writes; blue for what the server computes and stores.

```mermaid
flowchart LR
    PE["Person and screen<br/>types, accepts or confirms"]
    OR["Orchestrator<br/>single entry point"]
    EN["Router<br/>rules and model"]
    AG["Area agent<br/>model, up to 15 tools"]
    HE["Tools<br/>reads and preparar_*"]
    MC["ERP MCP server<br/>source of truth: computes and stores"]
    CO["Composer<br/>validates against the closed catalog; figures from the server"]
    CF["Confirmador<br/>checks token and expiry"]
    RO["Round<br/>started by the server, read-only"]
    ME["Specialist memory<br/>what was accepted or dismissed"]
    TR["Audit traces<br/>secrets redacted, exportable to OpenTelemetry"]
    PE --> OR --> EN --> AG --> HE --> MC
    AG --> CO --> PE
    PE ==>|"confirmar_*: the token does not go through the model"| CF
    CF ==> MC
    RO --> AG
    RO -.- ME
    classDef persona fill:#dcfce7,stroke:#166534,color:#1f2937
    classDef modelo fill:#ffedd5,stroke:#b45309,color:#1f2937,stroke-dasharray:6 4
    classDef servidor fill:#dbeafe,stroke:#1d4ed8,color:#1f2937
    class PE persona
    class AG modelo
    class OR,EN,HE,MC,CO,CF,RO,ME,TR servidor
```

## Agents by area

Each area (sales, stock, purchases, cash, invoicing, collections, supplier payments, treasury, pricing and price lists, daily operations) is an agent with its own folder, its Markdown playbook and its page with example phrases that the evals verify. See [docs/agentes](docs/agentes/README.md), which includes how to add an area (in Spanish).

## Structure

```
packages/
  core/          router, AgentRunner, ProposalStore, Compositor, Confirmador, Orquestador, memory, permissions, traces
  llm/           interface, ScriptedProvider, spend budget, example adapter (environment variables)
  mcp-contract/  types, JSON Schema, conformance check, server kit (token, idempotency, credential) and CONTRACT.md
  mcp-client/    MCP client (stdio, HTTP, in memory) and composite client
  indicadores/   read-only MCP server with external indicators (inflation from the Argentine central bank); by default it answers with a fixed value and does not use the network. The treasury specialist uses it for inflation (in the demo, with the fixed value)
contracts/genui/ versioned generic components (JSON Schema)
apps/web/        reference web surface (Next.js): GenUI renderer, demo server, audit tape, e2e tests
examples/erp-sintetico/  deterministic ERP (sales, stock, purchases, cash, invoicing, collections, supplier payments, treasury, pricing and price lists, daily operations) + router rules
  src/agentes/<area>/    one agent per folder: agente.ts and playbook.md (the prompt)
examples/langgraph/      a LangGraph.js graph as the agent, with confirmation through the Confirmador
evals/           73 golden phrases, 36 specialist round cases, runner and report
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
npm run eval         # 73 phrases and 36 specialist round cases with ScriptedProvider, no network or keys
npm run ejemplo:servidor   # the synthetic ERP as an MCP server over stdio
npm run ejemplo:indicadores  # queries inflation over MCP with the fixed value, no network
npm run web:dev      # the web demo at http://localhost:3000
npm run web:build    # production build of the web demo
npm run e2e          # browser tests of the web demo (needs Chromium, see below)
```

To run against a real model, copy `.env.example` to `.env`, fill in `LLM_BASE_URL`, `LLM_API_KEY` and `LLM_MODEL` (any endpoint compatible with `/chat/completions`) and run `npm run eval -- --proveedor=openai`. The provider respects a spend cap (`LLM_LIMITE_USD`). There are no keys in the repository.

With a real model the run only reports by default; to make it fail you add thresholds (the flags go after `--`):

```bash
npm run eval:real -- --umbral=0.9 --umbral-tools=0.9 --costo-max-usd=0.5 --latencia-max-ms=20000
```

- `--umbral=<0..1>`: minimum fraction of correct phrases. `--umbral-tools` and `--umbral-componente` apply the same to the tools and component columns.
- `--costo-max-usd=<n>`: fails if the measured cost exceeds it, or if it cannot be computed (a model without a configured price).
- `--latencia-max-ms=<n>`: fails if the p95 per phrase exceeds it. The report also gives the median and the maximum.
- `--trayectoria=estricta|superconjunto`: how tools are compared. `estricta` requires the same list in the same order; `superconjunto` (default) only requires that the expected ones are among those used.

If a threshold is not met the process exits with code 1 and prints which one, with the measured and the required value. An invalid flag exits with code 2. Offline the 100 % is always required and these flags are ignored. CI only runs the scripted mode: real runs need keys and cost money, so they are run by hand.

#### Retries and timeouts

| Call | Retried? | Notes |
|---|---|---|
| LLM: network error, timeout, HTTP 408, 429, 5xx | Yes | `ProveedorConReintentos`: 3 attempts in total, 500 ms initial wait, factor 2, 8 s cap, jitter. Other 4xx and an exhausted budget are never retried. |
| LLM: person cancels the run | No | The abort signal reaches the HTTP call (`LLM_CANCELADO`). |
| Tool read (not `preparar_*` or `confirmar_*`) | Yes | Transport exception or timeout; 2 attempts in total (`intentosLectura`). A server error result (`ok: false`) is not an exception and is not retried. |
| `preparar_*` | Only if the tool declares `idempotency_key` | The retry sends the same key and `id_intencion` (`intentosPreparar`, default 2). |
| `confirmar_*` | Never on its own | The person decides; tapping confirm again with the same key is safe. |

Each tool call has a timeout (`timeoutToolMs`, 30 000 ms by default; `0` or `Infinity` disables it), and `ClienteMcp` accepts `timeoutLlamadaMs` for the SDK request. Every retried tool call leaves a `tool_reintento` event in the trace. Compose the budget on the outside so the cap is checked once per logical call: `new ProveedorConPresupuesto(new ProveedorConReintentos(proveedor), uso)`.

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

1. Expose your ERP as an MCP server that meets [`CONTRACT.md`](packages/mcp-contract/CONTRACT.md) and check it with `verificarConformidad(tools)` (`Herramientas.desde` runs it when connecting and refuses a server that fails).
2. Define your agents with `definirAgente` (prompt in Spanish, at most 15 tools, no `confirmar_*`).
3. Write the router rules for your vocabulary.
4. Assemble the `Orquestador` as in `examples/erp-sintetico/src/despliegue.ts`.
5. Add evals with your real phrases.

## Session persistence

With `almacenSesiones`, each `Sesion` saves a JSON snapshot after every message, and another process or instance can resume it. The snapshot keeps the confirmation token only as a SHA-256 hash: whoever reads the store gets no usable token, and the person confirms with the token the screen already received. Identity (`tenant`, `usuario`) must match when resuming; the role may change. A clarification in progress is not saved: the person asks again. See [ADR-003](docs/adr/ADR-003-persistencia-de-sesiones.md).

```ts
const almacen = new AlmacenSesionesArchivo('./sesiones'); // single node; implement AlmacenSesiones over your DB or cache for several instances
const orq = new Orquestador({ router, agentes, llm, herramientas, almacenSesiones: almacen });

const sesion = orq.crearSesion(contexto);
await sesion.texto('registrá un egreso de caja de 85 por limpieza'); // the snapshot is saved here

// later, in another process:
const retomada = await orq.retomar(sesionId, contexto); // undefined if there is no snapshot
await retomada?.manejar(accionConfirmar); // confirms with the token sent by the screen
```

Cleaning old or expired snapshots is up to the adapter (`sinPropuestasVigentes` helps).

## Specialist memory

The core includes `MemoriaEspecialista`, the persistent memory a per-area specialist will need ([ADR-005](docs/adr/ADR-005-especialistas.md), decisions 6 and 7), and the `AlmacenEspecialistas` port that stores it by `(tenant, especialista)`. The ten specialists use it (see [Specialists by area](#specialists-by-area)) through the `Orquestador`'s `alRecomendacion` hook; the core itself does not connect it to any agent.

- It keeps the last 50 recommendations issued (`MAX_RECOMENDACIONES_RECORDADAS`): id, situation code, suggested tool, date and outcome (`pendiente`, `aceptada`, `rechazada`, `ignorada` or `vencida`), plus preferences taken from a closed set of keys and values declared by whoever builds the memory.
- Every value is an identifier with no spaces or signs (the same idea as the session memory): no free text, amounts, reasons, users or tokens, and no `source_id`. Restoring a tampered snapshot discards whatever does not fit.
- Learning here is explicit and bounded: rules over the memory (for example `rechazadaReciente(situacion, hoy, dias)`, where today's date is a parameter) and a sanitized `texto()` summary. No model is tuned.
- `AlmacenEspecialistasMemoria` (copies) and `AlmacenEspecialistasArchivo` (one JSON per key, atomic write, mode 0600, validated ids) are single-node references. Loading rejects an unknown version or a snapshot whose identity does not match the requested key; a corrupt file throws.

```ts
const memoria = new MemoriaEspecialista('empresa1', 'tesoreria', { detalle: ['breve', 'completo'] });
memoria.registrar({ id: 'rec_0001', situacion: 'caja_baja', tool: 'preparar_transferencia_interna', fecha: '2026-12-01', desenlace: 'pendiente' });
memoria.anotarDesenlace('rec_0001', 'rechazada');

const almacen = new AlmacenEspecialistasArchivo('./especialistas');
await almacen.guardar('empresa1', 'tesoreria', memoria.exportar());

// later: restore and ask the rule (the dates come as parameters, not from the clock)
const otra = MemoriaEspecialista.restaurar(await almacen.cargar('empresa1', 'tesoreria'), { detalle: ['breve', 'completo'] });
otra.rechazadaReciente('caja_baja', '2026-12-09', 14); // true
```

Runnable: `npm run ejemplo:memoria` (code in [`examples/erp-sintetico/src/memoria-especialista.ts`](examples/erp-sintetico/src/memoria-especialista.ts), notes in [`docs/ejemplos/memoria-especialista.md`](docs/ejemplos/memoria-especialista.md), in Spanish).

## Direct mode

A surface that declares protocol 1.1 can send `user.input` with `comando: { tool, args }` instead of text (a button, a shortcut, or the fallback when there is no model). The `Orquestador` runs that tool through `Herramientas` without going through the LLM, with the same permissions, the same injected context and the same idempotency. `confirmar_*` is always rejected (only the `Confirmador` does it, in front of the person) and a `preparar_*` by command goes through the usual path: `ProposalStore` and a hydrated `ConfirmationCard`, executing nothing. The result of a read is shown with the component the integrator registers for that tool (`componentesPorTool`) or, if there is none, `DetailCard` for an object and `DataTable` for a list.

## Recommendation component

`Recommendation` (v1) is the tenth component in the closed catalog: an area specialist's advice with its evidence next to it (design in [ADR-005](docs/adr/ADR-005-especialistas.md)). Current status: the component exists in the contract, the core and the web surface, and the specialists of the example ERP emit it (see [Specialists by area](#specialists-by-area)). What is in place:

- **Text and numbers are separate.** `consejo` and `motivo` are the model's text and cannot contain any digit (stricter than the amount heuristic, which lets percentages and small numbers through): the `Compositor` discards a field that has one, and the schema rejects it too. If `consejo` is left empty, the recommendation is not shown half-built: it is rejected and the model gets the usual single retry. Every figure goes in `evidencia`, hydrated from a read of the form `{ recomendaciones: [...] }` (see [`CONTRACT.md`](packages/mcp-contract/CONTRACT.md)), each value with its origin and its date. The model only picks which recommendation to show, by `recomendacion_id`; anything else it writes in server fields is discarded.
- **Its own lifecycle.** It stays until the person dismisses it or acts on it (`dismiss_on: ["action_done"]`); it does not close on a timer or on the next phrase.
- **Closed actions, none of them confirms.** `descartar` withdraws the card; `aceptar` only exists if the recommendation offers an action. The screen never receives `tool` or `args`: it returns only `recomendacion_id` in the `ui.action`. The server resolves the action by id (see [Specialists by area](#specialists-by-area)).

## Autonomous rounds

`Sesion.correrRonda(dominio, opciones)` runs one domain agent with nobody on the other side and without going through the router. The core can run rounds; there is no scheduler (when a round runs is up to whoever deploys, see [ADR-005](docs/adr/ADR-005-especialistas.md)). Today the only thing that triggers one is the web demo, which runs the treasury round when a session opens and any specialist's round when the person asks for it ("Revisar", "Revisar de nuevo" or "Revisar todos"). What a round can and cannot do:

- **Read-only, enforced by the core and not by the prompt.** The model is not given the declaration of any `preparar_*` tool, even if the agent has them; if it calls one anyway it is blocked (`tool_bloqueada`, `motivo: "ronda_solo_lectura"`). `confirmar_*` stays as always. A round never produces `propuesta_guardada`. It also cannot show components that ask for a decision (`ConfirmationCard`, `Clarification`, `FormCard`), and `clarify` is not available.
- **Marked in the core.** Every trace event of the run, `intencion_inicio` and `intencion_fin` included, carries `iniciada_por: "servidor"`. The mark belongs to the run, not to the session or the trace: a round and a person's turn can be interleaved without marking each other wrong. `Sesion.manejar` and `Sesion.comando` accept the same mark (`{ iniciadaPor: INICIADA_POR_SERVIDOR }`) for a command run by the server.
- **Not a person's turn.** It does not write to `MemoriaSesion` (neither the instruction nor a focus), does not touch `ultimaCorrida` or the current intent, does not abandon or alter the person's open proposals, does not step on a clarification in progress and does not save the session snapshot.
- **One at a time per session.** `manejar`, `texto`, `comando` and `correrRonda` of one `Sesion` go through a queue, in arrival order (ADR-003). The exception is `ui.dismissed`, which has to be able to cut a run in progress.
- **Per-round caps.** `topeUsd` (cost, from the per-intent measurement of `intencion_fin`) and `topePasos` (calls to the model), both required. They are checked before each call to the model; when one runs out the round ends with an error notice (`RONDA_TOPE_GASTO` or `RONDA_TOPE_PASOS`) and no partial result. As with the global budget, a single call can overshoot `topeUsd`, because its cost is only known afterwards; if the provider reports no cost, only the step cap can act. The provider's global budget (`ProveedorConPresupuesto`) still applies on top.
- **Always ends in a final directive** (ADR-001). The result tells three outcomes apart: `resultado` (there is something to show: one validated envelope), `sin_novedades` (the agent closed with `report_error` and the code `SIN_NOVEDADES`, which only counts inside a round; no envelopes) and `error` (a single error notice).
- **The role decides the tools.** The round runs with the role of the `Sesion`; use a read-only role.

```ts
const sesion = d.orquestador.crearSesion(contextoDe('lectura'));
const r = await sesion.correrRonda('tesoreria', {
  consigna: 'Revisá la posición de tesorería y avisá si hay algo que valga la pena mirar.', // written by the deployment, not by a person
  contexto: resumenYaSaneado, // optional; the core passes it through as is and does not trace it
  topeUsd: 0.5,
  topePasos: 4,
});
// r: { estado: 'resultado' | 'sin_novedades' | 'error', dominio, intentId, traceId, sobres, codigo?, gastoUsd: number | null, pasos }
```

Runnable example with the scripted model: `npm run ejemplo:ronda` ([`docs/ejemplos/ronda.md`](docs/ejemplos/ronda.md)). Code: [`packages/core/src/ronda.ts`](packages/core/src/ronda.ts) and `Sesion.correrRonda` in [`Orquestador.ts`](packages/core/src/Orquestador.ts).

### Round templates

When a round needs to hand the specialist something variable, it always uses the same prompt: a fixed `PlantillaRonda` with named variables (`{{memoria}}`), defined once with `definirPlantillaRonda`, immutable, with an `id` and an integer `version`, and no dependencies. Each variable declares a description, whether it is required (or an optional one with a default) and a maximum length. Definition fails if a marker is undeclared, a declared variable is unused or a name is malformed; `completar` fails with a typed `ErrorPlantillaRonda` (missing, undeclared, not a text, too long). Substitution is single-pass, and each value goes between `«` and `»` with those delimiters, brackets and control characters neutralized inside the value, so a value is data and cannot pass for the template's instructions. Variables are for qualitative context and memory; business figures still come from the server through tools.

```ts
await sesion.correrRonda('tesoreria', { plantilla: PLANTILLA_RONDA_TESORERIA, variables: { memoria: memoria.texto(), situaciones_permitidas: 'pesos_sin_uso', foco: 'los depósitos' }, topeUsd: 0.25, topePasos: 5 });
```

`plantilla`/`variables` and `consigna`/`contexto` are mutually exclusive. The trace carries `plantilla_id`, `plantilla_version` and the variable names, never their values. Runnable: `npm run ejemplo:plantilla`. Design in [ADR-005](docs/adr/ADR-005-especialistas.md), decision 15.

## Specialists by area

Status, stated literally: the example ERP has ten specialists, one per area, that advise with evidence and remember outcomes. **They already show in the web demo** (`npm run web:dev`), with the scripted model; with a real model only locally and with the demo's explicit opt-in. There is still no scheduler, the prompts of the other nine copy treasury's, and none of this was measured against a real model. You can also see treasury by running `npm run ejemplo:especialista` and all of them in the tests. Details in [`docs/ejemplos/especialista.md`](docs/ejemplos/especialista.md) (in Spanish), in the "Specialist" section of each [`docs/agentes/<area>.md`](docs/agentes/README.md) and in [ADR-005](docs/adr/ADR-005-especialistas.md).

| Area (`name`) | What it detects | On accept |
|---|---|---|
| Treasury (`tesoreria`) | The payments account does not cover the due dates of the week; a deposit the bank credited with a different amount, or not credited; idle pesos | Prepares an internal transfer between your own accounts for the shortfall (the person confirms); the deposits open a read; idle pesos only advise |
| Cash (`caja`) | A cash count whose difference between counted and expected is 10.00 USD or more | Opens that day's cash movements |
| Collections (`cobranzas`) | A customer over their credit limit; invoices overdue for more than 60 days | Opens the customer's account statement |
| Payments (`pagos`) | A supplier invoice loaded twice; an overdue supplier invoice | Opens a read (supplier statement or payables); it never prepares a payment |
| Invoicing (`facturacion`) | An issued, overdue invoice with no collection applied | Opens the invoice detail |
| Purchasing (`compras`) | An item below its minimum with no pending purchase order; a pending order past its supplier's lead time | Prepares a purchase order (the person confirms); the late order opens the pending orders |
| Stock (`stock`) | An item with no stock; an item with less than 3 days of coverage | Opens the item sheet |
| Pricing (`precios`) | A list price below cost; a margin below the minimum | Opens that item's price history in that list |
| Sales (`ventas`) | A day whose sales fell below 60 % of the median for that weekday | Opens that day's sales summary |
| Management (`gestion`) | It has no data of its own: it prioritizes the three most important alerts of the day, from the other areas | Opens the read of that alert; it never prepares anything |

Only treasury and purchasing can end up writing, and only after the person confirms the `ConfirmationCard`; the other eight open a read and note the acceptance in their memory.

### The treasury example

- The server computes the situations (`sugerir_recomendaciones_tesoreria`); before spending a model call, the deployment queries them and drops those the memory marks as recently rejected. If none is left, there is no model round.
- In the round (read-only role, spend and step caps) the model picks an allowed situation and shows it with `Recommendation`. `consejo` and `motivo` carry no digits; the evidence (value, origin and date) is built by the server, also from other readings of the same run that the model names by `source_id` (for example inflation); a foreign id is dropped and leaves a trace event.
- The recommendation is recorded in memory as pending. When someone taps "Accept", the screen sends only `recomendacion_id`: the server resolves the destination (a `preparar_*` or a read, never a `confirmar_*`), checks the permission of the accepting person's role and prepares the operation as if that person had asked for it; confirmation is still a tap on the `ConfirmationCard`. "Dismiss" records a rejection.
- The destination lives in a per-tenant registry in the `Orquestador` with its own validity (24 hours by default, independent of the 15-minute proposal TTL), outside the session snapshot.

Runnable: `npm run ejemplo:especialista`.

### In the web demo

- The mesa lists the ten specialists with their state. Opening the session runs only the treasury round; opening another one runs its round, one at a time per session, and "Revisar todos" runs the missing ones in series.
- Routes, per specialist (`nombre` is one of the ten; any other name gets a 404): `GET /api/sesion/[id]/especialista/[nombre]` returns its state and what it remembers, `POST /api/sesion/[id]/especialista/[nombre]/ronda` runs its round and `DELETE /api/sesion/[id]/especialista/[nombre]/memoria` deletes what it remembers. "Accept" and "Dismiss" go through the usual `/mensaje` route, with only the `recomendacion_id`.
- Each demo session has its own deployment (its ERP, its memory and its recommendation registry), so nothing is shared between visitors, and what one specialist remembers does not reach another.

### Define a specialist

What distinguishes one specialist from another is its definition; the detection, the memory and the round with caps and read-only role are common. `definirEspecialista` (in `@agentic-erp/core`) validates the name and builds the definition, with its tool name `sugerir_recomendaciones_<name>`, its round template `ronda_<name>`, and its user `especialista_<name>`; `crearCatalogoEspecialistas` freezes the list and rejects repeated names, and `obtenerEspecialista` looks one up.

```ts
import { crearCatalogoEspecialistas, definirEspecialista, obtenerEspecialista } from '@agentic-erp/core';

const garantias = definirEspecialista({
  nombre: 'garantias',
  titulo: 'Garantías',
  consigna: 'Revisá las situaciones de garantías que detectó el servidor y recomendá la más importante de las permitidas con una Recommendation. Si ninguna merece avisar, terminá con SIN_NOVEDADES.',
});
const catalogo = crearCatalogoEspecialistas([garantias]);
obtenerEspecialista('garantias', catalogo).herramientaDeteccion; // 'sugerir_recomendaciones_garantias'
```

The definition is not enough: the ERP also has to expose the read-only tool `sugerir_recomendaciones_garantias` (the situations and their evidence are computed there, by the server) and the area's agent has to include it and the `Recommendation` component. The ten of the example are in [`examples/erp-sintetico/src/catalogo-especialistas.ts`](examples/erp-sintetico/src/catalogo-especialistas.ts); `correrRondaEspecialista(nombre, despliegue, opciones)` runs the round of any of them (see [`docs/ejemplos/especialista.md`](docs/ejemplos/especialista.md)).

## Step-up

A proposal can demand more than the person's tap: `motivo` (a required text), `supervisor` (user and credential of another person with a higher role) or `supervisor_y_motivo`. The `ConfirmationCard` declares what it asks for (`step_up`), the credential and the reason travel from the screen to the server inside `confirmar_*` (`autorizacion`) and the confirmation credential does not enter the model or the traces. `@agentic-erp/mcp-contract` includes a reference credential check (scrypt) for the server. See [`CONTRACT.md`](packages/mcp-contract/CONTRACT.md).

## Audit

Every intent leaves a JSONL trace (`Trace`): router, agent, tools, proposals and confirmation, with secrets redacted. The demo prints how many events it recorded and checks that neither the token nor the confirmation credential appear in it. An excerpt from a run of `npm run ejemplo:auditoria` (trimmed to 5 of the 11 events; its clocks are fixed, so `duracion_ms` here is not a real timing):

```jsonl
{"ts":"2026-12-06T12:00:00.005Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"tool_llamada","agente":"caja","tool":"preparar_movimiento_caja","args":{"tipo":"egreso","concepto":"Limpieza","importe":"85"}}
{"ts":"2026-12-06T12:00:00.006Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"propuesta_guardada","agente":"caja","tool":"preparar_movimiento_caja","proposal_id":"prop_0001","duracion_ms":7}
{"ts":"2026-12-06T12:00:00.009Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"intencion_fin","resultado":"ok","duracion_ms":63,"llamadas_modelo":2,"entrada_tok":0,"salida_tok":0,"costo_usd":null,"tools":1}
{"ts":"2026-12-06T12:00:00.010Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"confirmacion_enviada","proposal_id":"prop_0001","tool":"confirmar_movimiento_caja","step_up":"supervisor","con_autorizacion":true}
{"ts":"2026-12-06T12:00:00.011Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"confirmacion_aplicada","proposal_id":"prop_0001","tool":"confirmar_movimiento_caja","idempotente":false,"duracion_ms":7}
```

Three complete traces (happy path, wrong credential and retry) are in [`docs/ejemplos/auditoria.md`](docs/ejemplos/auditoria.md); regenerate them with `npm run ejemplo:auditoria`.

### Observability

Events that close an operation carry `duracion_ms` (integer, from an injectable monotonic clock: `ahoraMs` in the `Orquestador` options). `llm_respuesta` and `router` add the model usage when the provider reports it (`modelo`, `entrada_tok`, `salida_tok`, `costo_usd`: an estimate, `null` if there is none). Each intent ends with an `intencion_fin` event that carries the totals.

| Group | Events | What they measure |
|---|---|---|
| Intent | `intencion_inicio`, `router`, `intencion_fin`, `aclaracion_resuelta`, `cancelada_por_persona`, `ronda_inicio`, `ronda_fin`, `ronda_excepcion` | `router`: classification time and model usage. `ronda_inicio`: `dominio`, `tope_usd`, `tope_pasos`; `ronda_fin`: `estado`, `codigo`, `gasto_usd`, `pasos`. `intencion_fin`: `resultado` (`ok`, `error`, `cancelada`, `aclaracion`), `codigo`, `duracion_ms`, `llamadas_modelo`, `entrada_tok`, `salida_tok`, `costo_usd`, `tools` |
| Model | `llm_respuesta`, `llm_error` | `duracion_ms` of the call and its usage |
| Tools | `tool_llamada`, `tool_ok`, `tool_error`, `tool_reintento`, `tool_excepcion`, `tool_bloqueada`, `propuesta_guardada`, `validacion_args_omitida`, `campos_reservados_descartados` | `tool_ok`, `tool_error` and `propuesta_guardada`: `duracion_ms` including retries; `tool_reintento`: `intentos` |
| Agent and UI | `agente_inicio`, `agente_error`, `agente_cancelado`, `directiva_final`, `validacion_fallida`, `campo_descartado`, `codigo_error_inventado` | steps and validations, no timing |
| Confirmation | `confirmacion_enviada`, `confirmacion_aplicada`, `confirmacion_rechazada`, `confirmacion_idempotente`, `confirmacion_sin_respuesta` | `duracion_ms` of the server call (applied, rejected by the server, no response) |
| Session | `sesion_no_guardada`, `mensaje_invalido`, `ui_descartada`, `accion_desconocida`, `comando_directo`, `comando_rechazado`, `comando_componente_incompatible` | failures and rejected inputs |

A run started by the server and not by a person (an autonomous round, or a command with `iniciadaPor`) adds `iniciada_por: "servidor"` to every one of its events; a person's events do not carry the field. `tool_bloqueada` has a `motivo`: `confirmar_no_expuesto`, `fuera_del_dominio`, `sin_permiso_o_inexistente` or, in a round, `ronda_solo_lectura`.

`new Trace({ alRegistrar })` calls a function with each event, already redacted, after storing it (an exception from the subscriber is caught). On top of that, `@agentic-erp/core` includes an OTLP/HTTP exporter with no dependencies: any backend that accepts OTLP works (an OpenTelemetry Collector, or whatever you already run). Attributes follow the OpenTelemetry GenAI semantic conventions (`gen_ai.*`), which are still in development and may change; own attributes use the `agentic_erp.` prefix.

```ts
import { ExportadorOtlp, Orquestador, Trace } from '@agentic-erp/core';

const exportador = new ExportadorOtlp({ url: 'http://localhost:4318/v1/traces', servicio: 'mi-erp' });
const trace = new Trace({ alRegistrar: exportador.alRegistrar });
const orquestador = new Orquestador({ /* ... */ trace });
// One span per intent, with child spans per model call, tool, router and confirmation.
await exportador.vaciar(); // before shutting the process down
```

What does not leave: tool arguments, the person's text (unless you pass `incluirTexto: true`, which adds only the intent text to the root span), the step-up reason, error messages and result values. Only names, ids, codes, counts and durations. A failing collector never breaks the flow: `exportarOtlp` returns `{ ok: false, motivo }`. Confirmation events arrive after `intencion_fin`, so they are exported as a short trace (same `trace_id`, spans with no parent). The core does not read environment variables; if you want to configure the URL that way, do it in your own code.

## Tests

- Unit and integration tests per package.
- `tests/seguridad.test.ts`: the model never receives the token or the confirmation credential (nor the field name), amounts come from the server, the model cannot confirm, and the token and the confirmation credential do not remain in the traces.
- `apps/web`: 226 unit and component tests (GenUI renderer, demo server, session limits, security headers), part of `npm run check`.
- `npm run e2e`: browser tests of the web demo with Playwright (walkthroughs, credential and token handling, keyboard and narrow screens, CSP violations). They build and start the app, are not part of `npm run check`, and need Chromium once: `npx playwright install chromium` from `apps/web`.
- Golden evals: 73 phrases with the router plan, tools used and expected component; they run offline and are part of `npm run check`.
- Specialist round cases: 36 cases (separate from the 73 phrases) that run the ten specialists with a scripted model; same command, same offline run.
- `tests/seguridad.test.ts` also covers the specialist flow end to end (round, accept, confirm): the token, the confirmation credential, the reason and the recommendation's destination never reach the model.
- Round templates: `packages/core/tests/plantillaRonda.test.ts`, plus the round, trace and security cases in `tests/rondas.test.ts` and `tests/seguridad.test.ts` (a hostile value reaches the model as delimited data and never reaches the trace).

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

Runs against real models are added with `npm run eval:real` (see the thresholds above); the provider respects the spend cap `LLM_LIMITE_USD`. Latency per phrase is only reported with a real model: offline it measures the machine, not a model.

### Specialist round cases

Besides the 73 phrases, `npm run eval` runs 36 round cases from `evals/rondas.json` (13 for treasury and 2 or 3 for each of the other nine specialists); they are counted and reported on their own (their own section in `evals/reportes/ultimo.md` and `ultimo.json`, and their own line in the summary). Each case sets the specialist's initial memory, the day of the round, the fixed value of the indicator, the adjustments to the ERP data when a situation is not triggered by the seed, the model's script and the expected outcome. They cover the four treasury situations and the situations of the other nine specialists (each one's recommendation with its destination, and the silence after a recent rejection), inflation as extra evidence, a round with no news, rounds silenced by a recent rejection (and one whose rejection is old, so the situation comes back), a round where the server finds nothing, a blocked `preparar_*` attempt, a digit in the advice corrected on retry, and a foreign `source_id` as extra evidence.

Each case checks: the outcome (recommendation, no news, or no round because the server's pre-check or the memory silenced it, with zero model calls); that every evidence value resolves to a read of that round, compared against what the servers returned; that `consejo` and `motivo` have no digits; that the registered destination is a `preparar_*` or a read, never `confirmar_*`; that the round's trace has no `propuesta_guardada`, no calls to `preparar_*` or `confirmar_*`, and every event is marked `iniciada_por: servidor`; that spend and steps are within the caps; and that every envelope is valid. With the script it also checks that no token reaches the model and that no script step is left unused. Offline requires 100 %. With a real model (`--proveedor=openai`) the cases run too, without requiring the exact trajectory (only the type of outcome and the guarantees), and the cases that depend on a script that misbehaves on purpose are skipped; they are reported without a threshold, and there are no published results against a real model. To run only these: `npm run eval -- --filtro=ron`.

## Pending

- A scheduler for rounds (ADR-005): today rounds are triggered from the web demo or by whoever deploys, with no scheduler. Also pending: adapting the prompts of the nine specialists beyond treasury, and running any of them against a real model.
- More domain examples, and published results of evals against real models (the runner and its thresholds exist; there are no published results or scheduled run yet).

## License

[MIT](LICENSE) (c) 2026 Leonardo Alvarez.
