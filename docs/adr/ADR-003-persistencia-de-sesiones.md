# ADR-003: Persistencia de sesiones con una foto en los límites de mensaje

- Estado: aceptada
- Relacionada con: ADR-001, ADR-002

## Contexto

Todo el estado de una `Sesion` vive en memoria del proceso: el `ProposalStore` (propuestas y lecturas, con el `confirmation_token` dentro de la salida literal), la `MemoriaSesion`, los componentes que soporta la superficie, la última corrida y la intención actual. Si el proceso se reinicia, o hay varias instancias (serverless), una propuesta ya mostrada no se puede confirmar: el `Confirmador` responde `PROPUESTA_NO_ENCONTRADA`.

## Decisión

- **Foto en los límites de mensaje.** `Sesion.exportar()` devuelve un `EstadoSesion` JSON, versionado (`version: 1`). Con la opción `almacenSesiones`, la `Sesion` lo guarda al terminar de procesar cada mensaje (`manejar`, y también `texto()` y `comando()` cuando se llaman directo), incluso si el manejo lanzó. `Orquestador.retomar(sessionId, contexto)` carga la foto y `retomarSesion` arma la `Sesion` en otro proceso. El `sessionId` se conserva.
- **La API sincrónica no cambia.** `ProposalStore`, `Compositor` y el runner siguen trabajando en memoria; solo el borde de la `Sesion` es asíncrono. El puerto es `AlmacenSesiones { guardar, cargar, borrar }`, con `AlmacenSesionesMemoria` y `AlmacenSesionesArchivo` (un JSON por sesión, escritura atómica, permisos 0600) como referencia para un solo nodo. Con varias instancias se implementa el mismo puerto sobre la base o el caché que ya tenga el despliegue.
- **El token solo como hash.** En la foto cada propuesta lleva `token_sha256` y su `salida` sale sin `confirmation_token`. Tras retomar, `ProposalStore.tokenCoincide` compara el hash del candidato contra el guardado en tiempo constante, y el `Confirmador`, que ya no tiene el token en claro, usa el que mandó la superficie (ya verificado) para llamar a `confirmar_*`; el servidor lo vuelve a comparar. Con el token en memoria el comportamiento es el de siempre.
- **Identidad verificada al retomar.** La foto guarda `tenant` y `usuario`; si no coinciden con el contexto, se rechaza con un error. El rol puede cambiar: lo decide quien autentica. Una versión de foto desconocida también se rechaza.
- **Vencimiento.** Las propuestas siguen venciendo por `expira_en` y la limpieza por TTL de `ProposalStore.limpiar()` no cambia. Una foto con todas sus propuestas vencidas no se borra sola: la limpieza es del adaptador. `guardadoEn` y `sinPropuestasVigentes(estado, ahoraMs)` ayudan a decidirla.

## Qué no se persiste

- **La aclaración en curso (`pendiente`)** y las señales de aborto: son de una corrida viva. Tras retomar, si había una pregunta de aclaración sin responder, la persona vuelve a pedir.
- **Las salidas de la última corrida** (`salidas` de `ultimaCorrida`): solo se guardan los ids de intención y de traza, que alcanzan para confirmar, cancelar y descartar.
- **El token en claro y la credencial de confirmación**: la credencial nunca pasa por el almacén de propuestas.

## Alternativas descartadas

1. **Guardar el token en claro.** Quien lea el almacén podría confirmar propuestas. Con el hash no obtiene nada utilizable.
2. **Hacer asíncrono el `ProposalStore`.** Obliga a tocar el `Compositor` y el runner, que lo usan en caliente, sin ganar nada: la foto en el borde de la sesión alcanza.
3. **Persistir en cada escritura del almacén.** Más escrituras y estados intermedios sin sentido para quien retoma; el límite de mensaje es consistente.

## Consecuencias

- Una propuesta mostrada se puede confirmar tras un reinicio o desde otra instancia, siempre que la superficie conserve el token que recibió.
- Quien lee el almacén persistido no obtiene tokens utilizables. Sí ve los datos de negocio de las propuestas y las lecturas (títulos, totales, filas): el almacén se protege como cualquier dato del ERP.
- Si el almacén falla al guardar, la respuesta sale igual y queda el evento de traza `sesion_no_guardada`; esa sesión no se podrá retomar hasta el próximo guardado correcto.
- Dos mensajes simultáneos de la misma sesión en instancias distintas se pisan (gana la última foto): el despliegue tiene que serializarlos o usar un almacén con control de versión.
- Un `AlmacenSesionesArchivo` con un archivo corrupto lanza un error claro al cargar, en vez de devolver `undefined`, para no confundir pérdida de datos con sesión inexistente.

## Comparación con el enfoque de un checkpointer de LangGraph

Según [su documentación de interrupciones](https://docs.langchain.com/oss/javascript/langgraph/interrupts), allá la pausa es un nodo suspendido que al reanudar se vuelve a ejecutar desde el inicio (por eso se exige que los efectos previos al `interrupt` sean idempotentes), y los valores de interrupt y de resume se guardan en el checkpoint. Acá la corrida del agente ya terminó cuando se muestra la tarjeta de confirmación: no hay nada suspendido que reanudar, así que alcanza con guardar el almacén de propuestas, y el token se guarda como hash.
