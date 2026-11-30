# Borradores de publicación

Borradores para dar a conocer `agentic-erp-core`. **Nada de esto está publicado**: son textos para copiar y pegar a mano cuando se decida. El documento está en español; los borradores, en inglés (que es el idioma donde se busca el tema).

Regla para todo lo de abajo: solo se afirma lo que existe en el repositorio. Sin métricas, estrellas, usuarios ni benchmarks inventados.

## a) Descripción del repositorio en GitHub

Largo: 297 caracteres (límite de GitHub: 350).

```text
TypeScript framework for safe AI agents over any ERP exposed via MCP (Model Context Protocol). The model only prepares; a human confirms every write. Propose/confirm split, server-computed amounts, secrets never reach the LLM, idempotent confirmations, router, spend budget and offline evals. MIT.
```

## b) Topics sugeridos (16, máximo 20)

```text
ai-agents
agentic-ai
mcp
model-context-protocol
erp
human-in-the-loop
llm
llm-agents
typescript
orchestrator
guardrails
ai-safety
agent-framework
function-calling
tool-calling
idempotency
```

GitHub permite hasta 20 topics, en minúsculas y con guiones. Quedan 4 lugares libres por si se quiere sumar alguno.

## c) Campo Website

**PLACEHOLDER: hasta que exista la demo web (Vercel).** Mientras tanto, apuntar a la página del patrón:

```text
https://github.com/alvarezleonardo/agentic-erp-core/blob/main/docs/propose-confirm-pattern.md
```

Cuando exista la demo, reemplazar por su URL (ver sección f).

## d) Borrador de artículo (dev.to / Medium)

Título sugerido y cuerpo, listos para pegar. Las etiquetas de dev.to (máximo 4): `ai`, `typescript`, `mcp`, `security`.

---

# Propose, don't execute: building AI agents you can trust with an ERP

An AI agent that reads your ERP is easy to build. An agent you can trust to move money is a different problem. The model can misread a request, invent a figure, or be steered by text it reads along the way. If the tool that assembles a payment is also the tool that executes it, any of those mistakes ends in a real transaction.

[`agentic-erp-core`](https://github.com/alvarezleonardo/agentic-erp-core) is a TypeScript framework for adding an agent layer on top of an ERP exposed through MCP (the Model Context Protocol), built around one rule: **the agent proposes, the person decides.** This post walks through how that rule is enforced in the code, not just in the prompt. Everything below comes from the repository; the code identifiers are in Spanish (`preparar_*` means prepare, `confirmar_*` means confirm).

## Split every write in two

Each write in the ERP is exposed as a pair of tools:

- `preparar_X` validates, computes and stores a proposal on the server. It has no side effects.
- `confirmar_X` applies the stored proposal. It needs a confirmation token and an idempotency key.

The access rule is then simple. The model can only call `preparar_*` and read tools. Only a component called the `Confirmador` calls `confirmar_*`, and only after the person sends an explicit confirmation action from the screen.

A rule in a prompt can be ignored by a model. So the rule is also code. An agent definition that lists a confirmation tool is rejected at startup:

```ts
// packages/core/src/agentes.ts
const confirmar = def.tools.filter((t) => t.startsWith('confirmar_'));
if (confirmar.length) throw new Error(`El agente ${def.nombre} no puede llamar ${confirmar.join(', ')}: las confirmaciones las hace la persona`);
```

And if a model invents the call anyway, the agent loop blocks it instead of executing it:

```ts
// packages/core/src/AgentRunner.ts
// Los confirmar_* no existen para el modelo: los llama solo el orquestador tras un toque humano.
if (esConfirmar(call.name)) return bloqueada('confirmar_no_expuesto', 'Ese tool no está disponible: las confirmaciones las hace la persona tocando el botón en pantalla.');
```

## The server computes the money

A proposal comes back from the ERP server with a `proposal_id`, a `confirmation_token`, an expiry (`expira_en`) and a `total` computed server-side. The model never writes an amount that reaches the screen. A component called the `Compositor` hydrates the confirmation card from the tool output, and discards whatever the model puts in those fields or says with figures in its short spoken summary.

The token is a secret that goes only to the person's surface. The orchestrator keeps it in a `ProposalStore`, and what the model receives goes through a function that strips secrets:

```ts
// packages/core/src/ProposalStore.ts
static paraLlm(salida: Obj, fuente?: Fuente, maxFilas = 40): Obj {
  const limpia = quitarSecretos(salida);
  // ...
}
```

The repository has an end-to-end test file (`tests/seguridad.test.ts`) that checks, among other things, that neither the token nor the confirmation credential appear in anything sent to the model or in the traces, and that the model cannot confirm.

## The confirmation path

This is the whole flow:

```mermaid
sequenceDiagram
    actor P as Person
    participant S as Surface
    participant O as Orchestrator
    participant M as Model
    participant C as Confirmador
    participant E as ERP MCP server
    P->>S: "register a cash withdrawal of 85 for cleaning"
    S->>O: user.input
    O->>M: context + read and prepare tools
    M->>O: preparar_movimiento_caja
    O->>E: preparar_movimiento_caja
    E-->>O: proposal_id, token, expiry, total
    M->>O: render_ui(ConfirmationCard)
    O->>S: card with the server's amount
    P->>S: taps Confirm
    S->>O: ui.action "confirmar" + token
    O->>C: confirm
    C->>E: confirmar_movimiento_caja
    E-->>S: confirmed
```

The model only participates up to the confirmation card. The confirmation arrow leaves the screen, not the model.

The `Confirmador` is the only road from a proposal to a real change. It checks that the proposal exists and is still open, compares the token in constant time, checks expiry, and checks any step-up requirement before calling the server:

```ts
// packages/core/src/Confirmador.ts
const expira = typeof f.salida['expira_en'] === 'string' ? Date.parse(f.salida['expira_en']) : NaN;
if (Number.isFinite(expira) && expira <= ahora.getTime()) {
  this.store.marcar(f.id, 'abandonada');
  t('confirmacion_rechazada', { codigo: 'PROPUESTA_EXPIRADA' });
  return falla('PROPUESTA_EXPIRADA', 'La propuesta venció.', 'Pedí la operación de nuevo.');
}
```

## Idempotency and step-up

A double tap should never execute twice. If the surface does not send an idempotency key, one is derived from the person, the tenant and the proposal:

```ts
// packages/mcp-contract/src/kit.ts
export function claveIdempotencia(contexto: Pick<ContextoSesion, 'tenant' | 'usuario'>, proposalId: string): string {
  return `idk_${hashPayload({ tenant: contexto.tenant, usuario: contexto.usuario, proposal_id: proposalId }).slice(0, 32)}`;
}
```

Repeating a confirmation with the same key returns the same result flagged as idempotent; the same key with a different input is rejected.

Some operations should need more than a tap. A proposal can require a reason, a supervisor's credential, or both (`step_up`). The credential travels from the screen to the server inside the confirmation call. It never goes through the model, and it is redacted from the audit traces. Whether the credential is valid is decided by the server, not by the orchestrator.

## One orchestrator, scoped agents

Covering a whole ERP does not mean one giant prompt, and it does not mean a swarm of agents delegating to each other. The design (recorded in ADR-002) is one orchestrator with domain agents, each limited to 15 tools, which do not talk to each other. `definirAgente` enforces the limit.

A router decides which domains a sentence touches. It is hybrid: rules first, which are fast, auditable and cost no model call; if the rules are not enough, the model classifies the sentence with a function call; if nothing classifies it, the person is asked. Each agent runs a bounded loop of six steps and must finish with a final directive: render a screen, ask a clarifying question, or report an error. A run never ends in silence, even if the model fails or the budget runs out.

## The ERP side: an MCP contract

For the ERP, the framework defines a contract (`packages/mcp-contract/CONTRACT.md`) that an MCP server has to meet: reads, the prepare/confirm pairs, idempotency, and step-up. A function, `verificarConformidad(tools)`, checks a tool list against it without executing anything. For example, it rejects a field named like a secret anywhere other than a `confirmar_*` tool. The package also ships a small server kit: canonical JSON, a payload hash, token generation, constant-time comparison, and an idempotency registry port.

The repo includes a synthetic ERP with ten area agents (sales, stock, purchases, cash, invoicing, collections, supplier payments, treasury, pricing and a daily close). It is deterministic, and it runs as an MCP server over stdio.

## Budget, evals and the demo

Calling a real model costs money, so the LLM package includes a spend budget: the provider respects a configurable cap (`LLM_LIMITE_USD`) and the price table is an estimate you configure, not an invoice.

The repo also has a golden eval set of 73 phrases. Each one checks the router plan, the tools used and the component shown. They run offline with a scripted LLM, so they need no network or keys, and they are part of `npm run check`. They can also run against a real model with `npm run eval -- --proveedor=openai`. The README's results table only reports the offline run (73/73 on each column, USD 0): it measures that the plumbing is consistent, not how a real model performs. Runs against real models are listed as pending.

To see the idea working, run the demo. It is offline and uses a scripted LLM:

```bash
npm install
npm run demo
```

It shows a cash withdrawal: a sentence becomes a confirmation card with the amount set by the server, a supervisor confirms with a credential, and only then is the ERP written. The demo then checks each guarantee at runtime.

## What this does not do

It is a pattern for safe writes, not a complete permissions system. Permissions are checked in the orchestrator and again on the server, which is the authority. The orchestrator's proposal store is in memory today; persistence for multi-instance deployments is on the pending list. And the friction is deliberate: every write takes two calls and a tap from a person. In an ERP, predictability and auditability matter more than autonomy.

## Try it

The repository is MIT licensed: [github.com/alvarezleonardo/agentic-erp-core](https://github.com/alvarezleonardo/agentic-erp-core). A standalone write-up of the pattern, with sources, is in [`docs/propose-confirm-pattern.md`](https://github.com/alvarezleonardo/agentic-erp-core/blob/main/docs/propose-confirm-pattern.md). The documentation under `docs/` is mostly in Spanish. If you expose an ERP over MCP, start with `CONTRACT.md` and `verificarConformidad`.

---

Nota de edición: antes de publicar, contar palabras del cuerpo (objetivo 1200 a 1800), confirmar que el enlace a `docs/propose-confirm-pattern.md` ya está en `main`, y agregar la URL de la demo web si para ese momento existe.

## e) Línea para listas awesome-mcp

Lista candidata: [`punkpeye/awesome-mcp-servers`](https://github.com/punkpeye/awesome-mcp-servers). El formato típico de esa lista es `- [owner/repo](url) <iconos de lenguaje y alcance> - Descripción corta.`, y los iconos salen de la leyenda de la propia lista (hay uno para TypeScript y otro para local/cloud). Este repo es un framework y un contrato más que un servidor MCP "listo para usar", así que probablemente encaje en una sección de frameworks o de herramientas para desarrolladores, y no en las de servidores por categoría. **Verificar el README vigente de la lista (secciones, leyenda de iconos y reglas de contribución) antes de proponer nada.** No se abrió ningún PR.

Línea sin iconos (agregar los de la leyenda al momento de enviar):

```text
- [alvarezleonardo/agentic-erp-core](https://github.com/alvarezleonardo/agentic-erp-core) - TypeScript framework and MCP contract for safe AI agents over an ERP: the model only prepares, a human confirms every write, with server-computed amounts, idempotent confirmations and step-up authorization.
```

## f) Pendiente cuando exista `apps/web`

**PENDIENTE: no aplica hasta que exista la demo web desplegada.** Meta tags recomendados para la página de la demo (reemplazar `<URL>` por la URL real):

```html
<title>agentic-erp-core: AI agents that propose, people who decide</title>
<meta name="description" content="Demo of agentic-erp-core: an AI agent over an ERP that only proposes. The server sets the amounts and a person confirms every write.">
<link rel="canonical" href="<URL>/">

<meta property="og:type" content="website">
<meta property="og:title" content="agentic-erp-core: AI agents that propose, people who decide">
<meta property="og:description" content="Demo of an AI agent over an ERP that only proposes. The server sets the amounts and a person confirms every write.">
<meta property="og:image" content="<URL>/og.png">
<meta property="og:url" content="<URL>/">

<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="agentic-erp-core: AI agents that propose, people who decide">
<meta name="twitter:description" content="Demo of an AI agent over an ERP that only proposes. The server sets the amounts and a person confirms every write.">
<meta name="twitter:image" content="<URL>/og.png">
```

- Imagen Open Graph: 1200x630 px, PNG. Ruta sugerida: `apps/web/public/og.png` (se sirve como `/og.png`). No existe todavía.
- El título y la descripción son propuestas; ajustar al texto final de la demo.
- Cuando exista la URL, actualizar el campo Website del repositorio (sección c).
