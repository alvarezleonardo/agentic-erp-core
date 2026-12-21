# Changelog

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y versionado semántico.

## [Unreleased]

### Agregado

- Sitio (español e inglés): el diagrama de arquitectura de `#armado` se puede recorrer paso a paso. Ocho pasos (pedido de la persona, enrutamiento, agente del área, herramientas por MCP, propuesta, confirmación de la persona, el servidor verifica y ejecuta, y la ronda autónoma, que entra directo al agente), con botones Anterior, Siguiente y Ver todo y la lista de pasos clicable. Cada paso resalta sus nodos y flechas en el SVG, horizontal y vertical, y atenúa el resto; el texto del paso va en una región `aria-live`. Es mejora progresiva (sin JavaScript se ve el diagrama completo de siempre), respeta `prefers-reduced-motion`, no tiene dependencias ni llamadas a red y vive en el `sitio/app.js` que ya cargaban las dos páginas (las páginas no tienen Content-Security-Policy).

### Cambiado

- README (español e inglés): el diagrama de arquitectura nuevo pasa de Mermaid a imagen SVG (`docs/img/arquitectura.es.svg` y `.en.svg`, el mismo dibujo del sitio con su leyenda), porque GitHub dibujaba el Mermaid enredado; el diagrama Mermaid original se mantiene.
- Sitio (español e inglés): título y descripciones centrados en el framework, y sección nueva `#capacidades` con las ocho piezas del núcleo (orquestador, proponer y confirmar, catálogo cerrado, permisos y sesiones, rondas, modo directo, auditoría y evaluaciones), con su enlace en la navegación.
- Sitio (español e inglés): la portada abre con el framework (la escena de tesorería pasa a la sección de especialistas), la versión de la portada pasa a 0.5.0 y se suma la sección `#frameworks`, con los patrones de los frameworks de agentes frente a lo que cubre el núcleo y el estado con LangGraph, LangChain y MCP. En `#armado`, diagrama de arquitectura en SVG en línea (disposición horizontal y vertical para móvil) con el camino de confirmación aparte, las rondas, la memoria y las trazas; la lista anterior queda como texto alternativo.
- README (español e inglés): presentación como framework, secciones nuevas "Qué trae el framework" y "Cómo se acomoda con los frameworks de agentes", diagrama de arquitectura Mermaid con la confirmación, las rondas y las trazas, y el resumen en inglés pasa a decir v0.5.0.

## [0.5.0] - 2026-12-10

### Agregado

- `@agentic-erp/core`: la definición de especialistas pasa del ejemplo al núcleo (ADR-005, decisión 16): `DefinicionEspecialista`, `definirEspecialista` (valida el nombre), `FOCO_POR_DEFECTO`, `crearCatalogoEspecialistas` (congelado, sin nombres repetidos) y `obtenerEspecialista(nombre, catalogo)`.
- `examples/erp-sintetico`: base genérica de los especialistas por área. Catálogo `ESPECIALISTAS` (inmutable) con las diez definiciones propias del ERP, sin cambiar el texto de las plantillas; `correrRondaEspecialista(nombre, ...)` (`correrRondaTesoreria` queda como envoltorio y la plantilla `ronda_tesoreria` v1 produce el mismo texto); `ServicioEspecialistas` anota la memoria de cualquier especialista del catálogo e ignora los demás, y `fijarSilencio` acepta el especialista; ayudantes de detección reutilizables (`ayudantesEvidencia`, `idRecomendacion` con tope de 64 caracteres). Prueba permanente: cada especialista del catálogo tiene agente con su herramienta de detección y el componente `Recommendation`.
- `examples/erp-sintetico`: especialistas de compras (`reposicion_sin_orden`, `orden_demorada`), stock (`sin_existencia`, `cobertura_baja`) y precios (`precio_bajo_costo`, `margen_bajo`), cada uno con su herramienta `sugerir_recomendaciones_<area>`, entrada en el catálogo, pruebas y casos de evaluación de rondas (`ron-com-*`, `ron-sto-*`, `ron-pre-*`).
- `examples/erp-sintetico`: especialistas de cobranzas, pagos y facturación (ADR-005). Cada uno con su tool `sugerir_recomendaciones_<area>` (reglas del servidor, hasta tres por situación, destino siempre una lectura), su entrada en el catálogo, pruebas y casos de `evals/rondas.json`: `cliente_excedido` y `deuda_muy_vencida`; `factura_duplicada` y `pago_vencido`; `factura_sin_cobro`.
- `examples/erp-sintetico`: especialistas de caja, ventas y gestión (ADR-005): `sugerir_recomendaciones_caja` (`arqueo_con_diferencia`), `sugerir_recomendaciones_ventas` (`caida_de_ventas`) y `sugerir_recomendaciones_gestion` (las tres alertas más importantes de `alertas_del_dia`, con `tipo` y `evidencia` tipada nuevos en cada alerta), sus entradas en `ESPECIALISTAS`, el componente `Recommendation` en cada agente y seis casos de evaluación de rondas (`ron-caj-*`, `ron-ven-*`, `ron-ges-*`).
- `apps/web`: la demo muestra y opera los diez especialistas del catálogo. Rutas por nombre (`GET /api/sesion/[id]/especialista/[nombre]`, `POST .../ronda`, `DELETE .../memoria`; 404 si el nombre no está en el catálogo), estado y memoria por especialista, rondas a pedido en cola por sesión (al crear la sesión corre solo la de tesorería), "Revisar todos" en serie, guion genérico con texto de respaldo, selector con el estado de cada uno, y una corrección: un toque en una opción que ya se ve no se descarta mientras el cliente termina de releer las garantías del turno anterior.
- Documentación y sitio al día con los diez especialistas: README (inglés y español) con la sección "Especialistas por área" (tabla de qué detecta cada uno y qué pasa al aceptar, rutas de la demo y cómo definir uno con `definirEspecialista`), ADR-005 (estado y pendientes), `docs/ejemplos/especialista.md` (los otros nueve y cómo correr la ronda de cualquiera), la lista de los diez en `#equipo` del sitio (español e inglés) y las cifras actualizadas: 36 casos de rondas (`evals/rondas.json`) y 226 pruebas de `apps/web`. Se dice con claridad lo que no está: ninguna medición contra un modelo real, ningún planificador de rondas y las consignas de los nueve que no son tesorería copian la de tesorería.
- `docs/demo/web.gif` regrabado con la Mesa de los diez especialistas: la recomendación de tesorería con su evidencia, el especialista de compras abierto, aceptar como supervisor, la tarjeta de confirmación de la orden de compra y la confirmación. 1000 x 633, 6 cuadros por segundo, unos 3,6 MB; `apps/web/e2e/grabacion.spec.ts` actualizado a la interfaz nueva.

## [0.4.0] - 2026-12-09

### Agregado

- `apps/web`: rediseño visual de la demo, sin cambios de comportamiento. Tema claro por defecto (el oscuro llega por `prefers-color-scheme`) con la identidad de la página de presentación: servidor azul, modelo ámbar y persona verde sobre gris azulado y tinta navy. Tipografía del sistema (la monoespaciada queda para identificadores y la traza de auditoría; los importes usan cifras tabulares), tokens de color, radio y elevación ordenados en `globals.css`, conversación en burbujas (quién dijo qué), recorridos como lista, barra superior con chips de estado, recomendación del especialista con zonas de procedencia (consejo del modelo punteado, evidencia del servidor sólida) y tarjeta de confirmación como pieza protagonista con la acción de confirmar en verde. Imágenes sociales (`opengraph-image`, `twitter-image`) a tono. Se quitan las tipografías Bricolage Grotesque y Atkinson Mono (también de `package.json` y del lockfile). Segunda pasada con las reglas de diseño UI: barra superior compacta en pantallas angostas (estado de la demo y enlaces plegados en "Menú"), esqueletos de carga con la forma del contenido, objetivos táctiles de 44 px, componente `Etiqueta` y clases `panel`/`skeleton`, escala `text-micro` y sombra de la cinta como tokens, estado vacío de la conversación y del parte con acción.
- Plantillas de prompt con variables para las rondas de los especialistas (ADR-005, decisión 15).
  - Núcleo (`packages/core/src/plantillaRonda.ts`): `definirPlantillaRonda`, `PlantillaRonda` (inmutable, con `id` y `version` entera) y `ErrorPlantillaRonda` con códigos. Marcadores `{{nombre}}`; variables con descripción, obligatoria u opcional con valor por defecto y largo máximo. La definición falla si un marcador no está declarado, una variable no se usa o un nombre o el id son inválidos; `completar` falla si falta una obligatoria, sobra una no declarada, un valor no es texto o pasa su largo. Sustitución de una sola pasada. Cada valor va entre `«` y `»`, con esos delimitadores, los corchetes y los caracteres de control neutralizados, y el texto termina con un aviso de que lo delimitado es dato.
  - `Sesion.correrRonda` acepta `{ plantilla, variables? }` además de `{ consigna, contexto? }` (excluyentes; con las dos formas lanza `TypeError`). `OpcionesRonda` pasó a ser una unión; `validarOpcionesRonda` sigue existiendo y `resolverOpcionesRonda` valida y devuelve el texto armado. Los topes `MAX_CONSIGNA_RONDA` y `MAX_CONTEXTO_RONDA` se aplican al resultado.
  - Traza: `ronda_inicio` suma `plantilla_id`, `plantilla_version` y `plantilla_variables` (nombres, nunca valores); `intencion_inicio.texto` lleva la consigna de la plantilla sin sustituir.
  - Ejemplo: `PLANTILLA_RONDA_TESORERIA` (variables `memoria`, `situaciones_permitidas` y `foco` opcional), la opción `foco` de `correrRondaTesoreria` y `npm run ejemplo:plantilla`.
  - Pruebas de definición, de `completar`, de la ronda con plantilla (exclusión mutua, traza sin valores) y de seguridad (un valor hostil llega como dato delimitado).
- README (inglés y español): la parte de arriba se reescribió con una escena de la demo (el especialista de tesorería recomienda con evidencia, la persona acepta y confirma), por qué importa, cómo probarlo en cuatro comandos, qué no está probado y a dónde ir después, más un índice. Se corrigieron frases desactualizadas: `packages/indicadores` ya lo usa el especialista de tesorería, el conteo de pruebas de `apps/web` (211) y el estado de ADR-005 (los evals de rondas ya existen; falta solo el respaldo del INDEC).
- `docs/demo/web.gif` regrabado con el rediseño (tema claro, grabado con `colorScheme: 'light'` contra el build de producción) y el recorrido del especialista de tesorería: el especialista recomienda con su evidencia (inflación con su fuente), la persona acepta como operador, aparece la tarjeta de confirmación con USD 1.314,19 calculado por el servidor, confirma y el comprobante queda sellado. Dura 25,5 s, mide 1000 x 633 y pesa 3,0 MB (el anterior, 4,1 MB). El spec `apps/web/e2e/grabacion.spec.ts` graba ese recorrido y trae en su encabezado los comandos exactos para regenerarlo.
- `apps/web`: el especialista de tesorería en la demo (ADR-005, paso 6, parte de la web).
  - Al crear la sesión, después del parte del día, el servidor corre la ronda de `correrRondaTesoreria` con el modelo guionado (determinista, sin red): rol de solo lectura, topes y memoria de la sesión. No cuenta como mensaje de la persona y todos sus eventos de traza llevan `iniciada_por: "servidor"`. Con modelo real, solo en local y con `AGENTIC_WEB_MODO_REAL=1`, se lanza aparte; en Vercel nunca.
  - La recomendación se ve en la mesa, arriba del parte, con el componente `Recommendation` (consejo, motivo, evidencia con origen y fecha, inflación incluida). "Aceptar" y "Descartar" mandan solo el `recomendacion_id` con el rol elegido en la tarjeta; el servidor verifica el permiso de ese rol. Se quitó de `Recommendation` el texto provisorio "Aceptar todavía no ejecuta nada".
  - "Revisar de nuevo" (`POST /api/sesion/[id]/especialista/ronda`): tras descartar, la situación no se repite y la pantalla dice que la silenció un rechazo reciente. "Lo que recuerda el especialista" (`GET /api/sesion/[id]/especialista`) muestra la foto de la memoria y `DELETE /api/sesion/[id]/especialista/memoria` la borra. Es la decisión 6 del ADR ("la persona puede verla y borrarla").
  - Memoria y registro de recomendaciones por sesión de demo, en memoria del proceso: un visitante no ve ni borra lo de otro. Las llamadas al modelo de la ronda se cuentan aparte (`llamadasRonda`); las garantías auditan también sus peticiones y herramientas.
  - `/componentes`: el ejemplo de `Recommendation` ahora sale de una ronda real del especialista, ya no de una fuente de prueba.
  - Pruebas de servidor, de componentes y e2e del especialista.
- Especialista de tesorería de punta a punta en el núcleo y en `examples/erp-sintetico` (ADR-005, primera mitad del paso 6).
  - Núcleo: aceptar una `Recommendation` se resuelve por `recomendacion_id` en el servidor, con el permiso del rol de quien acepta y preparando la operación como un comando de esa persona; el destino (`preparar_*` o lectura, nunca `confirmar_*`) vive en un registro por tenant del `Orquestador` con vigencia propia (`RegistroRecomendaciones`, 24 horas por defecto). Ganchos `alRecomendacion` (emitida, aceptada, descartada), `situacionesPermitidas` en `correrRonda` y evidencia de otras lecturas de la misma corrida (`data.fuentes_adicionales`). Al modelo ya no le llegan la `tool` ni los `args` del destino.
  - Contrato: `RecomendacionServidor.accion` lleva `tool` y `args`; `Recommendation` suma `fuentes_adicionales` (opcional, hasta 4 ids).
  - Ejemplo: tool `sugerir_recomendaciones_tesoreria` con cuatro situaciones, `correrRondaTesoreria` (pre-chequeo por cálculo, filtro de la memoria, ronda de solo lectura) y `npm run ejemplo:especialista`, con su página en `docs/ejemplos/especialista.md`.
- Evals de rondas del especialista de tesorería (ADR-005): `evals/rondas.json` y `evals/rondas.ts`, 13 casos aparte de las 73 frases (memoria inicial, día, valor fijo del indicador, ajustes a los datos del ERP y guion del modelo). Verifican el desenlace (recomendación, sin novedades o ronda sin correr por el pre-chequeo o la memoria, con cero llamadas al modelo), que cada valor de evidencia resuelve a una lectura de la ronda, que `consejo` y `motivo` no tienen dígitos, que el destino registrado nunca es `confirmar_*`, que la traza no tiene escrituras y está marcada como iniciada por el servidor, y los topes. Corren en `npm run eval` y `npm run check` (offline exige 100 %), con sección propia en `evals/reportes/ultimo.md` y `.json` y una línea propia en el resumen; con `--proveedor=openai` corren sin exigir la trayectoria exacta y omiten los casos que dependen de un guion que se equivoca a propósito. `--filtro=ron` los elige.
- Prueba de seguridad del flujo completo del especialista (ronda, aceptar, confirmar con credencial y motivo) en `tests/seguridad.test.ts`.
- `apps/web`: superficie web de referencia (Next.js 16, build con webpack) para los componentes de `contracts/genui`.
  - Renderer genérico que valida cada sobre y dibuja los diez componentes, con la procedencia de cada dato marcada (servidor, propuesta del modelo, escrito por la persona). Catálogo en `/componentes`.
  - Servidor del modo demo (`/api/sesion`): una sesión por navegador con su ERP sintético, un LLM guionado y la traza en vivo; sin red ni claves. El modo con LLM real existe solo en local, con opt-in explícito, y queda deshabilitado en Vercel.
  - Aplicación en `/`: chat, mesa de componentes, cinta de auditoría, cuatro recorridos guiados y las garantías verificadas en el servidor por sesión.
  - Pruebas: 126 unitarias y de componentes en `npm test` y pruebas e2e de Playwright con `npm run e2e`.
- Listo para Vercel (proyecto con raíz en `apps/web`, sin variables de entorno): `apps/web/vercel.json` y la ubicación de los contratos buscada hacia arriba desde el cwd.
- Cabeceras de seguridad en todas las rutas: Content-Security-Policy con nonce por pedido (`proxy.ts`, sin `unsafe-eval` en producción), `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`/`frame-ancestors` y `Permissions-Policy`. Un e2e falla ante cualquier violación de CSP durante el recorrido del supervisor.
- Límite de abuso en memoria: como máximo 20 sesiones nuevas por IP cada 10 minutos (`429` con `Retry-After`), además del tope global de 50 sesiones.
- Meta tags de la demo (title, description, Open Graph y Twitter card, `robots`) e imagen de vista previa generada por la propia app, sin servicios externos.
- `docs/demo/web.gif`: grabación del recorrido "egreso de caja que pide supervisor", con su spec de grabación (`apps/web/e2e/grabacion.spec.ts`, solo con `E2E_GRABACION`).
- CI: job `e2e` que instala Chromium de Playwright, corre `npm run e2e` y sube el reporte como artefacto si falla.
- `apps/web`: rediseño de la primera pantalla: la mesa vacía muestra la tesis ("El modelo propone. La persona decide.") con un comprobante de muestra anotado, cabecera en una fila con los estados en una franja, recorridos con descripción y rol, y bordes de talonario en el papel.

- `apps/web`: parte del día. Al crear la sesión el servidor corre `alertas_del_dia` por el modo directo del orquestador (`comando`, rol `lectura`, sin modelo) y la mesa abre con los avisos agrupados por prioridad en lugar de la mesa vacía; la muestra del comprobante queda detrás de "Ver el comprobante de muestra".
  - Cada aviso trae la recomendación armada por el servidor (tool, args y rol): preparar el pago, la orden de compra o el cambio de precio, o "Ver el detalle". Al tocarla se ve el turno en la conversación y el resultado en la mesa; el aviso queda "Hecho" solo cuando el servidor confirma la propuesta. Estados de cargando, error con "Reintentar la revisión" (`POST /api/sesion/[id]/revision`) y sin novedades.
  - La corrida automática queda en la traza con `iniciada_por: "servidor"` en cada evento, no cuenta como mensaje de la persona y no altera las garantías. Si cambia `examples/erp-sintetico`: `AccionRecomendada` y `accionesRecomendadasDelDia()`, sin tocar la salida de `alertas_del_dia`.
  - En pantallas angostas, la conversación suma el conteo real y "Ver el parte del día", y la pestaña Mesa avisa que llegó.

- Componente `Recommendation` (v1), décimo del catálogo cerrado (ADR-005, paso 5). Existe en el contrato, el núcleo y la web; todavía ningún agente lo emite ni hay una tool que produzca recomendaciones.
  - `contracts/genui/components/Recommendation.v1.schema.json`: identificador, especialista, prioridad, situación, título, evidencia (de 1 a 8 valores, cada uno con origen y fecha) y acción opcional, todo del servidor (`x-source`); `consejo` y `motivo` del modelo, sin ningún dígito (el schema también lo exige). `client-message.schema.json` suma `recomendacion_id` en `ui.action`.
  - `Compositor`: descarta `consejo` o `motivo` con cualquier dígito (`texto_con_digitos`, más estricto que `contieneMonto`; nuevo `contieneDigito` en `util`); sin `consejo` rechaza y el modelo reintenta, y el descarte queda en la traza. Lifecycle propio (`dismiss_on: ["action_done"]`). Hidratador desde una lectura `{ recomendaciones: [...] }` (tipo `SalidaRecomendaciones` en `@agentic-erp/mcp-contract`, documentado en `CONTRACT.md`); el modelo elige con `recomendacion_id` y la pantalla no recibe `tool` ni `args`.
  - Acciones `aceptar` (solo con acción ofrecida) y `descartar`, sin `confirms`. `descartar` retira la tarjeta. `aceptar` todavía no se resuelve en el servidor: deja el evento `recomendacion_aceptada_sin_resolver` y avisa que no se hizo nada; un id que la sesión no emitió deja `recomendacion_desconocida`.
  - `apps/web`: componente `Recommendation` (evidencia al lado del consejo, accesible por teclado), tipos regenerados y ejemplo en `/componentes` armado por el `Compositor` real desde una fuente de prueba, rotulado como tal.
- Rondas autónomas en el núcleo (ADR-005, paso 3): `Sesion.correrRonda(dominio, { consigna, contexto?, topeUsd, topePasos })` corre un agente sin pasar por el router y sin persona. Devuelve un `ResultadoRonda` con `estado` (`resultado`, `sin_novedades` o `error`), `sobres`, `codigo`, `gastoUsd` (`null` si el proveedor no informa costo) y `pasos`. No hay planificador: ningún despliegue dispara rondas todavía.
  - Solo lectura impuesta por el núcleo: el modelo no recibe la declaración de ningún `preparar_*`; si igual lo llama, `tool_bloqueada` con `motivo: "ronda_solo_lectura"`. Nunca hay `propuesta_guardada`. Sin `clarify` ni `ConfirmationCard`, `Clarification`, `FormCard`, `ErrorNotice` o `StatusToast` como resultado. Las corridas normales no cambian.
  - Marca de origen en el núcleo, por corrida: todos los eventos de la ronda llevan `iniciada_por: "servidor"` (`INICIADA_POR_SERVIDOR`). `Sesion.manejar`, `texto` y `comando` aceptan `{ iniciadaPor }` (`OpcionesCorrida`); `TrazaEnVivo` de `apps/web` deja de guardar ese estado (se quita `iniciadaPor`) y el parte del día usa la opción.
  - No es un turno de la persona: no escribe en `MemoriaSesion`, no toca `ultimaCorrida`, la intención en curso, las propuestas abiertas ni una aclaración pendiente, y no guarda la foto de la sesión.
  - Cola por sesión: `manejar`, `texto`, `comando` y `correrRonda` de una `Sesion` corren de a uno, en orden de llegada. `ui.dismissed` no espera: tiene que poder cortar la corrida en curso.
  - Topes por ronda, verificados antes de cada llamada al modelo: `RONDA_TOPE_GASTO` y `RONDA_TOPE_PASOS`, sin resultado parcial; una sola llamada puede pasarse del tope de gasto porque su costo se conoce después. El presupuesto global del proveedor sigue aplicando. Otros códigos: `SIN_NOVEDADES` (solo dentro de una ronda), `RONDA_DOMINIO_DESCONOCIDO`, `RONDA_FALLIDA`.
  - `BLOQUE_RONDA` (se antepone al prompt solo en una ronda), `MedicionIntencion.gastoUsd` y los eventos de traza `ronda_inicio`, `ronda_fin` y `ronda_excepcion`.
  - `npm run ejemplo:ronda` y `docs/ejemplos/ronda.md`; pruebas en `tests/rondas.test.ts`, `tests/seguridad.test.ts` y `examples/erp-sintetico/tests/ronda.test.ts`.
- `packages/indicadores` (`@agentic-erp/indicadores`): servidor MCP de solo lectura con la tool `consultar_indicador` (`inflacion_mensual` e `inflacion_interanual`), que cumple el contrato (`contexto` requerido, prefijo `consultar_`) y devuelve la forma de métricas que hidrata `KpiTiles`, más serie, URL de la fuente, fecha de consulta y procedencia (`en_vivo`, `cache` o `valor_fijo`). Paso 4 de [ADR-005](docs/adr/ADR-005-especialistas.md).
  - Por defecto no usa la red: responde con un valor fijo guardado (`src/valores-fijos.json`, capturado el 09/12/2026 de la API del Banco Central: octubre de 2026, 2,2 % mensual y 33,1 % interanual). La consulta en vivo a la API de Estadísticas Monetarias v4.0 se activa con `INDICADORES_EN_VIVO=1` o `enVivo: true`; con `fetch` inyectable, timeout, validación estricta de la respuesta y último valor bueno marcado como viejo si la fuente cae (sin valor guardado, error `FUENTE_NO_DISPONIBLE`).
  - Devuelve solo números, fechas y valores de listas cerradas: ningún texto de la fuente llega a la salida. Interfaz `FuenteIndicador` como punto de extensión; el respaldo con el archivo del INDEC queda pendiente.
  - `npm run ejemplo:indicadores`. Todavía no está en las tools de ningún agente.
- Memoria del especialista (ADR-005, decisiones 6 y 7), todavía sin uso por ningún agente ni por el `Orquestador`: `MemoriaEspecialista` guarda por `(tenant, especialista)` las últimas `MAX_RECOMENDACIONES_RECORDADAS` (50) recomendaciones emitidas (id, código de situación, tool, fecha AAAA-MM-DD y desenlace `pendiente`, `aceptada`, `rechazada`, `ignorada` o `vencida`) y preferencias de un conjunto cerrado que declara quien la construye. Todo valor pasa por la forma de identificador de `MemoriaSesion` (`esIdentificador`): sin texto libre, montos, motivos, usuarios, tokens ni `source_id`. Operaciones: `registrar`, `anotarDesenlace`, `fijarPreferencia`, `quitarPreferencia`, `rechazadaReciente(situacion, hoy, dias)` (la fecha llega por parámetro), `texto()`, `exportar()` / `MemoriaEspecialista.restaurar()` (foto `version: 1` con `tenant`, `especialista` y `guardadoEn`; una foto manipulada pierde lo que no cumple la forma) y `borrar()`.
- Puerto `AlmacenEspecialistas` (`guardar`, `cargar`, `borrar` con clave `(tenant, especialista)`) con `AlmacenEspecialistasMemoria` y `AlmacenEspecialistasArchivo` (`dir/<tenant>/<especialista>.json`, escritura atómica, permisos 0600, ids validados contra path traversal). Al cargar rechaza una versión desconocida y una foto de otra identidad; un archivo corrupto lanza error. No reutiliza `AlmacenSesiones`.
- `npm run ejemplo:memoria` y `docs/ejemplos/memoria-especialista.md`.

### Corregido

- `apps/web`: el aviso que deja Aceptar o Descartar en el panel del especialista (por ejemplo, falta de permiso) ya no se borra con la relectura que sigue a la acción; antes aparecía un instante y desaparecía. La prueba e2e que lo cubre era intermitente por eso y ahora busca el aviso dentro del panel.

### Cambiado

- La ronda de tesorería arma su contexto con una plantilla: el texto que ve el modelo suma los delimitadores `«` `»` en cada valor, la frase «Foco de la ronda» y un aviso de que lo delimitado es dato. `apps/web/lib/servidor/guionEspecialista.ts` (el modelo guionado de la demo) acepta esos delimitadores al leer las situaciones permitidas; no cambia nada más en `apps/web`.
- Semilla del ERP sintético y demo del especialista de tesorería: con la semilla ahora dispara también `pagos_sin_cobertura`, y es la primera recomendación de la demo. "Aceptar" con un rol con permiso muestra la tarjeta de confirmación de una transferencia interna del Galicia al Nación por 1.314,19 USD (el faltante que calcula el servidor, bajo el umbral de supervisor); con un rol sin permiso, el aviso y la tarjeta sigue ahí.
  - Datos: un traspaso del 24/03/2026 de 55.000,00 USD del Nación al Galicia, hecho por el banco y fuera del ERP (dos movimientos bancarios `transferencia_interna`, sin registro de transferencia). El total en USD, la posición de tesorería y las demás áreas no cambian; el saldo del Nación pasa de 62.456,31 a 7.456,31 y el del Galicia de 21.302,85 a 76.302,85, y el extracto suma dos movimientos (se corren los ids `mba_` posteriores al 24/03).
  - `sugerir_recomendaciones_tesoreria`: a igual prioridad, `pagos_sin_cobertura` sale antes que las demás (tiene fecha límite); después, por id.
  - `npm run ejemplo:especialista` pasa a mostrar `pagos_sin_cobertura` el primer día. `evals/rondas.json`: ron-04 sin ajustes (dispara con la semilla), ron-07 con las cuatro situaciones silenciadas y ron-10 con el traspaso revertido. Pruebas y documentación actualizadas, con el recorrido aceptar, tarjeta de confirmación y confirmar en las pruebas de servidor y en el e2e.
- Los textos que decían nueve componentes ahora dicen diez (README en los dos idiomas, `/componentes`, pruebas).
- README (los dos idiomas): la fila "Aprender o adaptarse" aclara que los agentes de hoy no aprenden y que el núcleo trae una memoria de especialista aún sin uso; sección nueva "Memoria del especialista" / "Specialist memory".
- `apps/web`: los resúmenes de la `ConfirmationCard` y del `DetailCard` apilan etiqueta y valor en pantallas angostas (antes un valor largo quedaba cortado a 390 px).
- README (los dos idiomas): arriba va el GIF de la demo web; el GIF de terminal pasa a la sección "Demo de terminal" / "Terminal demo". Sección nueva "Demo web" / "Web demo" con el límite conocido de las sesiones en memoria, y la superficie de referencia sale de "Pendiente".
- `sitio/`: pasada de diseño sobre la página de presentación (los dos idiomas). Todo el CSS sale de tokens (espaciado en escala de 4 px, radios, trazos, sombras, escala tipográfica y colores) y se quitaron los estilos en línea. Áreas táctiles de 44 px o más en botones, enlaces de la barra y el selector de idioma; la barra conserva el enlace a GitHub en pantallas angostas; estados hover, active, focus-visible y disabled en todo lo que se toca; la segunda tarjeta del especialista queda al lado de su explicación en pantallas anchas; la grilla se adapta a 320 px sin desborde y el GIF reserva su espacio. Sin cambios de contenido ni de identidad.

## [0.3.0] - 2026-12-06

### Agregado

- `examples/langgraph` (workspace privado, `npm run ejemplo:langgraph`): un `StateGraph` de LangGraph.js de tres nodos (`preparar`, `esperar_persona`, `cerrar`) con `MemorySaver` como agente, y la confirmación por el `Confirmador` de la sesión. Al estado del grafo, al valor del `interrupt` y al de `resume` no entran el token ni la credencial; las pruebas serializan lo que guarda el checkpointer y lo verifican. Dependencias nuevas solo en ese workspace: `@langchain/langgraph` 1.7.7, `@langchain/core` 1.5.2 y `zod` 4.6.7 (MIT).
- `docs/comparacion-langgraph.md` y `docs/langgraph-comparison.md`: qué resuelve LangGraph, qué resuelve proponer/confirmar y cómo se usan juntos.
- `@agentic-erp/example-erp-sintetico` declara `exports` (como `core`) para poder importarse desde otros workspaces.
- Experimental: elicitation de MCP solo para el motivo de un step-up. `ClienteMcp` acepta `alPedirDatos` (opt-in: declara `elicitation: { form: {} }` y atiende `elicitation/create`; modo URL se rechaza, si la función lanza se responde `cancel`). El servidor de ejemplo, si el cliente declaró la capacidad, el nivel pide motivo, el supervisor (si se pide) ya se verificó y el motivo no vino en `autorizacion`, lo pide con `elicitInput`; `decline`, `cancel` o contenido inválido dan `STEP_UP_REQUERIDO` sin consumir la propuesta. Usuario y credencial nunca se piden por esta vía. `ErpSintetico.confirmar` recibe `pedirMotivo` opcional. Límites: revisión 2025-11-25 del SDK 1.x (la 2026-07-28 cambió el mecanismo) y tiempos de espera. `docs/adr/ADR-004-elicitation-del-motivo.md`.
- Persistencia de sesiones: `Sesion.exportar()` devuelve un `EstadoSesion` JSON versionado y `Orquestador.retomarSesion(estado, contexto)` / `Orquestador.retomar(sessionId, contexto)` la retoman en otro proceso conservando el `sessionId`. Se rechaza una foto de otro `tenant` o `usuario` (el rol puede cambiar) y una versión desconocida. No se persiste la aclaración en curso (`pendiente`) ni las salidas de la última corrida.
- El token de confirmación se guarda solo como hash (`token_sha256`) y la `salida` de la foto no lo lleva. Tras retomar, `ProposalStore.tokenCoincide` compara hashes en tiempo constante y el `Confirmador` usa el token que mandó la superficie; con el token en memoria nada cambia. `ProposalStore.exportar()` / `ProposalStore.restaurar()` y `MemoriaSesion.exportar()` / `MemoriaSesion.restaurar()`.
- Puerto `AlmacenSesiones` (`guardar`, `cargar`, `borrar`) con `AlmacenSesionesMemoria` y `AlmacenSesionesArchivo` (un JSON por sesión, escritura atómica, permisos 0600, `sessionId` validado; un archivo corrupto lanza un error claro). Opción `almacenSesiones` en `OpcionesOrquestador`: la `Sesion` guarda al terminar cada mensaje (`manejar`, `texto()` y `comando()`), también si el manejo lanzó; un fallo del almacén deja el evento de traza `sesion_no_guardada` y no rompe la respuesta. Ayuda `sinPropuestasVigentes`.
- `docs/adr/ADR-003-persistencia-de-sesiones.md`.

- Trazas medibles: los eventos que cierran una operación llevan `duracion_ms` (`llm_respuesta`, `llm_error`, `tool_ok`, `tool_error`, `propuesta_guardada`, `router`, `confirmacion_aplicada`, `confirmacion_rechazada` de origen servidor y `confirmacion_sin_respuesta`). Opción `ahoraMs` en `OpcionesOrquestador` (reloj monótono inyectable, por defecto `performance.now`) que llega al `AgentRunner`, al `Confirmador` y a la `Sesion`; también `ahoraMs` en `DepsRunner` y `OpcionesConfirmador`.
- Uso del modelo en la traza: `llm_respuesta` y `router` suman `modelo`, `entrada_tok`, `salida_tok` y `costo_usd` (null si no es un número). Los nombres evitan la palabra "token" para no chocar con la redacción de secretos, que queda igual. `PlanRouter` suma `consultoModelo` y `uso`; `llm_error` suma `codigo`.
- Evento `intencion_fin` al cerrar cada intención (texto, comando y cada tramo tras una aclaración, una sola vez por corrida): `resultado` (`ok`, `error`, `cancelada`, `aclaracion`), `codigo`, `duracion_ms`, `llamadas_modelo`, `entrada_tok`, `salida_tok`, `costo_usd` y `tools`.
- `OpcionesTrace.alRegistrar`: suscripción a cada evento ya redactado, con la excepción del suscriptor atrapada.
- Exportador OTLP/HTTP sin dependencias (`packages/core/src/otel.ts`): `trazaAOtlp` (pura, ids deterministas con sha256), `exportarOtlp` (nunca lanza) y `ExportadorOtlp` (se conecta por `alRegistrar`, exporta al cierre de la intención o de la confirmación, con tope de memoria). Atributos `gen_ai.*` según las convenciones semánticas de OpenTelemetry para GenAI (en desarrollo) y `agentic_erp.*` propios. No salen argumentos, textos, motivos ni resultados.
- `docs/ejemplos/auditoria.md` y `npm run ejemplo:auditoria` son reproducibles: relojes de paso fijo y ids numerados.
- Sección de observabilidad en los README.

- Reintentos del proveedor de LLM: `ProveedorConReintentos` (3 intentos, backoff exponencial de 500 ms a 8 s con jitter, `esperar`, `azar` y `alReintentar` inyectables) reintenta solo `LlmError.reintentable`. `LlmError` suma `reintentable` y `status`; `OpenAiCompatibleProvider` marca como reintentables el error de red, el tiempo agotado, un cuerpo ilegible con status ok y los HTTP 408, 429 y 5xx; el resto de los 4xx y el JSON válido sin mensaje no. Orden recomendado: `ProveedorConPresupuesto(ProveedorConReintentos(real))`. `evals/runner.ts` lo usa con `--proveedor=openai`. Ayudas `calcularEsperaMs` y `esperarMs`.
- Aborto real de la llamada al modelo: `LlmRequest.senal`. `OpenAiCompatibleProvider` la combina con su timeout y un aborto de la persona sale como `LLM_CANCELADO` (nunca reintentable); `ScriptedProvider` la ignora y no la registra. `AgentRunner` pasa `intencion.senal`; `hastaCancelar` queda como red de seguridad.
- Timeout por llamada a tools en `Herramientas` (`timeoutToolMs`, 30 000 ms; 0 o `Infinity` lo desactiva) y reintento ante excepción del transporte o tiempo agotado: lecturas (`intentosLectura`, 2) y `preparar_*` solo si declaran `idempotency_key`, con la misma clave e `id_intencion` en cada intento (`intentosPreparar`, 2). `confirmar_*` nunca se reintenta solo. `InvocacionTool.intentos` y evento de traza `tool_reintento`. `ClienteMcp` acepta `timeoutLlamadaMs` para `callTool`.

- La sesión recuerda qué pasó con cada propuesta: `MemoriaSesion.anotarDesenlace({ proposalId, tool, desenlace })` con `confirmada`, `cancelada`, `vencida`, `rechazada` o `abandonada` (ventana de 5, una misma propuesta se actualiza sin duplicarse) y `texto()` suma `Propuestas recientes: preparar_x prop_0001 confirmada; ...`, que llega al primer agente de la intención siguiente. Solo tool, id y desenlace: sin montos, motivos, usuarios, credenciales ni tokens; un id o una tool con caracteres fuera de `[A-Za-z0-9_.:-]` no se anota. La `Sesion` anota al confirmar (también si fue idempotente), al cancelar o descartar la persona, al vencer, ante un cierre definitivo del servidor (`rechazada`; si el servidor dice que ya estaba confirmada se anota `confirmada`) y como `abandonada` cuando llega una intención nueva o la pantalla retira la tarjeta (`superseded`, `timeout`), porque ahí nadie la canceló a propósito. Un rechazo corregible no anota nada. `EstadoMemoriaSesion.desenlaces` es opcional: la foto sigue en `version: 1` y una foto vieja se restaura sin desenlaces.
- Regla 10 del prompt común (`reglasComunes`): el agente no debe afirmar que algo se hizo si la propuesta no figura como `confirmada`.
- Evals contra un modelo real con umbrales: `--umbral`, `--umbral-tools`, `--umbral-componente` (fracción mínima, 0 a 1), `--costo-max-usd` (falla también si el costo no se puede calcular) y `--latencia-max-ms` (sobre el p95 por frase). Con uno incumplido el runner sale con código 1 y un bloque que dice cuál, con valor medido y exigido; un flag inválido o desconocido sale con 2. En offline el 100 % sigue siendo obligatorio y los umbrales se ignoran con un aviso. Script `npm run eval:real`. Parseo y evaluación en funciones puras de `evals/lib.ts` (`parsearOpcionesEval`, `evaluarUmbrales`).
- Latencia por frase en los evals (reloj inyectable): mediana, p95 y máximo en el reporte y el JSON, solo con un modelo real; offline se omite porque mide la máquina.
- `--trayectoria=estricta|superconjunto` para elegir cómo se comparan las tools con un modelo real (por defecto `superconjunto`, el comportamiento anterior); el reporte nombra el modo.

### Corregido

- Un cuerpo ilegible en una respuesta ok del modelo ya no escapa como `SyntaxError`: sale como `LlmError` `LLM_NO_DISPONIBLE`.

- Un error devuelto por una tool pasa por `quitarSecretos` antes de llegar al modelo, igual que un resultado correcto: un `confirmation_token` o una credencial en el cuerpo del error ya no se le muestran.
- Una excepción del transporte MCP ya no se escapa del bucle del agente, del modo directo ni del `Confirmador`. En el bucle el modelo recibe `TOOL_NO_DISPONIBLE` (y el código queda disponible para `report_error`); en modo directo sale un `ErrorNotice` reintentable; al confirmar el resultado es `CONFIRMACION_SIN_RESPUESTA`, la propuesta queda abierta y repetir con la misma clave de idempotencia es seguro. Eventos de traza nuevos: `tool_excepcion` y `confirmacion_sin_respuesta` (sin token ni credencial).
- `Confirmador` verifica el rol con `Permisos.puedeConfirmar` antes de llamar al servidor (opción `permisos`, que la `Sesion` pasa desde el orquestador): sin permiso devuelve `PERMISO_DENEGADO`, deja la traza `confirmacion_rechazada` y no consume la propuesta. El servidor sigue reverificando.

### Cambiado

- `Herramientas.desde(cliente, opciones?)` exige conformidad con el contrato: si `verificarConformidad` encuentra hallazgos de nivel `error`, lanza un `Error` que los lista. Opciones `capacidades` y `verificar: false` (solo pruebas). Quien use servidores falsos o catálogos parciales tiene que pasar `capacidades` o `verificar: false`.
- Los argumentos que manda el modelo se validan con ajv contra el esquema que ve el modelo (sin campos reservados) antes de llamar al servidor; si no cumplen, la tool no se llama y el modelo recibe `PARAMETRO_INVALIDO`. Si el esquema del servidor no compila no se bloquea: se saltea esa tool y queda el evento de traza `validacion_args_omitida` una vez. No aplica a `confirmar_*`.

### Documentación

- Los README (inglés y español) suman la sección de persistencia de sesiones y sacan el pendiente de persistencia del `ProposalStore`.
- `CONTRACT.md`: la sección de conformidad describe lo que hace `Herramientas.desde`; los códigos generados por el orquestador; y `SalidaSerie` se documenta con su forma real (`x` y `series[].valores`, no `puntos`).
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
