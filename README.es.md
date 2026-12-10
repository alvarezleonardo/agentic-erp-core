[English](README.md) | **Español**

# agentic-erp-core

> **En la gestión, el agente propone y la persona decide.**

Un framework open source en TypeScript para poner agentes de IA sobre un ERP por MCP, sin sacarle la decisión a la persona. Trae un orquestador, agentes por área, proponer y confirmar, un catálogo cerrado de pantallas, rondas autónomas con memoria y trazas de auditoría. Licencia MIT.

**[Sitio del proyecto](https://alvarezleonardo.github.io/agentic-erp-core/)**: qué es y por qué importa, en dos minutos.

[![CI](https://github.com/alvarezleonardo/agentic-erp-core/actions/workflows/ci.yml/badge.svg)](https://github.com/alvarezleonardo/agentic-erp-core/actions/workflows/ci.yml)
[![Licencia: MIT](https://img.shields.io/badge/licencia-MIT-blue.svg)](LICENSE)
[![Node >=22](https://img.shields.io/badge/node-%3E%3D22-339933.svg)](.nvmrc)
[![Versión 0.5.0](https://img.shields.io/badge/versi%C3%B3n-0.5.0-informational.svg)](CHANGELOG.md)

![Demo web: la mesa con los diez especialistas, el de tesorería recomienda con su evidencia, se abre el de compras y recomienda una orden de compra, la persona acepta como supervisor, aparece la tarjeta de confirmación con el importe calculado por el servidor y confirma](docs/demo/web.gif)

Índice: [Qué trae el framework](#qué-trae-el-framework) · [Cómo se acomoda con los frameworks de agentes](#cómo-se-acomoda-con-los-frameworks-de-agentes) · [Una escena](#una-escena) · [Por qué importa](#por-qué-importa) · [Probalo](#probalo) · [Qué no está probado](#qué-no-está-probado) · [A dónde ir después](#a-dónde-ir-después) · [Demo de terminal](#demo-de-terminal) · [Demo web](#demo-web) · [Arquitectura](#arquitectura) · [Quickstart](#quickstart) · [Pendiente](#pendiente)

## Qué trae el framework

El núcleo no sabe nada de tu ERP: habla con él por MCP. Lo que trae es lo que hace falta alrededor del modelo para que trabaje sin quedarse con la decisión.

- **[Orquestador y agentes por área](#arquitectura)**: Un solo punto de entrada. Enruta con reglas y, si no alcanzan, con el modelo. Cada agente tiene su prompt, sus herramientas y los componentes que puede mostrar.
- **[Proponer y confirmar](#step-up)**: El modelo prepara la operación y la confirma una persona desde la pantalla. El token de confirmación no pasa por el modelo y un doble toque no ejecuta dos veces. Si hace falta, se pide un motivo o la aprobación de un supervisor.
- **[Pantallas de catálogo cerrado](#componente-recommendation)**: Diez componentes con contrato versionado, que el modelo elige y cuyas cifras completa el servidor.
- **[Permisos y sesiones](#persistencia-de-sesiones)**: Roles por herramienta, verificados antes de llamar y otra vez en el servidor. La sesión se guarda y se retoma en otro proceso.
- **[Rondas autónomas y especialistas](#rondas-autónomas)**: Corridas de solo lectura que arranca el servidor, con tope de pasos y de gasto (si el proveedor informa el costo), plantillas versionadas y memoria de lo que se aceptó o se descartó.
- **[Modo directo](#modo-directo)**: Una herramienta y sus argumentos, sin pasar por el modelo, para lo que no necesita interpretación.
- **[Auditoría y observabilidad](#auditoría)**: Cada intención deja una traza con los secretos tachados, exportable a OpenTelemetry.
- **[Evaluaciones](#resultados-de-evals)**: Frases de ejemplo y casos de ronda que corren en cada cambio con un modelo guionado.

## Cómo se acomoda con los frameworks de agentes

No reemplaza a un motor de agentes. Resuelve la parte que en un sistema de gestión no puede fallar: quién confirma, con qué montos y qué queda registrado. Los mismos patrones de los frameworks de agentes, con la confirmación fuera del modelo:

| Patrón | En agentic-erp-core |
|---|---|
| Uso de herramientas (tool calling) | Agentes de área con herramientas del servidor MCP, hasta 15 por agente |
| Enrutamiento (routing) | Enrutador con reglas y, si no alcanzan, con el modelo |
| Orquestador y trabajadores | Un orquestador y un agente por área |
| Persona en el circuito (human-in-the-loop) | Proponer y confirmar: el modelo prepara y confirma una persona |
| Estado y memoria | Sesiones que se retoman y memoria por especialista |
| MCP | Contrato, cliente y servidor de ejemplo |
| Evaluación | Frases y casos de ronda que corren en cada cambio con un modelo guionado |
| RAG | No incluido |

Estado con cada framework:

- **LangGraph y LangChain**: se combinan. Hay un ejemplo que corre ([examples/langgraph](examples/langgraph/README.md)) y una [comparación documentada](docs/comparacion-langgraph.md). El grafo puede ser el agente y la confirmación sigue pasando por el `Confirmador`, sin que el token ni la credencial de confirmación entren al estado del grafo.
- **MCP**: nativo. Es el contrato que cumple el servidor MCP del ERP, con su verificación de conformidad; hay un cliente (stdio, HTTP y en memoria) y un servidor de ejemplo por stdio sobre un ERP sintético.
- **CrewAI, AG2, BeeAI y LlamaIndex**: todavía no hay ejemplo. El contrato de confirmación no depende del motor del agente.

## Una escena

Abrís la sesión y, antes de escribir nada, ya hay un consejo esperándote. Nadie se lo pidió: el especialista de tesorería revisó solo las cuentas y dice «Conviene reforzar la cuenta de pagos antes de los próximos vencimientos». Al lado trae la evidencia: el saldo de la cuenta de pagos (USD 7.456,31), lo que vence en la semana (USD 8.770,50), el faltante (USD 1.314,19) y la inflación del mes, con su fuente, el Banco Central. Cada cifra dice de dónde sale y de cuándo es. Ninguna la escribió el modelo.

Aceptás. Todavía no se movió un peso: aparece el comprobante de una transferencia entre tus cuentas, con el importe que calculó el servidor. Recién cuando tocás Confirmar se escribe. Si en cambio descartás, el especialista lo recuerda y no vuelve con lo mismo durante un plazo (14 días por defecto).

Eso es lo que separa a un equipo de especialistas de una consulta común a un chat. Una consulta responde cuando alguien pregunta, no se acuerda de ayer y puede afirmar cualquier cosa con seguridad. Un especialista tiene un rol (solo lee), memoria (qué aceptaste y qué descartaste) y límites (topes de gasto y de pasos, sin permiso para escribir). Hay uno por área (diez en el ERP de ejemplo); la escena es la de tesorería.

Si te sirve, una estrella en GitHub ayuda a que más gente lo encuentre.

## Por qué importa

Un agente que lee tu sistema es fácil. Uno en el que se pueda confiar cuando hay plata de por medio, no. Acá eso no depende de que el modelo se porte bien: lo imponen el código y las pruebas.

- **El modelo propone, la persona decide.** Las escrituras se parten en preparar y confirmar. Solo una persona confirma; el modelo no tiene forma de hacerlo.
- **Los importes los calcula el servidor.** Si el modelo escribe un monto en un campo de importe, se descarta.
- **El token y la credencial de confirmación no llegan al modelo.** Tampoco quedan en las trazas.
- **En una recomendación, el modelo no escribe ningún número.** El consejo y el motivo no pueden llevar dígitos; las cifras vienen del servidor, con origen y fecha.

Las pruebas de seguridad de punta a punta están en [`tests/seguridad.test.ts`](tests/seguridad.test.ts).

## Probalo

Con Node 22 o superior, sin red ni claves (el modelo de la demo es un guion):

```bash
git clone https://github.com/alvarezleonardo/agentic-erp-core.git
cd agentic-erp-core
npm ci
npm run web:dev    # http://localhost:3000
```

Si el puerto 3000 está ocupado: `PORT=3100 npm run web:dev`. Al abrir, la primera recomendación es la de la escena: elegí un rol con permiso (operador, supervisor o gerente), tocá Aceptar y confirmá. Al abrir solo revisó tesorería; elegí otro especialista en la mesa (por ejemplo compras) para correr su ronda, o tocá "Revisar todos". Para ver al de tesorería en la terminal: `npm run ejemplo:especialista`.

## Qué no está probado

- No hay resultados contra un modelo real: todo lo publicado corre con un modelo guionado. El runner y sus umbrales existen, pero todavía no hay corridas publicadas.
- Hay diez especialistas, uno por área, pero las consignas de los otros nueve copian la de tesorería con el área cambiada (tesorería es además el único que lee un indicador externo, la inflación), y ninguno se midió contra un modelo real. No hay un planificador que decida cuándo corre cada ronda: lo decide quien despliega. En la demo la de tesorería corre al abrir la sesión y las demás cuando la persona las pide.
- La inflación sale de un servidor de indicadores que en la demo responde con un valor fijo. Falta el respaldo del archivo del INDEC.
- No hay una URL pública de la demo.

## A dónde ir después

- [Demo web](#demo-web): qué muestra cada pantalla y cómo deployarla.
- [Ejemplo de especialista](docs/ejemplos/especialista.md): el flujo de tesorería, las situaciones y la salida real, y cómo correr la ronda de cualquiera de los diez.
- [ADR-005, especialistas](docs/adr/ADR-005-especialistas.md): las decisiones de diseño y qué falta.
- [Agentes por área](docs/agentes/README.md): los diez agentes del ERP sintético y cómo sumar uno.
- [Patrón proponer/confirmar](docs/patron-proponer-confirmar.md): el mecanismo explicado de punta a punta.

## Demo de terminal

![Demo de terminal: egreso de caja con confirmación por credencial](docs/demo/demo.gif)

La misma idea en la terminal: el modelo propone, pero no escribe ni pone montos; la persona decide. Una frase llega a la `ConfirmationCard` con el monto calculado por el servidor MCP, un supervisor confirma con su credencial (step-up, que viaja de la pantalla al servidor sin pasar por el modelo) y recién ahí se escribe en el ERP. Cada garantía del cierre se verifica en runtime. Corre offline con un LLM guionado: `npm run demo`.

## Demo web

`apps/web` es la superficie de referencia de los diez componentes de `contracts/genui`: una app Next.js que dibuja cualquier sobre validado y deja recorrer el flujo proponer/confirmar en un navegador. Para correrla en local:

```bash
npm install
npm run web:dev     # http://localhost:3000
```

Qué muestra:

- El parte del día: al abrir la sesión, el servidor corre solo la lectura `alertas_del_dia` (una revisión automática, sin modelo y sin que nadie escriba) y la mesa ya trae los avisos agrupados por prioridad. Cada uno ofrece qué hacer (preparar el pago, la orden de compra o el cambio de precio, o abrir el detalle) y, al tocarlo, termina en el comprobante de siempre, que confirma una persona. Los avisos y los argumentos recomendados los calcula el servidor con reglas fijas.
- Los especialistas: la mesa lista los diez (tesorería, caja, cobranzas, pagos, facturación, compras, stock, precios, ventas y gestión) con el estado de cada uno. Justo después del parte, el servidor corre solo la ronda de tesorería; los otros nueve esperan a que la persona los abra (o toque "Revisar todos", que corre en serie los que faltan). Cada ronda es de solo lectura, con topes de gasto y de pasos y memoria propia por sesión, y la mesa muestra su recomendación con el componente `Recommendation`: consejo, motivo, evidencia con origen y fecha y la acción que ofrece (tesorería suma además la inflación como evidencia). Una ronda no cuenta como mensaje de la persona y todos sus eventos de traza llevan `iniciada_por: "servidor"`. "Aceptar" manda solo el `recomendacion_id` con el rol que se elige en la tarjeta: el servidor verifica el permiso de ese rol y, si lo tiene, prepara la operación por el camino de siempre (o abre la lectura); si no, avisa y la tarjeta sigue ahí. "Descartar" la retira y queda anotado. "Revisar de nuevo" corre otra ronda de ese especialista y, tras un descarte, la situación descartada no se repite y la pantalla lo dice. "Lo que recuerda el especialista" muestra su memoria (situación, fecha y desenlace; preferencias) y permite borrarla, especialista por especialista. En la demo el modelo es un guion: el texto del consejo está escrito de antemano y las cifras, su fuente y su fecha las calcula el servidor. Con la semilla del ERP la primera recomendación de tesorería es `pagos_sin_cobertura`, así que "Aceptar" con un rol con permiso muestra la tarjeta de confirmación de una transferencia interna por el faltante que calcula el servidor; compras ofrece una orden de compra, que pide supervisor o gerente. Los demás especialistas abren una lectura.
- Un chat con el agente y una mesa de componentes, donde aparecen el comprobante y los demás componentes.
- Una cinta de auditoría con la traza del servidor de la sesión, con el JSON desplegable de cada evento.
- Cuatro recorridos guiados: un egreso de caja que pide supervisor, una credencial incorrecta (el comprobante sigue abierto y el reintento funciona), un reintento idempotente (la misma confirmación enviada dos veces escribe una sola vez) y los indicadores del día.
- Las garantías, verificadas en el servidor para cada sesión: el modelo no escribió nada, nunca recibió un token ni una credencial, la traza no contiene ninguno de los dos y cuántas escrituras se confirmaron.
- Un catálogo de los diez componentes en `/componentes`. Nueve salen de correr frases del catálogo y `Recommendation` sale de la ronda del especialista de tesorería (con el modelo guionado, sin red), y así está rotulada.

El modo demo usa el ERP sintético y un LLM guionado, así que no necesita red ni claves. Existe un modo con LLM real solo en local, con opt-in explícito (`AGENTIC_WEB_MODO_REAL=1` más las variables `LLM_*` de `.env.example`); en cualquier despliegue de Vercel queda deshabilitado, sin importar las variables. Lo mismo vale para la ronda del especialista: en la demo corre con el modelo guionado y solo en local, con ese opt-in, puede correr con un modelo real (en ese caso se lanza aparte para no demorar la primera pantalla). La memoria y las recomendaciones del especialista viven en memoria del proceso y dentro de cada sesión de demo: un visitante no ve ni borra las de otro, y se pierden cuando la sesión vence o se reinicia.

Para deployarla en Vercel: creá un proyecto desde este repositorio con **Root Directory** `apps/web` y dejá activada la opción "Include source files outside of the Root Directory in the Build Step" (viene activada por defecto). `apps/web/vercel.json` define la instalación (desde la raíz del repositorio, por los workspaces de npm) y el build con webpack. No hace falta ninguna variable de entorno. Las respuestas llevan una Content-Security-Policy estricta (nonce por pedido, sin `unsafe-eval` en producción) y las cabeceras de seguridad habituales, y la creación de sesiones tiene un límite por IP. Todavía no hay una URL pública de la demo.

Límite conocido: las sesiones viven en la memoria de una instancia. Con varias instancias una confirmación puede caer en otra y la sesión se reinicia; es la misma brecha que el pendiente sobre persistir el `ProposalStore`.

## Por qué existe

Un agente que lee tu ERP es fácil; uno en el que se pueda confiar para mover dinero, no. Los principios de [ADR-001](docs/adr/ADR-001-principios.md) lo resuelven con mecanismos y pruebas, no con confianza en el modelo: las escrituras se parten en `preparar_*` y `confirmar_*` y solo la persona confirma, los montos los pone el servidor, el modelo nunca ve el token ni la credencial de confirmación, y toda corrida termina en una directiva final. Con [ADR-002](docs/adr/ADR-002-un-orquestador.md), la cobertura de un ERP completo sale de un orquestador con agentes de dominio acotados, no de un enjambre que se delega trabajo entre sí.

*English summary:* a TypeScript framework to add an agent layer on top of any ERP exposed through MCP. One orchestrator with scoped agents (at most 15 tools each, never a swarm), a hybrid rules+LLM router, and a hard propose/confirm split: the model only calls `preparar_*` tools, the server computes every amount, confirmation tokens and supervisor credentials never reach the model, and every run ends in `render_ui`, `clarify` or `report_error`. Supervisor step-up (credential and reason) travels from the screen to the server, never through the model. Ships with a synthetic ERP with ten area agents (sales, stock, purchases, cash, invoicing, collections, supplier payments, treasury, pricing and a daily close), a terminal demo (`npm run demo`, offline, scripted LLM), a golden eval set (73 phrases) that runs offline with a scripted LLM and can also run against a real model with a spend cap, and security tests. Status: v0.5.0, MIT. The core can run read-only autonomous rounds; the web demo triggers one (the treasury specialist's). Docs are in Spanish.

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

Los principios completos están en [ADR-001](docs/adr/ADR-001-principios.md). La persistencia de sesiones está en [ADR-003](docs/adr/ADR-003-persistencia-de-sesiones.md). La elicitation de MCP para el motivo de un step-up (experimental; el cliente la activa con `alPedirDatos` en `ClienteMcp`) está en [ADR-004](docs/adr/ADR-004-elicitation-del-motivo.md). El plan de especialistas que asesoran con evidencia y recuerdan entre días está en [ADR-005](docs/adr/ADR-005-especialistas.md); están construidos su memoria, su almacén, las rondas, el componente `Recommendation`, la definición de un especialista en el núcleo, los diez especialistas del ERP de ejemplo y su vista en la demo web; hay también evals de rondas y una prueba de seguridad del flujo completo; falta el respaldo del INDEC.

El patrón explicado de punta a punta, con diagrama y código real: [Patrón proponer/confirmar](docs/patron-proponer-confirmar.md) (también en inglés: [Propose/confirm pattern](docs/propose-confirm-pattern.md)). Cómo se combina con LangGraph: [LangGraph y proponer/confirmar](docs/comparacion-langgraph.md) (en inglés: [LangGraph and propose/confirm](docs/langgraph-comparison.md)).

## Dónde encaja en el ciclo agéntico

Ubicado en el ciclo que describen [IBM](https://www.ibm.com/mx-es/think/topics/agentic-ai) y [Google Cloud](https://cloud.google.com/discover/what-is-agentic-ai?hl=es-419), el núcleo cubre percepción, razonamiento, acción y orquestación; la acción llega solo hasta proponer y el aprendizaje se limita a reglas explícitas sobre una memoria cerrada.

| Etapa | Componentes |
|---|---|
| Percibir | `Router` (reglas en español y, si no alcanzan, clasificación por el modelo), `Permisos` por rol, contexto de sesión que inyecta `Herramientas` |
| Razonar y planificar | El `AgentRunner` de cada agente de dominio (bucle acotado de 6 pasos), con el plan de dominios que arma el `Router` |
| Actuar | Lecturas y tools `preparar_*` del agente; el `Compositor` arma la pantalla y la persona confirma. Solo el `Confirmador` llama a `confirmar_*`. En una ronda autónoma (ver abajo), solo las lecturas |
| Aprender o adaptarse | No se ajusta ningún modelo. Lo que cambia entre días son reglas explícitas sobre una memoria cerrada: `MemoriaEspecialista` guarda, por `(tenant, especialista)`, las últimas recomendaciones con su desenlace (identificadores, sin texto libre ni montos) y unas preferencias de un conjunto fijo, y el despliegue decide con ellas (por ejemplo, no repetir una situación que la persona rechazó hace poco). `MemoriaIntencion` y `MemoriaSesion` siguen siendo solo para retomar el hilo dentro de una sesión. Los especialistas del ERP de ejemplo lo usan (ver [Especialistas por área](#especialistas-por-área)) |
| Orquestar | `Orquestador`: corre los agentes del plan en orden fijo; las trazas (`Trace`) dejan cada paso auditable |

El núcleo no ajusta ningún modelo ni reescribe instrucciones, y es una decisión: en un ERP pesan más la previsibilidad y la auditoría que la autonomía. Lo que sí hace es recordar resultados y aplicar reglas explícitas sobre esa memoria (ver [Memoria del especialista](#memoria-del-especialista)). IBM define la IA agéntica como un sistema que logra un objetivo "bajo poca supervisión"; acá la supervisión es obligatoria en toda escritura. Lo único que el núcleo puede hacer sin una persona es una ronda de solo lectura (`Sesion.correrRonda`, ver [Rondas autónomas](#rondas-autónomas)): su resultado es un aviso o una recomendación, nunca una acción.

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

El mismo armado, de izquierda a derecha y con los caminos que el diagrama anterior no muestra: la confirmación va aparte (línea gruesa), las rondas autónomas entran directo al agente sin pasar por el enrutador, y todo deja trazas. Los colores son los del sitio: verde, la persona; ámbar con borde discontinuo, lo que redacta el modelo; azul, lo que calcula y guarda el servidor.

```mermaid
flowchart LR
    PE["Persona y pantalla<br/>escribe, acepta o confirma"]
    OR["Orquestador<br/>un solo punto de entrada"]
    EN["Enrutador<br/>reglas y modelo"]
    AG["Agente de área<br/>modelo, hasta 15 herramientas"]
    HE["Herramientas<br/>lecturas y preparar_*"]
    MC["Servidor MCP del ERP<br/>fuente de verdad: calcula y guarda"]
    CO["Compositor<br/>valida contra el catálogo cerrado; cifras del servidor"]
    CF["Confirmador<br/>verifica token y vigencia"]
    RO["Ronda<br/>la inicia el servidor, solo lectura"]
    ME["Memoria del especialista<br/>qué se aceptó o descartó"]
    TR["Trazas de auditoría<br/>con los secretos tachados, exportables a OpenTelemetry"]
    PE --> OR --> EN --> AG --> HE --> MC
    AG --> CO --> PE
    PE ==>|"confirmar_*: el token no pasa por el modelo"| CF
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

## Agentes por área

Cada área (ventas, stock, compras, caja, facturación, cobranzas, pagos a proveedores, tesorería, precios y listas, gestión del día) es un agente con su propia carpeta, su playbook en Markdown y su página con frases de ejemplo que los evals verifican. Ver [docs/agentes](docs/agentes/README.md), que incluye cómo sumar un área.

## Estructura

```
packages/
  core/          router, AgentRunner, ProposalStore, Compositor, Confirmador, Orquestador, memoria, permisos, trazas
  llm/           interfaz, ScriptedProvider, presupuesto de gasto, adaptador de ejemplo (variables de entorno)
  mcp-contract/  tipos, JSON Schema, verificación de conformidad, kit de servidor (token, idempotencia, credencial) y CONTRACT.md
  mcp-client/    cliente MCP (stdio, HTTP, en memoria) y cliente compuesto
  indicadores/   servidor MCP de solo lectura con indicadores externos (inflación del Banco Central); por defecto responde con un valor fijo y no usa la red. Lo usa el especialista de tesorería para la inflación (en la demo, con el valor fijo)
contracts/genui/ componentes genéricos versionados (JSON Schema)
apps/web/        superficie web de referencia (Next.js): renderer de GenUI, servidor de la demo, cinta de auditoría, pruebas e2e
examples/erp-sintetico/  ERP determinista (ventas, stock, compras, caja, facturación, cobranzas, pagos a proveedores, tesorería, precios y listas, gestión del día) + reglas del router
  src/agentes/<área>/    un agente por carpeta: agente.ts y playbook.md (el prompt)
examples/langgraph/      un grafo de LangGraph.js como agente, con la confirmación por el Confirmador
evals/           73 frases doradas, 36 casos de rondas del especialista, runner y reporte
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
npm run eval         # 73 frases y 36 casos de rondas del especialista con ScriptedProvider, sin red ni claves
npm run ejemplo:servidor   # el ERP sintético como servidor MCP por stdio
npm run ejemplo:indicadores  # consulta la inflación por MCP con el valor fijo, sin red
npm run web:dev      # la demo web en http://localhost:3000
npm run web:build    # build de producción de la demo web
npm run e2e          # pruebas de navegador de la demo web (necesita Chromium, ver abajo)
```

Para correr contra un modelo real, copiá `.env.example` a `.env`, completá `LLM_BASE_URL`, `LLM_API_KEY` y `LLM_MODEL` (cualquier endpoint compatible con `/chat/completions`) y ejecutá `npm run eval -- --proveedor=openai`. El proveedor respeta un tope de gasto (`LLM_LIMITE_USD`). No hay claves en el repositorio.

Con un modelo real la corrida solo informa; para que falle se le suman umbrales (los flags van después de `--`):

```bash
npm run eval:real -- --umbral=0.9 --umbral-tools=0.9 --costo-max-usd=0.5 --latencia-max-ms=20000
```

- `--umbral=<0..1>`: fracción mínima de frases correctas. `--umbral-tools` y `--umbral-componente` hacen lo mismo sobre las columnas de tools y de componente.
- `--costo-max-usd=<n>`: falla si el costo medido lo supera, o si no se puede calcular (modelo sin precio configurado).
- `--latencia-max-ms=<n>`: falla si el p95 por frase lo supera. El reporte también da la mediana y el máximo.
- `--trayectoria=estricta|superconjunto`: cómo se comparan las tools. `estricta` exige la misma lista en el mismo orden; `superconjunto` (por defecto) solo exige que las esperadas estén entre las usadas.

Si un umbral no se cumple el proceso sale con código 1 e imprime cuál, con el valor medido y el exigido. Un flag inválido sale con código 2. Offline el 100 % es obligatorio siempre y estos flags se ignoran. En CI solo corre el modo guionado: las corridas reales necesitan claves y cuestan plata, así que se hacen a mano.

#### Reintentos y tiempos de espera

| Llamada | ¿Se reintenta? | Notas |
|---|---|---|
| LLM: error de red, tiempo agotado, HTTP 408, 429, 5xx | Sí | `ProveedorConReintentos`: 3 intentos en total, 500 ms de espera inicial, factor 2, tope de 8 s, con jitter. El resto de los 4xx y el presupuesto agotado nunca se reintentan. |
| LLM: la persona cancela la corrida | No | La señal de aborto llega a la llamada HTTP (`LLM_CANCELADO`). |
| Tool de lectura (ni `preparar_*` ni `confirmar_*`) | Sí | Excepción del transporte o tiempo agotado; 2 intentos en total (`intentosLectura`). Un resultado de error del servidor (`ok: false`) no es una excepción y no se reintenta. |
| `preparar_*` | Solo si la tool declara `idempotency_key` | El reintento manda la misma clave y el mismo `id_intencion` (`intentosPreparar`, 2 por defecto). |
| `confirmar_*` | Nunca solo | Decide la persona; tocar confirmar de nuevo con la misma clave es seguro. |

Cada llamada a una tool tiene un tiempo máximo (`timeoutToolMs`, 30 000 ms por defecto; `0` o `Infinity` lo desactiva), y `ClienteMcp` acepta `timeoutLlamadaMs` para la request del SDK. Cada llamada a una tool que se reintentó deja un evento `tool_reintento` en la traza. El presupuesto va por fuera para que el tope se verifique una vez por llamada lógica: `new ProveedorConPresupuesto(new ProveedorConReintentos(proveedor), uso)`.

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

1. Exponé tu ERP como servidor MCP que cumpla [`CONTRACT.md`](packages/mcp-contract/CONTRACT.md) y comprobalo con `verificarConformidad(tools)` (`Herramientas.desde` la corre al conectar y rechaza al servidor que no la pasa).
2. Definí tus agentes con `definirAgente` (prompt en español, ≤15 tools, sin `confirmar_*`).
3. Escribí las reglas del router para tu vocabulario.
4. Armá el `Orquestador` como en `examples/erp-sintetico/src/despliegue.ts`.
5. Sumá evals con tus frases reales.

## Persistencia de sesiones

Con `almacenSesiones`, cada `Sesion` guarda una foto JSON después de cada mensaje y otro proceso o instancia puede retomarla. La foto guarda el token de confirmación solo como hash SHA-256: quien lea el almacén no obtiene un token utilizable, y la persona confirma con el token que la pantalla ya recibió. Al retomar tiene que coincidir la identidad (`tenant`, `usuario`); el rol puede cambiar. Una aclaración en curso no se guarda: la persona vuelve a pedir. Ver [ADR-003](docs/adr/ADR-003-persistencia-de-sesiones.md).

```ts
const almacen = new AlmacenSesionesArchivo('./sesiones'); // un solo nodo; con varias instancias, implementá AlmacenSesiones sobre tu base o caché
const orq = new Orquestador({ router, agentes, llm, herramientas, almacenSesiones: almacen });

const sesion = orq.crearSesion(contexto);
await sesion.texto('registrá un egreso de caja de 85 por limpieza'); // acá se guarda la foto

// más tarde, en otro proceso:
const retomada = await orq.retomar(sesionId, contexto); // undefined si no hay foto
await retomada?.manejar(accionConfirmar); // confirma con el token que mandó la pantalla
```

La limpieza de fotos viejas o vencidas es del adaptador (ayuda `sinPropuestasVigentes`).

## Memoria del especialista

El núcleo incluye `MemoriaEspecialista`, la memoria persistente que va a necesitar un especialista por área ([ADR-005](docs/adr/ADR-005-especialistas.md), decisiones 6 y 7), y el puerto `AlmacenEspecialistas` que la guarda por `(tenant, especialista)`. Los diez especialistas la usan (ver [Especialistas por área](#especialistas-por-área)) mediante el gancho `alRecomendacion` del `Orquestador`; el núcleo en sí no la conecta a ningún agente.

- Guarda las últimas 50 recomendaciones emitidas (`MAX_RECOMENDACIONES_RECORDADAS`): id, código de situación, tool sugerida, fecha y desenlace (`pendiente`, `aceptada`, `rechazada`, `ignorada` o `vencida`), más preferencias tomadas de un conjunto cerrado de claves y valores que declara quien arma la memoria.
- Todo valor es un identificador sin espacios ni signos (la misma idea que la memoria de sesión): nada de texto libre, montos, motivos, usuarios ni tokens, y no guarda `source_id`. Al restaurar una foto manipulada se descarta lo que no encaja.
- Aprender acá es explícito y acotado: reglas sobre la memoria (por ejemplo `rechazadaReciente(situacion, hoy, dias)`, donde la fecha de hoy es un parámetro) y un resumen saneado en `texto()`. No se ajusta ningún modelo.
- `AlmacenEspecialistasMemoria` (copias) y `AlmacenEspecialistasArchivo` (un JSON por clave, escritura atómica, modo 0600, ids validados) son referencias para un solo nodo. Al cargar se rechaza una versión desconocida o una foto cuya identidad no coincide con la clave pedida; un archivo corrupto lanza error.

```ts
const memoria = new MemoriaEspecialista('empresa1', 'tesoreria', { detalle: ['breve', 'completo'] });
memoria.registrar({ id: 'rec_0001', situacion: 'caja_baja', tool: 'preparar_transferencia_interna', fecha: '2026-12-01', desenlace: 'pendiente' });
memoria.anotarDesenlace('rec_0001', 'rechazada');

const almacen = new AlmacenEspecialistasArchivo('./especialistas');
await almacen.guardar('empresa1', 'tesoreria', memoria.exportar());

// más tarde: restaurar y consultar la regla (las fechas llegan por parámetro, no del reloj)
const otra = MemoriaEspecialista.restaurar(await almacen.cargar('empresa1', 'tesoreria'), { detalle: ['breve', 'completo'] });
otra.rechazadaReciente('caja_baja', '2026-12-09', 14); // true
```

Ejecutable: `npm run ejemplo:memoria` (código en [`examples/erp-sintetico/src/memoria-especialista.ts`](examples/erp-sintetico/src/memoria-especialista.ts), notas en [`docs/ejemplos/memoria-especialista.md`](docs/ejemplos/memoria-especialista.md)).

## Modo directo

Una superficie que declara el protocolo 1.1 puede mandar `user.input` con `comando: { tool, args }` en vez de texto (un botón, un atajo, o el degradado cuando no hay modelo). El `Orquestador` ejecuta esa tool por `Herramientas` sin pasar por el LLM, con los mismos permisos, el mismo contexto inyectado y la misma idempotencia. `confirmar_*` se rechaza siempre (solo lo hace el `Confirmador` ante la persona) y un `preparar_*` por comando pasa por el camino de siempre: `ProposalStore` y `ConfirmationCard` hidratada, sin ejecutar nada. El resultado de una lectura se muestra con el componente que registre el integrador para esa tool (`componentesPorTool`) o, si no hay, `DetailCard` para un objeto y `DataTable` para una lista.

## Componente Recommendation

`Recommendation` (v1) es el décimo componente del catálogo cerrado: el consejo de un especialista de área con su evidencia al lado (diseño en [ADR-005](docs/adr/ADR-005-especialistas.md)). Estado actual: el componente existe en el contrato, el núcleo y la pantalla web, y lo emiten los especialistas del ERP de ejemplo (ver [Especialistas por área](#especialistas-por-área)). Lo que ya está:

- **Texto y números separados.** `consejo` y `motivo` son texto del modelo y no pueden llevar ningún dígito (más estricto que la heurística de importes, que deja pasar porcentajes y números chicos): el `Compositor` descarta el campo que tenga uno y el schema también lo rechaza. Si `consejo` queda vacío, la recomendación no se muestra a medias: se rechaza y el modelo tiene el reintento de siempre. Toda cifra va en `evidencia`, hidratada desde una lectura con la forma `{ recomendaciones: [...] }` (ver [`CONTRACT.md`](packages/mcp-contract/CONTRACT.md)), cada valor con su origen y su fecha. El modelo solo elige cuál recomendación mostrar, con `recomendacion_id`; lo demás que escriba en campos del servidor se descarta.
- **Lifecycle propio.** Queda hasta que la persona la descarta o actúa (`dismiss_on: ["action_done"]`); no se cierra por tiempo ni con la frase siguiente.
- **Acciones cerradas, ninguna confirma.** `descartar` retira la tarjeta; `aceptar` solo existe si la recomendación ofrece una acción. La pantalla nunca recibe `tool` ni `args`: en el `ui.action` devuelve solo `recomendacion_id`. El servidor resuelve la acción por id (ver [Especialistas por área](#especialistas-por-área)).

## Rondas autónomas

`Sesion.correrRonda(dominio, opciones)` corre un agente de dominio sin nadie del otro lado y sin pasar por el router. El núcleo puede correr rondas; no hay planificador (cuándo corre una ronda lo decide quien despliega, ver [ADR-005](docs/adr/ADR-005-especialistas.md)). Hoy la única que dispara algo es la demo web, que corre la de tesorería al abrir la sesión y la de cualquier especialista cuando la persona lo pide ("Revisar", "Revisar de nuevo" o "Revisar todos"). Qué puede y qué no puede hacer una ronda:

- **Solo lectura, impuesta por el núcleo y no por el prompt.** Al modelo no se le entrega la declaración de ningún `preparar_*`, aunque el agente los tenga; si igual llama a uno queda bloqueado (`tool_bloqueada`, `motivo: "ronda_solo_lectura"`). `confirmar_*` sigue como siempre. Una ronda nunca produce `propuesta_guardada`. Tampoco puede mostrar componentes que piden una decisión (`ConfirmationCard`, `Clarification`, `FormCard`) y `clarify` no está disponible.
- **Marcada en el núcleo.** Todos los eventos de traza de la corrida, `intencion_inicio` e `intencion_fin` incluidos, llevan `iniciada_por: "servidor"`. La marca es de la corrida, no de la sesión ni de la traza: una ronda y un turno de la persona pueden intercalarse sin marcarse mal entre sí. `Sesion.manejar` y `Sesion.comando` aceptan la misma marca (`{ iniciadaPor: INICIADA_POR_SERVIDOR }`) para un comando que corre el servidor.
- **No es un turno de la persona.** No escribe en `MemoriaSesion` (ni la consigna ni un foco), no toca `ultimaCorrida` ni la intención en curso, no abandona ni altera las propuestas abiertas de la persona, no pisa una aclaración en curso y no guarda la foto de la sesión.
- **De a una por sesión.** `manejar`, `texto`, `comando` y `correrRonda` de una misma `Sesion` pasan por una cola, en orden de llegada (ADR-003). La excepción es `ui.dismissed`, que tiene que poder cortar una corrida en curso.
- **Topes por ronda.** `topeUsd` (costo, de la medición por intención de `intencion_fin`) y `topePasos` (llamadas al modelo), los dos obligatorios. Se verifican antes de cada llamada al modelo; al agotarse uno, la ronda termina con un aviso de error (`RONDA_TOPE_GASTO` o `RONDA_TOPE_PASOS`) y sin resultado parcial. Igual que el presupuesto global, una sola llamada puede pasarse de `topeUsd`, porque su costo se conoce después; si el proveedor no informa costo, solo puede actuar el tope de pasos. El presupuesto global del proveedor (`ProveedorConPresupuesto`) sigue aplicando encima.
- **Termina siempre en una directiva final** (ADR-001). El resultado distingue tres desenlaces: `resultado` (hay algo para mostrar: un sobre validado), `sin_novedades` (el agente cerró con `report_error` y el código `SIN_NOVEDADES`, que solo vale dentro de una ronda; sin sobres) y `error` (un único aviso de error).
- **El rol decide las tools.** La ronda corre con el rol de la `Sesion`; conviene uno de solo lectura.

```ts
const sesion = d.orquestador.crearSesion(contextoDe('lectura'));
const r = await sesion.correrRonda('tesoreria', {
  consigna: 'Revisá la posición de tesorería y avisá si hay algo que valga la pena mirar.', // la escribe el despliegue, no una persona
  contexto: resumenYaSaneado, // opcional; el núcleo lo pasa tal cual y no lo escribe en la traza
  topeUsd: 0.5,
  topePasos: 4,
});
// r: { estado: 'resultado' | 'sin_novedades' | 'error', dominio, intentId, traceId, sobres, codigo?, gastoUsd: number | null, pasos }
```

Ejemplo ejecutable con el modelo guionado: `npm run ejemplo:ronda` ([`docs/ejemplos/ronda.md`](docs/ejemplos/ronda.md)). Código: [`packages/core/src/ronda.ts`](packages/core/src/ronda.ts) y `Sesion.correrRonda` en [`Orquestador.ts`](packages/core/src/Orquestador.ts).

### Plantillas de ronda

Cuando una ronda necesita pasarle algo variable al especialista, usa siempre el mismo prompt: una `PlantillaRonda` fija con variables con nombre (`{{memoria}}`), definida una vez con `definirPlantillaRonda`, inmutable, con un `id` y una `version` entera, y sin dependencias. Cada variable declara su descripción, si es obligatoria (o una opcional con valor por defecto) y su largo máximo. Definirla falla si un marcador no está declarado, una variable declarada no se usa o un nombre está mal formado; `completar` falla con un `ErrorPlantillaRonda` tipado (falta, no declarada, no es texto, muy larga). La sustitución es de una sola pasada y cada valor va entre `«` y `»`, con esos delimitadores, los corchetes y los caracteres de control neutralizados dentro del valor: un valor es dato y no puede pasar por instrucciones de la plantilla. Las variables son para contexto cualitativo y memoria; las cifras de negocio siguen llegando del servidor por herramientas.

```ts
await sesion.correrRonda('tesoreria', { plantilla: PLANTILLA_RONDA_TESORERIA, variables: { memoria: memoria.texto(), situaciones_permitidas: 'pesos_sin_uso', foco: 'los depósitos' }, topeUsd: 0.25, topePasos: 5 });
```

`plantilla`/`variables` y `consigna`/`contexto` son excluyentes. La traza lleva `plantilla_id`, `plantilla_version` y los nombres de las variables, nunca sus valores. Ejecutable: `npm run ejemplo:plantilla`. Diseño en [ADR-005](docs/adr/ADR-005-especialistas.md), decisión 15.

## Especialistas por área

Estado, dicho literalmente: el ERP de ejemplo tiene diez especialistas, uno por área, que asesoran con evidencia y recuerdan desenlaces. **Ya se ven en la demo web** (`npm run web:dev`), con el modelo guionado; con un modelo real solo en local y con el opt-in explícito de la demo. Sigue sin haber planificador, las consignas de los otros nueve copian la de tesorería, y nada de esto se midió contra un modelo real. También se ve tesorería corriendo `npm run ejemplo:especialista` y todos en las pruebas. Detalle en [`docs/ejemplos/especialista.md`](docs/ejemplos/especialista.md), en la sección "Especialista" de cada [`docs/agentes/<área>.md`](docs/agentes/README.md) y en [ADR-005](docs/adr/ADR-005-especialistas.md).

| Área (`nombre`) | Qué detecta | Qué pasa al aceptar |
|---|---|---|
| Tesorería (`tesoreria`) | La cuenta de pagos no cubre los vencimientos de la semana; un depósito que el banco acreditó con otro importe, o que no acreditó; pesos sin uso | Prepara una transferencia entre tus cuentas por el faltante (la persona confirma); los depósitos abren una lectura; los pesos sin uso solo aconsejan |
| Caja (`caja`) | Un arqueo cuya diferencia entre lo contado y lo esperado llega a 10,00 USD | Abre los movimientos de caja de ese día |
| Cobranzas (`cobranzas`) | Un cliente por encima de su límite de crédito; facturas vencidas hace más de 60 días | Abre el estado de cuenta del cliente |
| Pagos (`pagos`) | Una factura de proveedor cargada dos veces; una factura de proveedor vencida | Abre una lectura (estado de cuenta del proveedor o cuentas a pagar); nunca prepara un pago |
| Facturación (`facturacion`) | Una factura emitida, vencida y sin ningún cobro aplicado | Abre el detalle de la factura |
| Compras (`compras`) | Un artículo bajo su mínimo sin orden de compra pendiente; una orden pendiente que pasó el plazo de entrega de su proveedor | Prepara una orden de compra (la persona confirma); la orden demorada abre las órdenes pendientes |
| Stock (`stock`) | Un artículo sin existencia; un artículo con menos de 3 días de cobertura | Abre la ficha del artículo |
| Precios (`precios`) | Un precio de lista por debajo del costo; un margen por debajo del mínimo | Abre el historial de precios de ese artículo en esa lista |
| Ventas (`ventas`) | Un día cuyas ventas cayeron por debajo del 60 % de la mediana de ese día de la semana | Abre el resumen de ventas de ese día |
| Gestión (`gestion`) | No tiene datos propios: prioriza las tres alertas más importantes del día, de las otras áreas | Abre la lectura de esa alerta; nunca prepara nada |

Solo tesorería y compras pueden terminar escribiendo, y solo cuando la persona confirma la `ConfirmationCard`; los otros ocho abren una lectura y anotan la aceptación en su memoria.

### El ejemplo de tesorería

- El servidor calcula las situaciones (`sugerir_recomendaciones_tesoreria`); antes de gastar una llamada al modelo, el despliegue las consulta y descarta las que la memoria marca como rechazadas hace poco. Si no queda ninguna, no hay ronda con modelo.
- En la ronda (rol de solo lectura, topes de gasto y de pasos) el modelo elige una situación permitida y la muestra con `Recommendation`. `consejo` y `motivo` no llevan dígitos; la evidencia (valor, origen y fecha) la arma el servidor, también a partir de otras lecturas de la misma corrida que el modelo nombra por `source_id` (por ejemplo la inflación); un id ajeno se descarta y queda en la traza.
- La recomendación queda en la memoria como pendiente. Al tocar "Aceptar", la pantalla manda solo `recomendacion_id`: el servidor resuelve el destino (un `preparar_*` o una lectura, nunca un `confirmar_*`), verifica el permiso del rol de quien acepta y prepara la operación como si la hubiera pedido esa persona; la confirmación sigue siendo un toque sobre la `ConfirmationCard`. "Descartar" anota un rechazo.
- El destino vive en un registro del `Orquestador` por tenant, con su propia vigencia (24 horas por defecto, independiente de los 15 minutos de las propuestas) y fuera de la foto de la sesión.

Ejecutable: `npm run ejemplo:especialista`.

### En la demo web

- La mesa lista los diez especialistas con su estado. Al abrir la sesión corre solo la ronda de tesorería; al abrir otro corre la suya, de a una por sesión, y "Revisar todos" corre en serie las que faltan.
- Rutas, por especialista (`nombre` es uno de los diez; cualquier otro da 404): `GET /api/sesion/[id]/especialista/[nombre]` devuelve su estado y lo que recuerda, `POST /api/sesion/[id]/especialista/[nombre]/ronda` corre su ronda y `DELETE /api/sesion/[id]/especialista/[nombre]/memoria` borra lo que recuerda. "Aceptar" y "Descartar" van por el mismo `/mensaje` de siempre, con solo el `recomendacion_id`.
- Cada sesión de demo tiene su propio despliegue (su ERP, su memoria y su registro de recomendaciones), así que nada se comparte entre visitantes, y lo que recuerda un especialista no llega a otro.

### Definir un especialista

Lo que distingue a un especialista de otro es su definición; la detección, la memoria y la ronda con topes y rol de solo lectura son comunes. `definirEspecialista` (en `@agentic-erp/core`) valida el nombre y arma la definición, con su tool `sugerir_recomendaciones_<nombre>`, su plantilla de ronda `ronda_<nombre>` y su usuario `especialista_<nombre>`; `crearCatalogoEspecialistas` congela la lista y rechaza nombres repetidos, y `obtenerEspecialista` busca uno.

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

La definición no alcanza: el ERP tiene además que exponer la tool de lectura `sugerir_recomendaciones_garantias` (ahí el servidor calcula las situaciones y su evidencia) y el agente del área tiene que incluirla y declarar el componente `Recommendation`. Los diez del ejemplo están en [`examples/erp-sintetico/src/catalogo-especialistas.ts`](examples/erp-sintetico/src/catalogo-especialistas.ts); `correrRondaEspecialista(nombre, despliegue, opciones)` corre la ronda de cualquiera de ellos (ver [`docs/ejemplos/especialista.md`](docs/ejemplos/especialista.md)).

## Step-up

Una propuesta puede exigir más que el toque de la persona: `motivo` (texto obligatorio), `supervisor` (usuario y credencial de otra persona con rol superior) o `supervisor_y_motivo`. La `ConfirmationCard` declara qué pide (`step_up`), la credencial y el motivo viajan de la pantalla al servidor dentro de `confirmar_*` (`autorizacion`) y la credencial de confirmación no entra al modelo ni a las trazas. `@agentic-erp/mcp-contract` incluye una verificación de credenciales de referencia (scrypt) para el servidor. Ver [`CONTRACT.md`](packages/mcp-contract/CONTRACT.md).

## Auditoría

Cada intención deja una traza JSONL (`Trace`): router, agente, tools, propuestas y confirmación, con los secretos redactados. La demo imprime cuántos eventos registró y verifica que ni el token ni la credencial de confirmación aparezcan en ella. Extracto de una corrida de `npm run ejemplo:auditoria` (recortado a 5 de los 11 eventos; sus relojes son fijos, así que acá `duracion_ms` no es un tiempo real):

```jsonl
{"ts":"2026-12-06T12:00:00.005Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"tool_llamada","agente":"caja","tool":"preparar_movimiento_caja","args":{"tipo":"egreso","concepto":"Limpieza","importe":"85"}}
{"ts":"2026-12-06T12:00:00.006Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"propuesta_guardada","agente":"caja","tool":"preparar_movimiento_caja","proposal_id":"prop_0001","duracion_ms":7}
{"ts":"2026-12-06T12:00:00.009Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"intencion_fin","resultado":"ok","duracion_ms":63,"llamadas_modelo":2,"entrada_tok":0,"salida_tok":0,"costo_usd":null,"tools":1}
{"ts":"2026-12-06T12:00:00.010Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"confirmacion_enviada","proposal_id":"prop_0001","tool":"confirmar_movimiento_caja","step_up":"supervisor","con_autorizacion":true}
{"ts":"2026-12-06T12:00:00.011Z","trace_id":"tr_aud01","intent_id":"int_aud01","evento":"confirmacion_aplicada","proposal_id":"prop_0001","tool":"confirmar_movimiento_caja","idempotente":false,"duracion_ms":7}
```

Tres trazas completas (camino feliz, credencial incorrecta y reintento) en [`docs/ejemplos/auditoria.md`](docs/ejemplos/auditoria.md); se regeneran con `npm run ejemplo:auditoria`.

### Observabilidad

Los eventos que cierran una operación llevan `duracion_ms` (entero, de un reloj monótono inyectable: `ahoraMs` en las opciones del `Orquestador`). `llm_respuesta` y `router` suman el uso del modelo cuando el proveedor lo informa (`modelo`, `entrada_tok`, `salida_tok`, `costo_usd`: una estimación, `null` si no hay). Cada intención termina con un evento `intencion_fin` que trae los totales.

| Grupo | Eventos | Qué miden |
|---|---|---|
| Intención | `intencion_inicio`, `router`, `intencion_fin`, `aclaracion_resuelta`, `cancelada_por_persona`, `ronda_inicio`, `ronda_fin`, `ronda_excepcion` | `router`: tiempo de la clasificación y uso del modelo. `ronda_inicio`: `dominio`, `tope_usd`, `tope_pasos`; `ronda_fin`: `estado`, `codigo`, `gasto_usd`, `pasos`. `intencion_fin`: `resultado` (`ok`, `error`, `cancelada`, `aclaracion`), `codigo`, `duracion_ms`, `llamadas_modelo`, `entrada_tok`, `salida_tok`, `costo_usd`, `tools` |
| Modelo | `llm_respuesta`, `llm_error` | `duracion_ms` de la llamada y su uso |
| Tools | `tool_llamada`, `tool_ok`, `tool_error`, `tool_reintento`, `tool_excepcion`, `tool_bloqueada`, `propuesta_guardada`, `validacion_args_omitida`, `campos_reservados_descartados` | `tool_ok`, `tool_error` y `propuesta_guardada`: `duracion_ms` con los reintentos incluidos; `tool_reintento`: `intentos` |
| Agente y pantalla | `agente_inicio`, `agente_error`, `agente_cancelado`, `directiva_final`, `validacion_fallida`, `campo_descartado`, `codigo_error_inventado` | pasos y validaciones, sin tiempos |
| Confirmación | `confirmacion_enviada`, `confirmacion_aplicada`, `confirmacion_rechazada`, `confirmacion_idempotente`, `confirmacion_sin_respuesta` | `duracion_ms` de la llamada al servidor (aplicada, rechazada por el servidor, sin respuesta) |
| Sesión | `sesion_no_guardada`, `mensaje_invalido`, `ui_descartada`, `accion_desconocida`, `comando_directo`, `comando_rechazado`, `comando_componente_incompatible` | fallos y entradas rechazadas |

Una corrida que arranca el servidor y no una persona (una ronda autónoma, o un comando con `iniciadaPor`) suma `iniciada_por: "servidor"` a cada uno de sus eventos; los de la persona no llevan el campo. `tool_bloqueada` trae un `motivo`: `confirmar_no_expuesto`, `fuera_del_dominio`, `sin_permiso_o_inexistente` o, en una ronda, `ronda_solo_lectura`.

`new Trace({ alRegistrar })` llama a una función con cada evento, ya redactado, después de guardarlo (una excepción del suscriptor se atrapa). Además, `@agentic-erp/core` trae un exportador OTLP/HTTP sin dependencias: sirve cualquier backend que reciba OTLP (un OpenTelemetry Collector o lo que ya uses). Los atributos siguen las convenciones semánticas de OpenTelemetry para GenAI (`gen_ai.*`), que todavía están en desarrollo y pueden cambiar; los propios llevan el prefijo `agentic_erp.`.

```ts
import { ExportadorOtlp, Orquestador, Trace } from '@agentic-erp/core';

const exportador = new ExportadorOtlp({ url: 'http://localhost:4318/v1/traces', servicio: 'mi-erp' });
const trace = new Trace({ alRegistrar: exportador.alRegistrar });
const orquestador = new Orquestador({ /* ... */ trace });
// Un span por intención, con spans hijos por llamada al modelo, tool, router y confirmación.
await exportador.vaciar(); // antes de apagar el proceso
```

Lo que no sale: argumentos de tools, el texto de la persona (salvo que pases `incluirTexto: true`, que suma solo el texto de la intención al span raíz), el motivo del step-up, mensajes de error y valores de resultados. Solo nombres, ids, códigos, conteos y duraciones. Un colector caído nunca rompe el flujo: `exportarOtlp` devuelve `{ ok: false, motivo }`. Los eventos de confirmación llegan después de `intencion_fin`, así que se exportan como una traza corta (mismo `trace_id`, spans sin padre). El núcleo no lee variables de entorno; si querés configurar la URL así, hacelo en tu código.

## Pruebas

- Pruebas unitarias y de integración por paquete.
- `tests/seguridad.test.ts`: el modelo nunca recibe token ni credencial de confirmación (ni el nombre del campo), los montos salen del servidor, el modelo no puede confirmar, y el token y la credencial de confirmación no quedan en las trazas.
- `apps/web`: 226 pruebas unitarias y de componentes (renderer de GenUI, servidor de la demo, límites de sesión, cabeceras de seguridad), parte de `npm run check`.
- `npm run e2e`: pruebas de navegador de la demo web con Playwright (recorridos, manejo de la credencial y del token, teclado y pantallas angostas, violaciones de CSP). Construyen y levantan la app, no son parte de `npm run check` y necesitan Chromium una vez: `npx playwright install chromium` desde `apps/web`.
- Evals dorados: 73 frases con plan del router, tools usadas y componente esperado; corren offline y son parte de `npm run check`.
- Casos de rondas del especialista: 36 casos (aparte de las 73 frases) que corren a los diez especialistas con un modelo guionado; mismo comando, misma corrida offline.
- `tests/seguridad.test.ts` también cubre el flujo del especialista de punta a punta (ronda, aceptar, confirmar): el token, la credencial de confirmación, el motivo y el destino de la recomendación no llegan al modelo.
- Plantillas de ronda: `packages/core/tests/plantillaRonda.test.ts`, más los casos de ronda, traza y seguridad en `tests/rondas.test.ts` y `tests/seguridad.test.ts` (un valor hostil llega al modelo como dato delimitado y nunca a la traza).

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

Las corridas contra modelos reales se agregan con `npm run eval:real` (umbrales arriba); el proveedor respeta el tope de gasto `LLM_LIMITE_USD`. La latencia por frase solo se informa con un modelo real: offline mide la máquina, no un modelo.

### Casos de rondas del especialista

Además de las 73 frases, `npm run eval` corre 36 casos de rondas de `evals/rondas.json` (13 de tesorería y 2 o 3 de cada uno de los otros nueve especialistas); se cuentan y se informan aparte (sección propia en `evals/reportes/ultimo.md` y `ultimo.json`, y una línea propia en el resumen). Cada caso fija la memoria inicial del especialista, el día de la ronda, el valor fijo del indicador, los ajustes a los datos del ERP cuando la semilla no dispara una situación, el guion del modelo y lo esperado. Cubren las cuatro situaciones de tesorería y las de los otros nueve especialistas (la recomendación de cada uno con su destino y el silencio tras un rechazo reciente), la inflación como evidencia adicional, una ronda sin novedades, rondas silenciadas por un rechazo reciente (y una con el rechazo ya viejo, donde la situación vuelve), una ronda donde el servidor no encuentra nada, un intento de `preparar_*` bloqueado, un dígito en el consejo corregido al reintentar y un `source_id` ajeno como evidencia adicional.

Cada caso verifica: el desenlace (recomendación, sin novedades, o ronda sin correr porque el pre-chequeo del servidor o la memoria la silenciaron, con cero llamadas al modelo); que cada valor de evidencia resuelve a una lectura de esa ronda, comparado contra lo que devolvieron los servidores; que `consejo` y `motivo` no tienen dígitos; que el destino registrado es un `preparar_*` o una lectura, nunca `confirmar_*`; que la traza de la ronda no tiene `propuesta_guardada` ni llamadas a `preparar_*` o `confirmar_*` y que todos los eventos llevan `iniciada_por: servidor`; que el gasto y los pasos están dentro de los topes; y que todos los sobres son válidos. Con el guion además verifica que ningún token llegue al modelo y que no queden pasos sin usar. Offline exige 100 %. Con un modelo real (`--proveedor=openai`) los casos también corren, sin exigir la trayectoria exacta (solo el tipo de desenlace y las garantías), y se omiten los que dependen de un guion que se equivoca a propósito; se informan sin umbral y no hay resultados publicados contra un modelo real. Para correr solo estos: `npm run eval -- --filtro=ron`.

## Pendiente

- Un planificador de rondas (ADR-005): hoy las rondas las dispara la demo web o quien despliega, sin planificador. También falta ajustar las consignas de los nueve especialistas que no son tesorería y correr cualquiera de ellos contra un modelo real.
- Más ejemplos de dominio y resultados publicados de evals contra modelos reales (el runner y sus umbrales existen; todavía no hay resultados publicados ni una corrida programada).

## Licencia

[MIT](LICENSE) (c) 2026 Leonardo Alvarez.
