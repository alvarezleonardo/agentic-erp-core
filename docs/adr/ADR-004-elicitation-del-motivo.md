# ADR-004: Elicitation de MCP solo para el motivo de un step-up

- Estado: experimental
- Relacionada con: ADR-001, ADR-002

## Contexto

La especificación de MCP define `elicitation/create`: el servidor le pide un dato a la persona a través del cliente y recibe `accept`, `decline` o `cancel`. Tiene modo formulario (`form`, con un JSON Schema plano de strings, números, booleanos y enums) y modo URL ([especificación 2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/client/elicitation)).

Interesa porque un `confirmar_*` con step-up de motivo (`motivo` o `supervisor_y_motivo`) falla con `STEP_UP_REQUERIDO` si el motivo no viene en `autorizacion`. El orquestador propio no tiene el problema: su pantalla ya pide el motivo y lo manda. Un cliente MCP cualquiera (otro agente, un cliente de escritorio) que llama a `confirmar_*` directo no sabe qué completar; con elicitation el servidor se lo pide a la persona en el momento.

## Decisión

- **Solo el motivo.** El formulario tiene una única propiedad, `motivo` (string, requerida, `minLength: 3`, `maxLength: 200`), y un mensaje que nombra la operación sin montos.
- **Solo modo formulario.** Un pedido en modo URL se responde `decline` en el cliente.
- **Opt-in del cliente.** `ClienteMcp` declara `elicitation: { form: {} }` y registra el handler solo si recibe `alPedirDatos`. Sin la opción las capacidades siguen vacías y nada cambia. El servidor de ejemplo pide únicamente si el cliente declaró la capacidad (la especificación exige no enviar modos que el cliente no soporta).
- **El servidor es quien pide, en el paso de step-up.** Después de verificar rol, propuesta, token, idempotencia y vencimiento, y solo si el supervisor (cuando se pide) ya se verificó, para no pedirle un motivo a quien igual va a ser rechazado. `erp.ts` sigue sin depender del SDK: `confirmar` recibe una función opcional `pedirMotivo` y `servidor.ts` la arma con `elicitInput`. Una repetición idempotente se resuelve antes y no vuelve a pedir.
- `accept` con un motivo válido (3 a 200 caracteres) sigue la confirmación normal y el motivo queda en la auditoría igual que uno venido en `autorizacion`. `decline`, `cancel`, contenido inválido, un error o un tiempo agotado dan `STEP_UP_REQUERIDO` como hoy y la propuesta no se consume.
- **No cambia el contrato de `confirmar_*`**: `autorizacion` sigue siendo la vía normal.

## Alternativas descartadas

1. **Pedir la credencial del supervisor (usuario y credencial) por formulario.** La especificación lo prohíbe: «Servers MUST NOT use form mode elicitation to request sensitive information such as passwords, API keys, access tokens, or payment credentials» y «Servers MUST use URL mode for interactions involving such sensitive information» ([fuente](https://modelcontextprotocol.io/specification/2025-11-25/client/elicitation)). Además rompería ADR-001: la credencial viaja de la pantalla al servidor y nunca pasa por otro canal. Usuario y credencial siguen yendo solo en `autorizacion`.
2. **Modo URL.** No está implementado: haría falta una página del servidor y el flujo de finalización, y no aporta para pedir un texto corto.
3. **Pedirlo desde el orquestador.** Ya tiene la pantalla; duplicaría el camino.

## Límites

- **El orquestador propio no la usa.** No pasa `alPedirDatos`: la pantalla manda el motivo en la confirmación y el `Confirmador` verifica que no falte antes de llamar al servidor.
- **Revisión 2025-11-25.** El SDK 1.32.2 implementa esa revisión, donde elicitation es un request del servidor al cliente dentro de la llamada abierta. La revisión 2026-07-28 cambió el mecanismo de forma incompatible (el servidor responde `input_required` y el cliente reintenta; se eliminaron los requests iniciados por el servidor) ([changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog)). El SDK 1.x no lo implementa: esta función hay que revisarla al migrar.
- **Tiempos de espera.** La elicitation ocurre dentro de la llamada a la tool: quien la use tiene que dar tiempo a que la persona conteste, subiendo `timeoutLlamadaMs` en `ClienteMcp` y `timeoutToolMs` en `Herramientas` (30 000 ms por defecto). Si vence, la llamada falla como cualquier otra por tiempo. Las pruebas usan un handler inmediato.
- Probado en memoria (`ClienteMcp.enMemoria`); no con stdio ni HTTP reales.

## Consecuencias

- Un cliente MCP genérico puede completar un motivo faltante sin conocer el esquema de `autorizacion`.
- El motivo no se registra en el cliente: `alPedirDatos` recibe mensaje y esquema, y nada de lo que conteste la persona se escribe en logs.
