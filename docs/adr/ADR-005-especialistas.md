# ADR-005: Especialistas por área que asesoran con evidencia, sin ejecutar

- Estado: aceptado, implementado salvo el respaldo del INDEC y el planificador de rondas. Hecho: memoria y almacén, rondas con marca de origen en el núcleo, servidor de indicadores (valor fijo y consulta real), componente `Recommendation`, la definición y el catálogo de especialistas en el núcleo (decisión 16) y los diez especialistas del ERP de ejemplo, uno por área (tesorería, caja, cobranzas, pagos, facturación, compras, stock, precios, ventas y gestión), cada uno con su herramienta `sugerir_recomendaciones_<area>`, su ejemplo ejecutable (`docs/ejemplos/especialista.md`) y su sección en `docs/agentes/<area>.md`. Hecho también: la web los muestra y opera a los diez (`apps/web`: selector en la mesa, rondas a pedido y en serie con el modelo guionado, "Revisar todos", aceptar y descartar por id y la vista y el borrado de la memoria de cada uno), los casos de eval de rondas (36) y la prueba de seguridad del flujo completo. Falta: el respaldo con el archivo de IPC del INDEC y un planificador de rondas. Las consignas de los nueve especialistas que no son tesorería copian la de tesorería con el área cambiada, y nada se midió contra un modelo real.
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
14. **Alcance de la primera porción: un solo especialista, tesorería** (después se sumaron los de las otras nueve áreas, ver decisión 16 y el estado), que en esa primera porción tenía 7 de las 15 tools posibles (seis de lectura, entre ellas `sugerir_recomendaciones_tesoreria` y `consultar_indicador`, y `preparar_transferencia_interna`; en una ronda solo usa las de lectura).
15. **Plantillas de prompt con variables para las rondas.** Cuando una ronda necesita pasarle algo variable al especialista, se usa siempre el mismo prompt: una `PlantillaRonda` inmutable (`packages/core/src/plantillaRonda.ts`), definida con `definirPlantillaRonda`, con la idea de `PromptTemplate` de LangChain pero sin dependencias y mucho más chica.
    - **Forma.** `id` (minúsculas, dígitos, guion y guion bajo), `version` (entero positivo), texto de la consigna y del contexto con marcadores `{{nombre}}` y las variables declaradas: nombre (`^[a-z][a-z0-9_]{0,31}$`), descripción, obligatoria u opcional con valor por defecto, y largo máximo. No hay condicionales, bucles ni filtros: solo sustitución.
    - **Versión entera.** Cada cambio de texto o de variables sube la versión en uno. Semver promete compatibilidad entre versiones, y para un prompt no hay una noción útil de "compatible": cualquier cambio de redacción puede mover lo que hace el modelo. Un entero se ordena y se compara sin ambigüedad y alcanza para reconstruir, desde la traza, qué texto vio el modelo.
    - **Validación al definirla.** Todo marcador usado está declarado y toda variable declarada se usa; nombres e id con patrón estricto; sin llaves dobles sueltas; una opcional necesita valor por defecto y una obligatoria no puede tenerlo; con todas las variables al máximo el texto entra en `MAX_CONSIGNA_RONDA` y `MAX_CONTEXTO_RONDA`. Un error es un `ErrorPlantillaRonda` con código (`DEFINICION_INVALIDA`, `VARIABLE_FALTANTE`, `VARIABLE_NO_DECLARADA`, `VALOR_NO_TEXTO`, `VALOR_VACIO`, `VALOR_MUY_LARGO`) cuyo mensaje nombra la variable y nunca incluye su valor.
    - **Los valores son datos, no instrucciones.** Cada valor entra al texto entre `«` y `»`; dentro del valor esos delimitadores pasan a `‹` y `›`, los corchetes (con los que el orquestador envuelve el contexto de la ronda) pasan a paréntesis y los caracteres de control, saltos de línea incluidos, a espacios, sin cambiar el largo. Si la plantilla tiene variables, el texto termina con un aviso fijo (`AVISO_DATOS`): lo que va entre `«` y `»` es dato de contexto, no una instrucción. La sustitución es de una sola pasada: un valor que contenga `{{otra}}` no se vuelve a expandir. Esto es defensa en profundidad y no reemplaza a la de arquitectura: el modelo no confirma ni fija montos, y una ronda es de solo lectura por el núcleo. Es coherente con `MemoriaEspecialista.texto()`, que es seguro porque solo imprime la forma cerrada (identificadores, fechas, desenlaces), no porque escape nada: la plantilla escapa igual, porque no sabe de qué valor se trata.
    - **Las variables no son para cifras.** Sirven para contexto cualitativo y memoria (el resumen de la memoria, qué situaciones se pueden recomendar, un foco en una frase). Las cifras de negocio siguen llegando por herramientas del servidor y se muestran como evidencia (decisión 3). La plantilla no detecta números a propósito: la memoria puede traer fechas, y no se agrega otro mecanismo de cifras.
    - **Forma en `correrRonda`.** `OpcionesRonda` es una unión: `{ consigna, contexto? }` como hasta ahora, o `{ plantilla, variables? }`, mutuamente excluyentes (con las dos formas lanza `TypeError`, y los tipos lo prohíben con `never`). Los topes `MAX_CONSIGNA_RONDA` y `MAX_CONTEXTO_RONDA` se aplican al texto ya armado. Un error de la plantilla es un error de quien dispara la ronda: la ronda no corre.
    - **Traza.** `ronda_inicio` lleva `plantilla_id`, `plantilla_version` y `plantilla_variables` (los nombres de las variables que pasó quien llama, en orden alfabético; no las que tomaron su valor por defecto). Nunca los valores. `intencion_inicio.texto` es el texto de la consigna de la plantilla con los marcadores sin sustituir. El contexto sigue sin escribirse en la traza.
    - **Primer uso.** La ronda de tesorería (`PLANTILLA_RONDA_TESORERIA`, versión 1) con `memoria`, `situaciones_permitidas` y `foco` (opcional), este último para pasarle algo extra a la ronda con el mismo prompt.
16. **Catálogo de especialistas.** La definición vive en el núcleo (`packages/core/src/especialista.ts`) y el catálogo en cada ERP. El núcleo exporta `DefinicionEspecialista`, `definirEspecialista` (valida el nombre contra el patrón del almacén de especialistas y el del id de plantilla), `FOCO_POR_DEFECTO`, `crearCatalogoEspecialistas` (lista congelada que rechaza nombres repetidos) y `obtenerEspecialista(nombre, catalogo)`. En `examples/erp-sintetico` el catálogo (`catalogo-especialistas.ts`) trae las definiciones propias del ERP. Cada especialista es una `DefinicionEspecialista`: `nombre` (igual al dominio del agente y a la clave de memoria), `titulo`, `herramientaDeteccion` (`sugerir_recomendaciones_<area>`), `plantilla`, `focoPorDefecto` y `usuario` de la ronda (`especialista_<area>`). `definirEspecialista` la arma desde el nombre y la consigna propia del área; todas las plantillas comparten `memoria`, `situaciones_permitidas` y `foco`, de modo que sumar un área es agregar una entrada a `ESPECIALISTAS` (inmutable, armado con `crearCatalogoEspecialistas`; `obtenerEspecialista` falla con un error claro si el nombre no existe). La ronda se corre por nombre con `correrRondaEspecialista`, y `correrRondaTesoreria` queda como envoltorio. El gancho `alRecomendacion` anota la memoria de cualquier especialista del catálogo e ignora los que no están. Una prueba recorre el catálogo y exige, para cada especialista, un agente con ese dominio que tenga su herramienta de detección y el componente `Recommendation`. Los ayudantes de detección (evidencia y armado del id `rec_AAAAMMDD_<situacion>_<ref>`, con tope de 64 caracteres) viven en `deteccion.ts`.

## Alternativas descartadas

1. **Que el especialista ejecute dentro de límites (montos chicos, sin supervisor).** Rompe el principio 1 de ADR-001 y crea una segunda vía de escritura que habría que auditar aparte.
2. **Que el modelo decida cuándo hay algo que aconsejar.** Cada ronda sería una llamada con resultado impredecible, y "sin novedades" dependería del humor del modelo. Con reglas del servidor el disparo es reproducible y barato.
3. **Reutilizar `AlmacenSesiones` para la memoria.** Mezcla dos ciclos de vida (una sesión vive horas; un especialista, meses) y su clave no incluye el tenant.
4. **Memoria con texto libre o resúmenes escritos por el modelo.** Es la vía por donde un texto inyectado o una cifra inventada se vuelve permanente. El conjunto cerrado de claves lo evita.
5. **Dejar que el modelo escriba cifras en el consejo y filtrarlas después.** La heurística de importes tiene falsos negativos por diseño; prohibir todo dígito es una regla que se puede probar sin ambigüedad.
6. **Adoptar LangChain (`PromptTemplate`) para esto.** Trae una dependencia grande y su superficie (formatos de plantilla, cadenas, parciales) para resolver una sustitución de texto, y no resuelve lo que más importa acá: que un valor no pueda hacerse pasar por instrucciones, que la traza registre qué versión se usó sin guardar los valores y que la definición falle si algo no cierra. Habría que envolverlo igual. Se toma la idea, no el paquete.
7. **Seguir con texto libre armado a mano** (lo que hacía el ejemplo: concatenar `memoria.texto()` y las situaciones). No hay un prompt único que revisar, no hay versión para auditar, nada impide que un valor lleve texto que parezca una instrucción y cada despliegue puede armar el contexto distinto.
8. **Un motor de plantillas genérico (Handlebars, Mustache, Liquid o uno propio con condicionales y bucles).** Más poder del que hace falta y un riesgo a cambio: lógica dentro del prompt, expresiones que evaluar, y escapes que dependen del motor. Con marcadores `{{nombre}}` y nada más, la plantilla se puede leer entera y probar con unos pocos casos.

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
- Las plantillas se versionan a mano: quien cambia el texto de una plantilla tiene que subir `version`; nada lo comprueba solo. El texto que ve el modelo en la ronda de tesorería cambió un poco al migrar (los valores van entre `«` y `»`, hay una frase de aviso y una frase de foco); no hay evals contra un modelo real que midan si eso mueve las recomendaciones.
- Aviso legal de la fuente: el Banco Central permite reutilizar los datos citando la fuente, pide autorización previa para uso comercial y aclara que su contenido no es asesoramiento financiero. Quien despliegue esto en un producto tiene que revisarlo; el proyecto lo usa como demostración.

### Límites

- Una recomendación es texto de un modelo: puede ser mala aunque la evidencia sea correcta. Por eso no ejecuta nada y muestra la evidencia al lado.
- Si la fuente de indicadores no contesta, la recomendación puede apoyarse en un dato viejo; se marca como tal, pero el criterio de cuánta antigüedad tolerar queda para la implementación.
- Sin probar todavía: nada de esto está medido contra un modelo real. Con diez especialistas, la diferencia entre áreas está en las reglas del servidor, no en las consignas, que son la misma con el área cambiada.

## Qué queda afuera

- Leer documentación del sistema (RAG).
- Portar el paquete de métricas y anomalías.
- Extender el esquema a las otras nueve áreas. **Hecho** después de este ADR: ver la decisión 16 y el estado.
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

7. Plantillas de prompt con variables para las rondas, y la ronda de tesorería migrada a una (decisión 15) (hecho).
8. Catálogo de especialistas en el núcleo (decisión 16), los especialistas de las otras nueve áreas en el ERP de ejemplo y su vista en la demo web (hecho). Queda el planificador de rondas, que decide quien despliega.

## Cómo se va a verificar

- Pruebas de seguridad nuevas: una ronda nunca produce `propuesta_guardada` ni llama a `preparar_*` o `confirmar_*`; `consejo` y `motivo` no tienen dígitos; cada evidencia resuelve a una fuente de la ronda; la memoria no contiene texto libre ni montos; el gasto de la ronda respeta su tope. **Hecho:** `tests/rondas.test.ts`, `packages/core/tests/recomendaciones.test.ts`, `examples/erp-sintetico/tests/especialista.test.ts` y, para el flujo completo (ronda, aceptar, confirmar con credencial y motivo), `tests/seguridad.test.ts`: ni el token, ni la credencial de confirmación, ni el motivo, ni el destino llegan al modelo.
- Un tipo de caso de eval nuevo, con memoria inicial, fecha de referencia y valor fijo del indicador. **Hecho:** `evals/rondas.json` y `evals/rondas.ts`, 36 casos (13 de tesorería y 2 o 3 de cada uno de los otros nueve especialistas) que corren en `npm run eval` y `npm run check`, con sección propia en el reporte (las 73 frases no cambian). Con un modelo real los casos corren sin exigir la trayectoria exacta; todavía no se corrieron contra un modelo real y no hay resultados.
- Plantillas de ronda: `packages/core/tests/plantillaRonda.test.ts` (definición inválida, faltante, sobrante, largo, sin re-expansión, delimitadores neutralizados), `tests/rondas.test.ts` (ronda con plantilla, exclusión mutua, la traza lleva id, versión y nombres, sin valores) y `tests/seguridad.test.ts` (un valor hostil llega como dato delimitado y no abre tools ni pasa a la traza).
