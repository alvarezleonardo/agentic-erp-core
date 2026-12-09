# Patrón proponer/confirmar: agentes de IA que pueden tocar un ERP sin tocar el dinero

[English](propose-confirm-pattern.md) | **Español**

Esta página explica, con código real de `agentic-erp-core`, cómo se le da a un agente de IA acceso a un ERP (por MCP, el Model Context Protocol) sin dejar que el modelo mueva dinero ni confirme nada por su cuenta. Es el patrón que sostiene al resto del repositorio: [ADR-001](adr/ADR-001-principios.md) lo fija como principio y las pruebas lo verifican.

## El problema

Un agente con modelo de lenguaje puede leer el ERP y armar una acción, pero también puede equivocarse, inventar una cifra o ser engañado por un texto que lee (inyección de instrucciones). Si la misma herramienta que "arma" un pago también lo ejecuta, cualquiera de esos errores termina en dinero movido.

El patrón corta ese camino: **el modelo propone, el servidor calcula, la persona decide.**

## La regla

Cada escritura del ERP se expone como un par de tools:

- `preparar_X`: valida, calcula y **guarda** una propuesta del lado del servidor. No tiene efectos.
- `confirmar_X`: aplica la propuesta guardada. Exige el token de confirmación y una clave de idempotencia.

Y se cumple una sola regla de acceso:

1. **El modelo solo puede llamar a `preparar_*`** (y a las lecturas). Nunca a `confirmar_*`.
2. **Solo el `Confirmador` llama a `confirmar_*`**, y únicamente cuando la persona manda un `ui.action` explícito de confirmación desde la pantalla.

No es una instrucción en el prompt: es un mecanismo del código.

- `definirAgente` rechaza un agente que declare una tool `confirmar_*` ([`packages/core/src/agentes.ts`](../packages/core/src/agentes.ts)):

  ```ts
  const confirmar = def.tools.filter((t) => t.startsWith('confirmar_'));
  if (confirmar.length) throw new Error(`El agente ${def.nombre} no puede llamar ${confirmar.join(', ')}: las confirmaciones las hace la persona`);
  ```

- Si el modelo igual inventa una llamada a `confirmar_*`, el `AgentRunner` la bloquea y no la ejecuta ([`packages/core/src/AgentRunner.ts`](../packages/core/src/AgentRunner.ts)):

  ```ts
  // Los confirmar_* no existen para el modelo: los llama solo el orquestador tras un toque humano.
  if (esConfirmar(call.name)) return bloqueada('confirmar_no_expuesto', 'Ese tool no está disponible: las confirmaciones las hace la persona tocando el botón en pantalla.');
  ```

- En el modo directo (la superficie manda un `comando` en vez de texto), un `confirmar_*` también se rechaza siempre; un `preparar_*` por comando solo arma la propuesta ([`packages/core/src/Orquestador.ts`](../packages/core/src/Orquestador.ts)).

## Flujo

```mermaid
sequenceDiagram
    actor P as Persona
    participant S as Superficie (pantalla)
    participant O as Orquestador
    participant M as Modelo (LLM)
    participant PS as ProposalStore
    participant C as Confirmador
    participant E as Servidor MCP del ERP

    P->>S: "registrá un egreso de caja de 85 por limpieza"
    S->>O: user.input
    O->>M: contexto + tools de lectura y preparar_*
    M->>O: llamada a preparar_movimiento_caja
    O->>E: preparar_movimiento_caja
    E-->>O: proposal_id, confirmation_token, expira_en, total (calculado por el servidor)
    O->>PS: guarda la propuesta (el token queda solo acá)
    O->>M: salida sin token ni secretos
    M->>O: render_ui(ConfirmationCard, proposal_id)
    O->>S: ui.render (monto hidratado desde el servidor, no desde el modelo)
    P->>S: toca "Confirmar" (y, si se pide, credencial de supervisor y motivo)
    S->>O: ui.action "confirmar" + token + clave de idempotencia
    O->>C: confirmar(propuesta, token, autorización)
    C->>PS: verifica vigencia, token y expiración
    C->>E: confirmar_movimiento_caja
    E-->>C: confirmado (idempotente si se repite)
    C-->>S: resultado
```

El modelo participa solo hasta la `ConfirmationCard`. La flecha de confirmación sale de la pantalla.

## Garantías que existen en el código

Cada punto se verificó contra el código del repositorio; el archivo de pruebas de seguridad de punta a punta es [`tests/seguridad.test.ts`](../tests/seguridad.test.ts).

**El modelo no ve el token ni la credencial.** El `confirmation_token` vive en el `ProposalStore`; lo que se le entrega al modelo pasa por `ProposalStore.paraLlm`, que quita los secretos ([`packages/core/src/ProposalStore.ts`](../packages/core/src/ProposalStore.ts)). La credencial de un step-up viaja de la pantalla al servidor dentro de `confirmar_*` y no entra en las trazas. La conformidad del contrato además rechaza campos con nombre de secreto fuera de las tools `confirmar_*` ([`packages/mcp-contract/src/conformidad.ts`](../packages/mcp-contract/src/conformidad.ts)).

**El servidor pone los montos.** `preparar_*` devuelve `total` e importes calculados por el servidor; el `Compositor` hidrata la pantalla desde esa salida y descarta lo que el modelo escriba en esos campos o en el `speech` con cifras (ADR-001, principio 2). Al confirmar, el servidor aplica el efecto de la **propuesta guardada**, nunca datos que vengan en la confirmación ([`CONTRACT.md`](../packages/mcp-contract/CONTRACT.md), sección 4).

**Idempotencia.** `confirmar_*` recibe una `idempotency_key`. Si la superficie no manda una, el `Confirmador` la deriva de la persona, el tenant y la propuesta (`claveIdempotencia`), de modo que un doble toque no ejecuta dos veces. Repetir la confirmación con la misma clave devuelve el mismo resultado con `idempotente: true`; la misma clave con otra entrada se rechaza con `PARAMETRO_INVALIDO`. El kit `@agentic-erp/mcp-contract` incluye `consultarIdempotencia` y `registrarIdempotencia` ([`packages/mcp-contract/src/kit.ts`](../packages/mcp-contract/src/kit.ts)).

**Vencimiento.** Toda propuesta trae `expira_en`. El `Confirmador` rechaza una propuesta vencida con `PROPUESTA_EXPIRADA` y no se puede revivir: hay que preparar de nuevo. El ERP sintético la vence a los 10 minutos por defecto (`vigenciaMin`, en `examples/erp-sintetico/src/erp.ts`); es configurable.

**Token aleatorio, comparado en tiempo constante.** `emitirToken()` genera un token aleatorio con prefijo `cft_` y `tokenCoincide` lo compara en tiempo constante. Una confirmación con el token de otra propuesta se rechaza (`TOKEN_INVALIDO`).

**Una propuesta por intención y herramienta.** Al guardar una propuesta nueva de la misma intención y tool, la anterior abierta pasa a `reemplazada`; cancelar o descartar la abandona. Solo una propuesta `abierta` se puede confirmar (`PROPUESTA_NO_VIGENTE` en otro caso).

**El modelo se entera de qué pasó, sin los datos.** La confirmación sale de la pantalla y el modelo no la ve, así que la `MemoriaSesion` anota el desenlace de cada propuesta (`confirmada`, `cancelada`, `vencida`, `rechazada` o `abandonada`) y lo agrega al contexto de la intención siguiente como `Propuestas recientes: preparar_x prop_0001 confirmada.`. Solo viajan tool, id y desenlace, nunca montos, motivos, usuarios, credenciales ni tokens. Un rechazo corregible (credencial incorrecta, falta autorización, sin respuesta del servidor) no anota nada porque la propuesta sigue abierta. El prompt común le indica al agente que solo `confirmada` quedó hecha ([`packages/core/src/memoria.ts`](../packages/core/src/memoria.ts)).

**Step-up.** Una propuesta puede exigir además un `motivo`, la autorización de un `supervisor` (usuario y credencial de otra persona con rol superior) o ambos. El orquestador solo comprueba que no falte nada y pasa al servidor lo que el nivel pide; quién puede autorizar y si la credencial es correcta lo decide el servidor. Un rechazo por falta de step-up o credencial incorrecta no consume la propuesta: se puede reintentar.

**Integridad de la propuesta (ERP de ejemplo).** El ERP sintético guarda un `hashPayload` del efecto al preparar y lo recalcula al confirmar; si no coincide, rechaza con `PROPUESTA_ALTERADA`. Además solo permite confirmar a quien preparó la propuesta. Estas dos son decisiones del servidor de ejemplo, no del núcleo.

**Una ronda autónoma no abre un camino nuevo.** El núcleo puede correr un agente sin persona (`Sesion.correrRonda`; el ejemplo de tesorería lo dispara con `correrRondaTesoreria`). Esa corrida es de solo lectura por construcción: al modelo no se le entrega ningún `preparar_*` y, si igual lo llama, queda bloqueado con `tool_bloqueada` (`ronda_solo_lectura`), así que nunca hay `propuesta_guardada` ni nada para confirmar. No puede mostrar una `ConfirmationCard`. Todos sus eventos de traza llevan `iniciada_por: "servidor"`, no escribe en la memoria de la sesión ni toca las propuestas abiertas de la persona, va en la misma cola que los turnos de la persona y tiene tope de gasto y de pasos. Lo que produce es un aviso: la acción que sugiera solo existe cuando una persona la pide y recorre el camino de arriba. Detalle en el [README](../README.es.md#rondas-autónomas) y en [`docs/ejemplos/ronda.md`](ejemplos/ronda.md); pruebas en [`tests/rondas.test.ts`](../tests/rondas.test.ts) y [`tests/seguridad.test.ts`](../tests/seguridad.test.ts).

**Una recomendación aceptada tampoco abre un camino nuevo.** Una ronda puede mostrar una `Recommendation`; su acción no ejecuta nada. La pantalla manda solo `recomendacion_id`. El servidor busca el destino en un registro por tenant (guardado al emitir, con vigencia propia de 24 horas por defecto, fuera de la foto de la sesión), verifica el permiso del rol de la persona que acepta (no el de la ronda, que es de solo lectura) y prepara la operación como un comando de esa persona, sin la marca `iniciada_por: "servidor"`: queda una propuesta confirmable por el camino de siempre. El destino solo puede ser un `preparar_*` o una lectura, nunca un `confirmar_*`; una recomendación aceptada o descartada no se vuelve a accionar y un id desconocido solo avisa. Detalle en [`docs/ejemplos/especialista.md`](ejemplos/especialista.md); pruebas en [`packages/core/tests/recomendaciones.test.ts`](../packages/core/tests/recomendaciones.test.ts).

**Todo termina en una directiva final y queda auditado.** Cada corrida acaba en `render_ui`, `clarify` o `report_error`; cada paso deja una traza JSONL con secretos redactados ([`docs/ejemplos/auditoria.md`](ejemplos/auditoria.md)).

## Ejemplo mínimo

Código real del README, que corre en memoria y sin red con un LLM guionado (`ScriptedProvider`):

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

El modelo guionado solo llama a `preparar_movimiento_caja` y a `render_ui`. El agente de caja ni siquiera tiene una tool de confirmación en su lista ([`examples/erp-sintetico/src/agentes/caja/agente.ts`](../examples/erp-sintetico/src/agentes/caja/agente.ts)). La confirmación llega después, como acción de la persona, y la resuelve el `Confirmador`:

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

Para verlo corriendo de punta a punta, con credencial de supervisor y verificación de cada garantía: `npm run demo`.

## Qué no resuelve

- Es un patrón de **escritura segura**, no un sistema de permisos completo: los permisos se verifican en el orquestador y de nuevo en el servidor, que es la autoridad (ADR-001, principio 6).
- Hoy el `ProposalStore` del orquestador es en memoria; la persistencia para despliegues con varias instancias figura como pendiente en el [README](../README.es.md#pendiente).
- Agrega fricción a propósito: toda escritura requiere dos llamadas y un toque de la persona.

## Dónde seguir

- [ADR-001: Principios del núcleo](adr/ADR-001-principios.md) y [ADR-002: Un orquestador con agentes acotados](adr/ADR-002-un-orquestador.md).
- [`CONTRACT.md`](../packages/mcp-contract/CONTRACT.md): el contrato MCP que un ERP tiene que cumplir (preparar/confirmar, step-up, idempotencia).
- [`packages/core/src/Confirmador.ts`](../packages/core/src/Confirmador.ts) y [`packages/core/src/ProposalStore.ts`](../packages/core/src/ProposalStore.ts).
- [README](../README.es.md) del proyecto.
