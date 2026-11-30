[English](README.md) | **Español**

# agentic-erp-core

> **En la gestión, el agente propone y la persona decide.**

Framework (TypeScript) para agregarle una capa agéntica a un ERP sin dejar que el modelo toque dinero ni confirme nada por su cuenta.

[![CI](https://github.com/alvarezleonardo/agentic-erp-core/actions/workflows/ci.yml/badge.svg)](https://github.com/alvarezleonardo/agentic-erp-core/actions/workflows/ci.yml)
[![Licencia: MIT](https://img.shields.io/badge/licencia-MIT-blue.svg)](LICENSE)
[![Node >=22](https://img.shields.io/badge/node-%3E%3D22-339933.svg)](.nvmrc)
[![Versión 0.2.0](https://img.shields.io/badge/versi%C3%B3n-0.2.0-informational.svg)](CHANGELOG.md)

![Demo web: un egreso de caja que pide supervisor, de la frase al sello de confirmado y las garantías](docs/demo/web.gif)

La demo web, en una corrida: una frase pide un egreso de caja, el comprobante (una `ConfirmationCard`) muestra el total marcado como calculado por el servidor, un supervisor tipea su credencial, el comprobante recibe su sello de confirmado y la cinta de auditoría muestra las garantías verificadas en el servidor para esa sesión. Corre sobre el ERP sintético con un LLM guionado, sin red ni claves: ver [Demo web](#demo-web).

## Demo de terminal

![Demo de terminal: egreso de caja con confirmación por credencial](docs/demo/demo.gif)

La misma idea en la terminal: el modelo propone, pero no escribe ni pone montos; la persona decide. Una frase llega a la `ConfirmationCard` con el monto calculado por el servidor MCP, un supervisor confirma con su credencial (step-up, que viaja de la pantalla al servidor sin pasar por el modelo) y recién ahí se escribe en el ERP. Cada garantía del cierre se verifica en runtime. Corre offline con un LLM guionado: `npm run demo`.

## Demo web

`apps/web` es la superficie de referencia de los nueve componentes de `contracts/genui`: una app Next.js que dibuja cualquier sobre validado y deja recorrer el flujo proponer/confirmar en un navegador. Para correrla en local:

```bash
npm install
npm run web:dev     # http://localhost:3000
```

Qué muestra:

- Un chat con el agente y una mesa de componentes, donde aparecen el comprobante y los demás componentes.
- Una cinta de auditoría con la traza del servidor de la sesión, con el JSON desplegable de cada evento.
- Cuatro recorridos guiados: un egreso de caja que pide supervisor, una credencial incorrecta (el comprobante sigue abierto y el reintento funciona), un reintento idempotente (la misma confirmación enviada dos veces escribe una sola vez) y los indicadores del día.
- Las garantías, verificadas en el servidor para cada sesión: el modelo no escribió nada, nunca recibió un token ni una credencial, la traza no contiene ninguno de los dos y cuántas escrituras se confirmaron.
- Un catálogo de los nueve componentes en `/componentes`.

El modo demo usa el ERP sintético y un LLM guionado, así que no necesita red ni claves. Existe un modo con LLM real solo en local, con opt-in explícito (`AGENTIC_WEB_MODO_REAL=1` más las variables `LLM_*` de `.env.example`); en cualquier despliegue de Vercel queda deshabilitado, sin importar las variables.

Para deployarla en Vercel: creá un proyecto desde este repositorio con **Root Directory** `apps/web` y dejá activada la opción "Include source files outside of the Root Directory in the Build Step" (viene activada por defecto). `apps/web/vercel.json` define la instalación (desde la raíz del repositorio, por los workspaces de npm) y el build con webpack. No hace falta ninguna variable de entorno. Las respuestas llevan una Content-Security-Policy estricta (nonce por pedido, sin `unsafe-eval` en producción) y las cabeceras de seguridad habituales, y la creación de sesiones tiene un límite por IP. Todavía no hay una URL pública de la demo.

Límite conocido: las sesiones viven en la memoria de una instancia. Con varias instancias una confirmación puede caer en otra y la sesión se reinicia; es la misma brecha que el pendiente sobre persistir el `ProposalStore`.

## Por qué existe

Un agente que lee tu ERP es fácil; uno en el que se pueda confiar para mover dinero, no. Los principios de [ADR-001](docs/adr/ADR-001-principios.md) lo resuelven con mecanismos y pruebas, no con confianza en el modelo: las escrituras se parten en `preparar_*` y `confirmar_*` y solo la persona confirma, los montos los pone el servidor, el modelo nunca ve el token ni la credencial de confirmación, y toda corrida termina en una directiva final. Con [ADR-002](docs/adr/ADR-002-un-orquestador.md), la cobertura de un ERP completo sale de un orquestador con agentes de dominio acotados, no de un enjambre que se delega trabajo entre sí.

*English summary:* a TypeScript framework to add an agent layer on top of any ERP exposed through MCP. One orchestrator with scoped agents (at most 15 tools each, never a swarm), a hybrid rules+LLM router, and a hard propose/confirm split: the model only calls `preparar_*` tools, the server computes every amount, confirmation tokens and supervisor credentials never reach the model, and every run ends in `render_ui`, `clarify` or `report_error`. Supervisor step-up (credential and reason) travels from the screen to the server, never through the model. Ships with a synthetic ERP with ten area agents (sales, stock, purchases, cash, invoicing, collections, supplier payments, treasury, pricing and a daily close), a terminal demo (`npm run demo`, offline, scripted LLM), a golden eval set (73 phrases) that runs offline with a scripted LLM and can also run against a real model with a spend cap, and security tests. Status: v0.2.0, MIT. Docs are in Spanish.

## Qué resuelve

Un agente que lee tu ERP es fácil. Uno en el que podés confiar para que prepare un pedido a un proveedor o un egreso de caja es otra cosa. Este núcleo fija las reglas que lo hacen seguro:

| Principio | Cómo se cumple |
|---|---|
| El agente propone, la pantalla muestra, la persona confirma | Las escrituras son pares `preparar_*` / `confirmar_*`. Solo el `Confirmador` llama a `confirmar_*`, y solo ante un `ui.action` de la persona. |
| El servidor pone los montos | El `Compositor` hidrata importes desde la salida de las tools y descarta lo que el modelo escriba en esos campos (`x-source`) o diga con cifras. |
| El modelo nunca ve el token ni la credencial de confirmación | El token vive en el `ProposalStore`; al modelo le llega una vista sin secretos. La credencial de confirmación va de la pantalla al servidor y no entra en las trazas. |
| Un orquestador, no un enjambre | Agentes de dominio con ≤15 tools que no se hablan entre sí (ver [ADR-002](docs/adr/ADR-002-un-orquestador.md)). |
| Router híbrido | Reglas en español primero; si no alcanzan, el modelo clasifica por llamada a función; si nada clasifica, se le pregunta a la persona. |
| Nunca queda en el aire | Toda corrida termina en `render_ui`, `clarify` o `report_error`, incluso si el modelo cae o se agota el presupuesto. |

Los principios completos están en [ADR-001](docs/adr/ADR-001-principios.md).

El patrón explicado de punta a punta, con diagrama y código real: [Patrón proponer/confirmar](docs/patron-proponer-confirmar.md) (también en inglés: [Propose/confirm pattern](docs/propose-confirm-pattern.md)).

## Dónde encaja en el ciclo agéntico

Ubicado en el ciclo que describen [IBM](https://www.ibm.com/mx-es/think/topics/agentic-ai) y [Google Cloud](https://cloud.google.com/discover/what-is-agentic-ai?hl=es-419), el núcleo cubre percepción, razonamiento, acción y orquestación; la acción llega solo hasta proponer y aprender queda afuera a propósito.

| Etapa | Componentes |
|---|---|
| Percibir | `Router` (reglas en español y, si no alcanzan, clasificación por el modelo), `Permisos` por rol, contexto de sesión que inyecta `Herramientas` |
| Razonar y planificar | El `AgentRunner` de cada agente de dominio (bucle acotado de 6 pasos), con el plan de dominios que arma el `Router` |
| Actuar | Lecturas y tools `preparar_*` del agente; el `Compositor` arma la pantalla y la persona confirma. Solo el `Confirmador` llama a `confirmar_*` |
| Aprender o adaptarse | No hay. `MemoriaIntencion` y `MemoriaSesion` guardan ids, foco y las últimas 5 intenciones para retomar el hilo; no cambian el comportamiento entre sesiones |
| Orquestar | `Orquestador`: corre los agentes del plan en orden fijo; las trazas (`Trace`) dejan cada paso auditable |

El núcleo no aprende ni se adapta solo, y es una decisión: en un ERP pesan más la previsibilidad y la auditoría que la autonomía. IBM define la IA agéntica como un sistema que logra un objetivo "bajo poca supervisión"; acá la supervisión es obligatoria en toda escritura.

## Arquitectura

```mermaid
flowchart TB
    P([Persona]) -->|texto| S[Superficie]
    S -->|user.input / ui.action| O[Orquestador]
    O --> R{Router<br/>reglas + LLM}
    R --> A[Agentes de dominio<br/>ventas, stock, compras, caja, facturación]
    A -->|tools de lectura y preparar_*| H[Herramientas<br/>inyecta contexto e idempotencia]
    H -->|MCP| E[(Servidor MCP del ERP<br/>fuente de verdad)]
    A -->|directiva final| C[Compositor<br/>hidrata montos desde el servidor]
    C -->|ui.render validado| S
    S -->|confirmar + token + credencial opcional| F[Confirmador]
    F -->|confirmar_*| H
    PS[(ProposalStore<br/>token solo acá)] --- C
    PS --- F
```

El modelo ve únicamente el camino superior. La flecha de confirmación sale de la pantalla, no del modelo.

## Agentes por área

Cada área (ventas, stock, compras, caja, facturación, cobranzas, pagos a proveedores, tesorería, precios y listas, gestión del día) es un agente con su propia carpeta, su playbook en Markdown y su página con frases de ejemplo que los evals verifican. Ver [docs/agentes](docs/agentes/README.md), que incluye cómo sumar un área.

## Estructura

```
packages/
  core/          router, AgentRunner, ProposalStore, Compositor, Confirmador, Orquestador, memoria, permisos, trazas
  llm/           interfaz, ScriptedProvider, presupuesto de gasto, adaptador de ejemplo (variables de entorno)
  mcp-contract/  tipos, JSON Schema, verificación de conformidad, kit de servidor (token, idempotencia, credencial) y CONTRACT.md
  mcp-client/    cliente MCP (stdio, HTTP, en memoria) y cliente compuesto
contracts/genui/ componentes genéricos versionados (JSON Schema)
apps/web/        superficie web de referencia (Next.js): renderer de GenUI, servidor de la demo, cinta de auditoría, pruebas e2e
examples/erp-sintetico/  ERP determinista (ventas, stock, compras, caja, facturación, cobranzas, pagos a proveedores, tesorería, precios y listas, gestión del día) + reglas del router
  src/agentes/<área>/    un agente por carpeta: agente.ts y playbook.md (el prompt)
evals/           73 frases doradas, runner y reporte
tests/           pruebas de seguridad de punta a punta
docs/adr/        decisiones de diseño
docs/agentes/    catálogo de agentes por área, con frases de ejemplo probadas por los evals
```

## Quickstart

Requiere Node 22 o superior.

```bash
npm install
npm run check        # typecheck + tests + evals
npm run demo         # egreso de caja con credencial de supervisor, offline
npm run eval         # 73 frases con ScriptedProvider, sin red ni claves
npm run ejemplo:servidor   # el ERP sintético como servidor MCP por stdio
npm run web:dev      # la demo web en http://localhost:3000
npm run web:build    # build de producción de la demo web
npm run e2e          # pruebas de navegador de la demo web (necesita Chromium, ver abajo)
```

Para correr contra un modelo real, copiá `.env.example` a `.env`, completá `LLM_BASE_URL`, `LLM_API_KEY` y `LLM_MODEL` (cualquier endpoint compatible con `/chat/completions`) y ejecutá `npm run eval -- --proveedor=openai`. El proveedor respeta un tope de gasto (`LLM_LIMITE_USD`). No hay claves en el repositorio.

Ejemplo mínimo (en memoria, sin red):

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
// sobres incluye una ConfirmationCard con el total puesto por el servidor.
// Nada se escribió todavía: falta que la persona mande ui.action "confirmar".
```

## Conectar tu ERP

1. Exponé tu ERP como servidor MCP que cumpla [`CONTRACT.md`](packages/mcp-contract/CONTRACT.md) y comprobalo con `verificarConformidad(tools)`.
2. Definí tus agentes con `definirAgente` (prompt en español, ≤15 tools, sin `confirmar_*`).
3. Escribí las reglas del router para tu vocabulario.
4. Armá el `Orquestador` como en `examples/erp-sintetico/src/despliegue.ts`.
5. Sumá evals con tus frases reales.

## Modo directo

Una superficie que declara el protocolo 1.1 puede mandar `user.input` con `comando: { tool, args }` en vez de texto (un botón, un atajo, o el degradado cuando no hay modelo). El `Orquestador` ejecuta esa tool por `Herramientas` sin pasar por el LLM, con los mismos permisos, el mismo contexto inyectado y la misma idempotencia. `confirmar_*` se rechaza siempre (solo lo hace el `Confirmador` ante la persona) y un `preparar_*` por comando pasa por el camino de siempre: `ProposalStore` y `ConfirmationCard` hidratada, sin ejecutar nada. El resultado de una lectura se muestra con el componente que registre el integrador para esa tool (`componentesPorTool`) o, si no hay, `DetailCard` para un objeto y `DataTable` para una lista.

## Step-up

Una propuesta puede exigir más que el toque de la persona: `motivo` (texto obligatorio), `supervisor` (usuario y credencial de otra persona con rol superior) o `supervisor_y_motivo`. La `ConfirmationCard` declara qué pide (`step_up`), la credencial y el motivo viajan de la pantalla al servidor dentro de `confirmar_*` (`autorizacion`) y la credencial de confirmación no entra al modelo ni a las trazas. `@agentic-erp/mcp-contract` incluye una verificación de credenciales de referencia (scrypt) para el servidor. Ver [`CONTRACT.md`](packages/mcp-contract/CONTRACT.md).

## Auditoría

Cada intención deja una traza JSONL (`Trace`): router, agente, tools, propuestas y confirmación, con los secretos redactados. La demo imprime cuántos eventos registró y verifica que ni el token ni la credencial de confirmación aparezcan en ella. Extracto real de una corrida (recortado a 5 de los 10 eventos, sin editar valores):

```jsonl
{"ts":"2026-11-16T15:12:47.805Z","trace_id":"tr_4ee8d42b","intent_id":"int_7ge5re10g87p","evento":"tool_llamada","agente":"caja","tool":"preparar_movimiento_caja","args":{"tipo":"egreso","concepto":"Limpieza","importe":"85"}}
{"ts":"2026-11-16T15:12:47.809Z","trace_id":"tr_4ee8d42b","intent_id":"int_7ge5re10g87p","evento":"propuesta_guardada","agente":"caja","tool":"preparar_movimiento_caja","proposal_id":"prop_0001"}
{"ts":"2026-11-16T15:12:47.819Z","trace_id":"tr_4ee8d42b","intent_id":"int_7ge5re10g87p","evento":"directiva_final","agente":"caja","directiva":"render_ui","componente":"ConfirmationCard","fuente":"prop_0001","valida":true}
{"ts":"2026-11-16T15:12:47.823Z","trace_id":"tr_4ee8d42b","intent_id":"int_7ge5re10g87p","evento":"confirmacion_enviada","proposal_id":"prop_0001","tool":"confirmar_movimiento_caja","step_up":"supervisor","con_autorizacion":true}
{"ts":"2026-11-16T15:12:47.896Z","trace_id":"tr_4ee8d42b","intent_id":"int_7ge5re10g87p","evento":"confirmacion_aplicada","proposal_id":"prop_0001","tool":"confirmar_movimiento_caja","idempotente":false}
```

Tres trazas completas (camino feliz, credencial incorrecta y reintento) en [`docs/ejemplos/auditoria.md`](docs/ejemplos/auditoria.md); se regeneran con `npm run ejemplo:auditoria`.

## Pruebas

- Pruebas unitarias y de integración por paquete.
- `tests/seguridad.test.ts`: el modelo nunca recibe token ni credencial de confirmación (ni el nombre del campo), los montos salen del servidor, el modelo no puede confirmar, y el token y la credencial de confirmación no quedan en las trazas.
- `apps/web`: 126 pruebas unitarias y de componentes (renderer de GenUI, servidor de la demo, límites de sesión, cabeceras de seguridad), parte de `npm run check`.
- `npm run e2e`: pruebas de navegador de la demo web con Playwright (recorridos, manejo de la credencial y del token, teclado y pantallas angostas, violaciones de CSP). Construyen y levantan la app, no son parte de `npm run check` y necesitan Chromium una vez: `npx playwright install chromium` desde `apps/web`.
- Evals dorados: 73 frases con plan del router, tools usadas y componente esperado; corren offline y son parte de `npm run check`.

## Resultados de evals

Los evals dorados (73 frases) se corren con `npm run eval` y escriben `evals/reportes/ultimo.md` (ignorado por git).

| Modelo | Aciertos del router | Plan correcto | Componente correcto | Costo de la corrida | Fecha |
|---|---|---|---|---|---|
| ScriptedProvider (offline, guionado) | 73/73 | 73/73 | 73/73 | USD 0 | 24/11/2026 |

Cómo leerla (cada columna cuenta frases sobre 73; el reporte también informa tools correctas y tokens de entrada y salida):

- **Aciertos del router**: el origen de la clasificación (reglas, modelo o sin clasificar) coincide con el esperado.
- **Plan correcto**: la lista de dominios que arma el router coincide con la esperada, en orden.
- **Componente correcto**: el componente del último `ui.render` del slot principal coincide con el esperado.
- **Costo de la corrida**: suma del costo estimado que informa el proveedor en esa corrida, con la tabla de precios configurada. Con el guion offline es USD 0; si el modelo no tiene precio configurado se informa «sin precio» en vez de un valor.

Cada columna se mide por separado y no cambia el criterio de acierto total, que además exige tools, sobres válidos y step-up. Con un modelo real el origen del router se informa pero no hace fallar la frase.

Las corridas contra modelos reales se agregan con `npm run eval -- --proveedor=openai`; el proveedor respeta el tope de gasto `LLM_LIMITE_USD`.

## Pendiente

- Persistencia del `ProposalStore` para despliegues con varias instancias.
- Más ejemplos de dominio y evals contra modelos reales.

## Licencia

[MIT](LICENSE) (c) 2026 Leonardo Alvarez.
