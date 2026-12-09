# ADR-005: Especialistas por área que asesoran con evidencia, sin ejecutar

- Estado: aceptado, implementado en parte. Hecho: memoria y almacén, rondas con marca de origen en el núcleo, servidor de indicadores (valor fijo y consulta real), componente `Recommendation`, y el especialista de tesorería en el núcleo y en `examples/erp-sintetico` con su ejemplo ejecutable, `docs/ejemplos/especialista.md` y los README. Hecho también: la web lo muestra (`apps/web`: ronda al abrir la sesión con el modelo guionado, aceptar y descartar por id, "Revisar de nuevo" y la vista y el borrado de la memoria). Hecho también: los casos de eval de rondas y la prueba de seguridad del flujo completo. Falta: el respaldo con el archivo de IPC del INDEC.
- Relacionada con: ADR-001, ADR-002, ADR-003

## Contexto

Hoy hay diez agentes por área que responden cuando la persona pide algo. Lo único que recuerdan es una memoria corta que vive dentro de cada sesión (`MemoriaSesion`, ventanas de 5, en `packages/core/src/memoria.ts`); nada cruza de una sesión a otra. Aparte hay una revisión automática del día que corre sin modelo (`apps/web/lib/servidor/parte.ts`). El README afirma que el núcleo no aprende ni se adapta (`README.md` líneas 75, 82 y 85; `README.es.md` líneas 73, 80 y 83).

Se quiere dar un paso más: que cada área tenga un especialista que trabaje por su cuenta, recuerde entre días y asesore con evidencia, incluyendo datos de afuera del sistema como la inflación. El riesgo es que eso rompa los principios de ADR-001: un agente que actúa solo, con memoria propia y con datos de terceros es justo la superficie que esos principios cierran. Este ADR fija cómo se hace sin romperlos.

## Decisión

1. **Un especialista asesora, no ejecuta.** Es un agente de dominio definido con `definirAgente` que, en una ronda autónoma, solo tiene tools de lectura: ni `confirmar_*` (que `definirAgente` ya rechaza) ni `preparar_*`. La acción que sugiere se guarda en el servidor y recién se prepara cuando una persona la toca; desde ahí sigue el camino de siempre (propuesta y confirmación por el `Confirmador`). Así una ronda sin nadie delante no puede dejar una propuesta abierta.
2. **Detectar es cálculo; asesorar es modelo.** Qué situación merece un consejo lo decide código determinístico del servidor: reglas del ERP y, más adelante, el paquete de métricas y anomalías. El modelo se usa para cruzar esa evidencia con la memoria y con el contexto externo, elegir qué recomendar y redactar el consejo y el motivo. El modelo no decide si hay algo que mirar.
3. **Toda cifra sale del servidor.** Una recomendación separa texto y números. `consejo` y `motivo` son texto del modelo y no pueden contener ninguna cifra: es una regla más estricta que la heurística `contieneMonto` de `packages/core/src/util.ts`, que deja pasar porcentajes y números chicos; acá se rechaza cualquier dígito. La `evidencia` es una lista de valores hidratados desde fuentes de la ronda, cada uno con su origen y su fecha, en campos `x-source`. Es el principio 2 de ADR-001 aplicado a un texto más largo.
4. **Componente nuevo `Recommendation` (v1)** en `contracts/genui/components/`, el décimo del catálogo cerrado. Lleva: identificador de la recomendación, especialista, prioridad, `consejo`, `motivo`, `evidencia[]` y una acción sugerida. Requiere un lifecycle propio en el `Compositor`: hoy un componente sin entrada en `LIFECYCLE` hereda el de `ErrorNotice` (`Compositor.ts`), que descarta la tarjeta a los 15 segundos.
5. **La acción sugerida se resuelve por identificador en el servidor.** La pantalla devuelve el id de la recomendación, no `tool` y `args`. Esto corrige además una debilidad actual del parte del día: ahí cada aviso lleva `tool` y `args` hacia el cliente (`AccionAviso`) y el cliente los devuelve como `comando` directo; la capa web no comprueba que correspondan a algo que ella emitió (los permisos sí se verifican en el núcleo y en el servidor).
6. **Memoria del especialista: persistente, por `(tenant, especialista)` y versionada.** Un puerto nuevo, `AlmacenEspecialistas`, copia el contrato de `AlmacenSesiones` (`packages/core/src/persistencia.ts`: escritura atómica, modo 0600, validación de identidad) pero no lo reutiliza, porque aquel está tipado a `EstadoSesion` y su clave no incluye el tenant. El contenido es cerrado:
   - recomendaciones emitidas: id, código de situación, tool sugerida, fecha y desenlace (aceptada, rechazada, ignorada o vencida);
   - preferencias tomadas de un conjunto cerrado de claves y valores.

   No guarda texto libre, montos, motivos, usuarios ni tokens, igual que la memoria de sesión. No guarda `source_id`, porque `ProposalStore` limpia las fuentes a los 15 minutos (`TTL_LIMPIEZA_MS`). La persona puede verla y borrarla.
7. **Qué significa "aprender" acá, y qué no.** El núcleo sigue sin aprender: no hay ajuste de modelo ni instrucciones que se reescriban solas. Lo que cambia entre días es explícito y acotado: reglas sobre la memoria (por ejemplo, no repetir una recomendación rechazada dentro de un plazo) y un resumen de esa memoria que entra al contexto del agente con el mismo saneamiento por expresión regular que ya usan los desenlaces. Esto reemplaza la afirmación actual del README ("no cambian el comportamiento entre sesiones"): habrá que reescribirla en los dos idiomas cuando se implemente.
8. **Rondas autónomas.** Una entrada nueva y pública en `Sesion` corre un agente concreto sin pasar por el router (hoy `ejecutarPlan` es privado en `packages/core/src/Orquestador.ts`). Una ronda:
   - queda marcada en el núcleo como iniciada por el servidor en cada evento de traza (la marca, `iniciada_por`, ya vive en el núcleo; `TrazaEnVivo` en la web ya no es su dueña);
   - no escribe en la memoria de sesión como si fuera un pedido de la persona y no cuenta como turno de la persona;
   - termina siempre en una directiva final (una recomendación, "sin novedades" o un error), como exige ADR-001;
   - se serializa con los turnos de la persona sobre la misma sesión (ver ADR-003, el caso de escrituras concurrentes).

   El núcleo no trae planificador: cuándo corre una ronda lo decide el despliegue.
9. **Tope de gasto por ronda.** Hoy el único límite es global por instancia de `UsoLlm` (`packages/llm/src/presupuesto.ts`): se verifica antes de cada llamada y no se reinicia. Cada ronda tendrá un tope propio de gasto y de pasos; al agotarse termina con un aviso, sin recomendación parcial.
10. **Indicadores externos por un servidor MCP aparte, de solo lectura,** unido con `ClienteCompuesto` (`packages/mcp-client/src/ClienteCompuesto.ts`). Su tool `consultar_indicador` cumple `packages/mcp-contract/CONTRACT.md` (contexto requerido, prefijo de lectura `consultar_`) y devuelve la forma de métricas con `fuente { origen, actualizado_en }`. Devuelve valor, unidad, período, fecha de consulta, identificador de la serie, URL de la fuente y si el dato viene de caché. No inventa fecha de publicación cuando la fuente no la da. Primera serie: inflación mensual e interanual. Fuente principal: API de Estadísticas Monetarias v4.0 del Banco Central (`https://api.bcra.gob.ar/estadisticas/v4.0/monetarias`, variables 27 y 28), verificada el 09/12/2026; respaldo: el archivo público de IPC del INDEC. Se fija la versión de la API porque el Banco Central dio de baja las tres anteriores, y se guarda el último valor bueno para responder con un dato marcado como viejo si la fuente no contesta.
11. **Sin red por defecto.** Las pruebas, los evals guionados y la demo usan un valor fijo del indicador guardado en el repo. La consulta real es opcional y explícita, igual que el modo con modelo real.
12. **Contenido de terceros.** Hoy no hay tratamiento de texto no confiable en el repo; la defensa es de arquitectura (el modelo no confirma ni fija montos). En esta etapa la tool de indicadores devuelve solo números, fechas y valores de listas cerradas, nunca texto libre de la fuente, con lo cual no abre un canal de instrucciones inyectadas. Leer documentación del sistema, que sí trae texto libre, queda fuera de este ADR y necesitará uno propio.
13. **Dónde corren.** En la demo pública las rondas corren con el modelo guionado: deterministas y sin red. Con un modelo real, solo en local y con activación explícita, igual que hoy (`apps/web/lib/servidor/modoReal.ts`, variable `AGENTIC_WEB_MODO_REAL`).
14. **Alcance de la primera porción: un solo especialista, tesorería,** que hoy tiene 5 de las 15 tools posibles (cuatro de lectura y `preparar_transferencia_interna`; en una ronda solo usaría las de lectura).

## Alternativas descartadas

1. **Que el especialista ejecute dentro de límites (montos chicos, sin supervisor).** Rompe el principio 1 de ADR-001 y crea una segunda vía de escritura que habría que auditar aparte.
2. **Que el modelo decida cuándo hay algo que aconsejar.** Cada ronda sería una llamada con resultado impredecible, y "sin novedades" dependería del humor del modelo. Con reglas del servidor el disparo es reproducible y barato.
3. **Reutilizar `AlmacenSesiones` para la memoria.** Mezcla dos ciclos de vida (una sesión vive horas; un especialista, meses) y su clave no incluye el tenant.
4. **Memoria con texto libre o resúmenes escritos por el modelo.** Es la vía por donde un texto inyectado o una cifra inventada se vuelve permanente. El conjunto cerrado de claves lo evita.
5. **Dejar que el modelo escriba cifras en el consejo y filtrarlas después.** La heurística de importes tiene falsos negativos por diseño; prohibir todo dígito es una regla que se puede probar sin ambigüedad.

## Consecuencias

### Positivas

- Una ronda autónoma no puede mover dinero ni dejar propuestas abiertas: lo máximo que produce es una recomendación que una persona decide tocar.
- Cada cifra que ve la persona tiene origen y fecha, y la recomendación se puede auditar contra su evidencia.
- La memoria entre días es inspeccionable, borrable y acotada; no es una caja negra.
- La acción sugerida por identificador cierra, de paso, la debilidad del parte del día.

### Costos aceptados

- Aparece un décimo componente: hay que actualizar las pruebas y los textos que enumeran nueve (`README.md`, `README.es.md`, `CHANGELOG.md`, `apps/web/app/componentes/Catalogo.tsx`, `apps/web/tests/genui.test.tsx`).
- La marca de origen de las corridas pasó al núcleo y `TrazaEnVivo` dejó de ser dueña de ese estado (hecho).
- El README deja de poder decir que nada cambia entre sesiones; esa fila y sus párrafos se reescribieron en los dos idiomas (hecho): no se ajusta ningún modelo, lo que cambia son reglas explícitas sobre una memoria cerrada.
- Un almacén más que operar, con su identidad, su versión y su limpieza.
- Aviso legal de la fuente: el Banco Central permite reutilizar los datos citando la fuente, pide autorización previa para uso comercial y aclara que su contenido no es asesoramiento financiero. Quien despliegue esto en un producto tiene que revisarlo; el proyecto lo usa como demostración.

### Límites

- Una recomendación es texto de un modelo: puede ser mala aunque la evidencia sea correcta. Por eso no ejecuta nada y muestra la evidencia al lado.
- Si la fuente de indicadores no contesta, la recomendación puede apoyarse en un dato viejo; se marca como tal, pero el criterio de cuánta antigüedad tolerar queda para la implementación.
- Sin probar todavía: nada de esto está implementado ni medido contra un modelo real.

## Qué queda afuera

- Leer documentación del sistema (RAG).
- Portar el paquete de métricas y anomalías.
- Extender el esquema a las otras nueve áreas.
- Un planificador de rondas.
- Más indicadores (tipo de cambio, tasas, CER, UVA).
- Configuración de metas y umbrales por tenant.

## Plan de implementación

Un pull request por paso, en este orden:

1. Este ADR (hecho).
2. Núcleo: memoria del especialista y su almacén (hecho).
3. Núcleo: rondas (entrada en `Sesion`, marca de origen, tope por ronda) (hecho).
4. Indicadores: servidor MCP con valor fijo y consulta real opcional (hecho; falta el respaldo del INDEC).
5. Contrato y pantalla: componente `Recommendation` (hecho en el contrato y el núcleo).
6. Ejemplo: especialista de tesorería de punta a punta, evals nuevos y actualización de los README. Hecho: núcleo (aceptar por id, evidencia de varias lecturas, ganchos), ejemplo, README, la web y los evals de rondas (`evals/rondas.json`).

## Cómo se va a verificar

- Pruebas de seguridad nuevas: una ronda nunca produce `propuesta_guardada` ni llama a `preparar_*` o `confirmar_*`; `consejo` y `motivo` no tienen dígitos; cada evidencia resuelve a una fuente de la ronda; la memoria no contiene texto libre ni montos; el gasto de la ronda respeta su tope. **Hecho:** `tests/rondas.test.ts`, `packages/core/tests/recomendaciones.test.ts`, `examples/erp-sintetico/tests/especialista.test.ts` y, para el flujo completo (ronda, aceptar, confirmar con credencial y motivo), `tests/seguridad.test.ts`: ni el token, ni la credencial de confirmación, ni el motivo, ni el destino llegan al modelo.
- Un tipo de caso de eval nuevo, con memoria inicial, fecha de referencia y valor fijo del indicador. **Hecho:** `evals/rondas.json` y `evals/rondas.ts`, 13 casos que corren en `npm run eval` y `npm run check`, con sección propia en el reporte (las 73 frases no cambian). Con un modelo real los casos corren sin exigir la trayectoria exacta; todavía no se corrieron contra un modelo real y no hay resultados.
