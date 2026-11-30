# Changelog

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y versionado semántico.

## [Unreleased]

### Agregado

- `apps/web`: superficie web de referencia (Next.js 16, build con webpack) para los componentes de `contracts/genui`.
  - Renderer genérico que valida cada sobre y dibuja los nueve componentes, con la procedencia de cada dato marcada (servidor, propuesta del modelo, escrito por la persona). Catálogo en `/componentes`.
  - Servidor del modo demo (`/api/sesion`): una sesión por navegador con su ERP sintético, un LLM guionado y la traza en vivo; sin red ni claves. El modo con LLM real existe solo en local, con opt-in explícito, y queda deshabilitado en Vercel.
  - Aplicación en `/`: chat, mesa de componentes, cinta de auditoría, cuatro recorridos guiados y las garantías verificadas en el servidor por sesión.
  - Pruebas: 126 unitarias y de componentes en `npm test` y pruebas e2e de Playwright con `npm run e2e`.
- Listo para Vercel (proyecto con raíz en `apps/web`, sin variables de entorno): `apps/web/vercel.json` y la ubicación de los contratos buscada hacia arriba desde el cwd.
- Cabeceras de seguridad en todas las rutas: Content-Security-Policy con nonce por pedido (`proxy.ts`, sin `unsafe-eval` en producción), `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`/`frame-ancestors` y `Permissions-Policy`. Un e2e falla ante cualquier violación de CSP durante el recorrido del supervisor.
- Límite de abuso en memoria: como máximo 20 sesiones nuevas por IP cada 10 minutos (`429` con `Retry-After`), además del tope global de 50 sesiones.
- Meta tags de la demo (title, description, Open Graph y Twitter card, `robots`) e imagen de vista previa generada por la propia app, sin servicios externos.
- `docs/demo/web.gif`: grabación del recorrido "egreso de caja que pide supervisor", con su spec de grabación (`apps/web/e2e/grabacion.spec.ts`, solo con `E2E_GRABACION`).
- CI: job `e2e` que instala Chromium de Playwright, corre `npm run e2e` y sube el reporte como artefacto si falla.

### Cambiado

- README (los dos idiomas): arriba va el GIF de la demo web; el GIF de terminal pasa a la sección "Demo de terminal" / "Terminal demo". Sección nueva "Demo web" / "Web demo" con el límite conocido de las sesiones en memoria, y la superficie de referencia sale de "Pendiente".

### Documentación

- `README.md` pasa a ser la versión en inglés y el original en español queda en `README.es.md`; los dos se enlazan entre sí al principio.
- Páginas del patrón proponer/confirmar en español (`docs/patron-proponer-confirmar.md`) y en inglés (`docs/propose-confirm-pattern.md`): el problema, la regla, las garantías que existen en el código, un diagrama de secuencia y un ejemplo mínimo con fragmentos del repositorio. Los dos README las enlazan.
- `package.json` (raíz y paquetes): `description` en inglés y `keywords` unificadas (`ai-agents`, `agentic-ai`, `mcp`, `model-context-protocol`, `erp`, `human-in-the-loop`, `guardrails`, entre otras) más las propias de cada paquete. Sin cambios de código ni de versión.
- `docs/publicacion/BORRADORES.md`: borradores (sin publicar) de la descripción y los topics del repositorio, un artículo, una línea para listas awesome-mcp y las meta tags de la demo web, que quedan pendientes.

## [0.2.0] - 2026-11-24

### Agregado

- Agentes por área: cada área del ERP sintético vive en `examples/erp-sintetico/src/agentes/<área>/` con `agente.ts` y su `playbook.md` (el prompt que recibe el modelo). Una prueba verifica que cada playbook solo nombre tools de su agente.
- Catálogo `docs/agentes/`: una página por área con frases de ejemplo, qué ve la persona y si pide confirmación de alguien. Cada frase citada existe en los evals (lo verifica una prueba). Incluye cómo sumar un área y el mapa de las diez.
- Seis áreas nuevas en el ERP sintético, cada una con datos deterministas, tools, agente, reglas del router, permisos, pruebas y evals:
  - Facturación: clientes, facturas con saldo y notas de crédito con motivo obligatorio.
  - Clientes y cobranzas: estado de cuenta, deudores por antigüedad y cobros imputados a las facturas más viejas.
  - Pagos a proveedores: cuentas a pagar, agenda de vencimientos y pagos (solo supervisor y gerente). Ante proveedores homónimos el agente pregunta.
  - Tesorería y bancos: cuentas en USD y ARS, conciliación de los depósitos de caja contra el banco, posición por moneda y transferencias internas.
  - Precios y listas: listas Minorista, Mayorista y Distribuidores, historial, margen bajo y cambios de precio por valor, porcentaje o margen objetivo.
  - Gestión del día (solo lectura): cierre del día, resumen del período y alertas de todas las áreas con quién resuelve cada una. Corre también por comando, sin pasar por el modelo.
- Cada escritura nueva es un par `preparar_*` / `confirmar_*` con el importe calculado por el servidor y confirmación de un supervisor (y motivo, según el caso) por umbrales configurables.

### Cambiado

- Evals dorados: de 31 a 73 frases, todas en verde con el LLM guionado.

## [0.1.2] - 2026-11-24

### Agregado

- `docs/ejemplos/auditoria.md`: tres trazas completas de una corrida real (camino feliz, autorización inválida y reintento con la misma clave de idempotencia), que se regeneran con `npm run ejemplo:auditoria`.

### Cambiado

- Los textos, la salida de la demo y la demo grabada nombran a quien confirma (por ejemplo, `supervisor1`) y hablan de las credenciales de la confirmación. El contrato técnico no cambia.

## [0.1.1] - 2026-11-16

### Corregido

- ERP sintético: la advertencia de la `ConfirmationCard` de caja usa los umbrales configurados en `umbralesCaja` en vez de un "500.00" fijo.

### Agregado

- La demo muestra la traza de auditoría (cantidad de eventos) y suma una quinta garantía: la traza no contiene el token ni la credencial de confirmación.
- Demo grabada: el primer cuadro ya muestra contenido, el cierre dura más y se publican también `demo.mp4` y `demo-final.png`.
- README: sección "Dónde encaja en el ciclo agéntico", sección "Auditoría" con un extracto real de la traza y diagrama de arquitectura en vertical.
- ADR-002: la decisión en el vocabulario de la IA agéntica (arquitectura vertical con conductor), el costo aceptado y cómo se cortan las fallas en cascada.

## [0.1.0] - 2026-11-13

Primera versión pública.

### Agregado

- Núcleo (`@agentic-erp/core`): un orquestador con agentes de dominio (hasta 15 tools cada uno), router híbrido reglas + LLM, `AgentRunner`, `ProposalStore`, `Compositor`, `Confirmador`, memoria, permisos y trazas.
- Separación estricta proponer/confirmar: el modelo solo llama `preparar_*`; solo el `Confirmador` llama `confirmar_*` ante un `ui.action` de la persona.
- El servidor pone los montos; tokens y credenciales de confirmación no llegan al modelo ni a las trazas.
- Toda corrida termina en `render_ui`, `clarify` o `report_error`.
- **Modo directo** (protocolo de cliente 1.1): `user.input` puede traer `comando: { tool, args }` en vez de texto. El `Orquestador` ejecuta la tool sin pasar por el modelo, con los mismos permisos, contexto e idempotencia; rechaza siempre `confirmar_*` (`COMANDO_NO_PERMITIDO`); un `preparar_*` sigue el camino de propuesta (`ProposalStore` y `ConfirmationCard` hidratada). Las lecturas se muestran con el componente registrado en `componentesPorTool` o, por defecto, `DetailCard` (objeto) o `DataTable` (lista).
- **Step-up**: `step_up` es `none | motivo | supervisor | supervisor_y_motivo` en la propuesta, la `ConfirmationCard` y las acciones (`autorizacion` se acepta como alias de `supervisor`). La credencial y el motivo viajan en `confirmar_*` (dentro de `autorizacion`); el motivo puede quedar en trazas y auditoría, la credencial de confirmación nunca.
- `@agentic-erp/llm`: interfaz `LlmProvider`, `ScriptedProvider`, presupuesto de gasto y adaptador compatible con `/chat/completions`.
- `@agentic-erp/mcp-contract`: tipos, JSON Schema, verificación de conformidad y `CONTRACT.md`; verificación de credenciales de referencia (scrypt, tiempo constante) y los helpers `stepUpDe`, `pideSupervisor`, `pideMotivo` y `faltanteDeStepUp`.
- **Kit de servidor conforme** en `mcp-contract`: `canonico`, `hashPayload`, `emitirToken`, `tokenCoincide`, `claveIdempotencia`, `hashEntrada`, el puerto `RegistroIdempotencia` con `RegistroIdempotenciaMemoria`, y `consultarIdempotencia` / `registrarIdempotencia`.
- `@agentic-erp/mcp-client`: cliente MCP (stdio, HTTP, en memoria) y cliente compuesto.
- `contracts/genui`: componentes genéricos versionados (JSON Schema). El mensaje de cliente acepta `v` `1.0` y `1.1` (`comando` exige `1.1`); el sobre del servidor está en `1.0`.
- ERP sintético de ejemplo (ventas, stock, compras, caja) sobre el kit, con 4 agentes y reglas del router. Egresos de caja desde 500.00 piden supervisor, desde 2000.00 supervisor y motivo, e ingresos desde 500.00 piden motivo (umbrales configurables). Las credenciales de los autorizadores se guardan con scrypt y nadie puede autorizarse a sí mismo.
- Demo de terminal (`npm run demo`, `docs/demo/demo.gif`): propuesta, credencial del supervisor y escritura, offline con LLM guionado.
- 31 evals dorados offline con desglose por router, plan, tools y componente, más tokens y costo de la corrida cuando se corren contra un modelo real con tope de gasto.
- Pruebas de seguridad de punta a punta, ADRs, CI en GitHub Actions y plantillas de comunidad.
