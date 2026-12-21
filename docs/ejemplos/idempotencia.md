# Idempotencia: una operación confirmada se ejecuta una sola vez

Si la persona toca «Confirmar» dos veces, o si la respuesta se pierde y vuelve a tocar, la operación se aplica una sola vez en el ERP. Este ejemplo lo muestra con tres casos que corren sin red ni modelo real (ERP sintético y modelo guionado).

## Qué muestra

El modelo propone un egreso de caja (`preparar_movimiento_caja`) y el servidor calcula el monto. La persona confirma: la pantalla manda solo el token de la propuesta, que viaja de la pantalla a la sesión y nunca pasa por el modelo ni por las trazas. La clave de idempotencia no la manda la pantalla: el `Confirmador` la deriva del tenant, el usuario y el `proposal_id` (`claveIdempotencia`, en `mcp-contract`), así que todo reintento de esa propuesta lleva la misma clave. El importe es bajo a propósito para que no pida credencial de confirmación, que acá no es el tema.

Las dos defensas, una detrás de la otra:

1. El `Confirmador` recuerda qué clave confirmó cada propuesta. Si llega la misma clave sobre una propuesta ya confirmada, devuelve el resultado guardado (`confirmacion_idempotente`) sin llamar al servidor.
2. El servidor (`confirmar_*`) guarda por clave lo que hizo. Si el `Confirmador` no llegó a enterarse de que se aplicó, el reintento llega con la misma clave y el servidor repite la respuesta sin repetir el efecto.

Los tres casos, y qué se cuenta en cada uno:

- **Doble clic.** La misma confirmación, dos veces seguidas. La segunda la resuelve el `Confirmador` sin llamar al servidor.
- **Respuesta perdida.** La confirmación se aplica en el servidor, pero la respuesta no llega: el `Confirmador` devuelve `CONFIRMACION_SIN_RESPUESTA` ("tocá confirmar de nuevo, no se va a duplicar") y deja la propuesta abierta. La persona vuelve a confirmar, el servidor reconoce la clave y contesta lo que ya había hecho. Acá el segundo intento sí llega al servidor, y el efecto es uno igual.
- **Dos confirmaciones concurrentes** (`Promise.all` sobre la misma sesión). Los mensajes de una sesión se procesan de a uno (ADR-003): la segunda espera a la primera y se resuelve como en el doble clic.

El conteo de operaciones sale del estado real del ERP sintético (`erp.datos.movimientos` antes y después), no de un contador del script. Las "llamadas a `confirmar_*` en el servidor" se cuentan en el borde entre el `Confirmador` y el servidor, donde el script también simula el corte de red del segundo caso.

## Cómo correrlo

```bash
npm run ejemplo:idempotencia
```

Código en [`examples/erp-sintetico/src/idempotencia.ts`](../../examples/erp-sintetico/src/idempotencia.ts); las pruebas que fijan los mismos casos, en [`examples/erp-sintetico/tests/idempotencia.test.ts`](../../examples/erp-sintetico/tests/idempotencia.test.ts).

## Salida real

Pegada tal como la imprime el script (21/12/2026):

```text
# Doble clic: la misma confirmación enviada dos veces seguidas
  confirmación 1: {"nivel":"exito","mensaje":"Egreso de caja registrado.","evento":"aplicada","servidorRepitio":false}
  confirmación 2: {"nivel":"exito","mensaje":"Egreso de caja registrado.","evento":"idempotente"}
  confirmaciones enviadas=2, llamadas a confirmar_* en el servidor=1, movimientos de caja nuevos en el ERP=1

# Respuesta perdida: el servidor aplica, la respuesta no llega y la persona vuelve a confirmar
  confirmación 1: {"nivel":"aviso","mensaje":"No pude saber si se aplicó; tocá confirmar de nuevo, no se va a duplicar.","evento":"sin_respuesta"}
  confirmación 2: {"nivel":"exito","mensaje":"Egreso de caja registrado.","evento":"aplicada","servidorRepitio":true}
  confirmaciones enviadas=2, llamadas a confirmar_* en el servidor=2, movimientos de caja nuevos en el ERP=1

# Dos confirmaciones concurrentes de la misma propuesta (Promise.all)
  confirmación 1: {"nivel":"exito","mensaje":"Egreso de caja registrado.","evento":"aplicada","servidorRepitio":false}
  confirmación 2: {"nivel":"exito","mensaje":"Egreso de caja registrado.","evento":"idempotente"}
  confirmaciones enviadas=2, llamadas a confirmar_* en el servidor=1, movimientos de caja nuevos en el ERP=1
```

En los tres casos hay dos confirmaciones y queda un solo movimiento de caja en el ERP. En el segundo, el servidor recibe dos llamadas y aun así el efecto es uno.

## Límite: dos confirmaciones concurrentes sin la cola de la sesión

La garantía del caso concurrente la da la cola de la sesión. Si alguien llama al `Confirmador` directamente, con dos confirmaciones en el mismo instante sobre un mismo almacén de propuestas, el efecto en el ERP sigue siendo uno (la propuesta queda confirmada del lado del servidor y la segunda llamada se rechaza), pero la perdedora puede recibir `PROPUESTA_YA_CONFIRMADA` en lugar de la repetición idempotente. Una prueba lo fija. Dos sesiones distintas no comparten propuestas, así que no es un caso del diseño actual.

## Candado o clave de idempotencia

Un candado por tarea evita que dos ejecuciones de la misma tarea corran a la vez: la segunda espera o se descarta mientras la primera no termina. Es útil, pero cubre un solo momento: el de la simultaneidad.

La clave por operación evita repetir el efecto también cuando el reintento llega después. Es lo que pasa en la respuesta perdida: la primera ejecución ya terminó (el candado ya se soltó) y el reintento llega con la tarea libre. Un candado lo dejaría pasar y volvería a ejecutar; la clave lo reconoce porque el servidor guarda, por clave, qué hizo y con qué entrada, y contesta lo mismo. La misma clave con otra entrada se rechaza como conflicto.

En resumen: el candado responde "¿hay alguien ejecutando esto ahora?" y la clave responde "¿esta operación ya se hizo?". Se pueden combinar (la cola de la sesión hace de candado en el caso concurrente), pero el candado solo no alcanza para un reintento tardío, un proceso reiniciado o una respuesta perdida.

El mismo problema aparece en LangGraph: al reanudar una pausa el nodo pausado se ejecuta de nuevo desde el inicio, y la documentación pide que los efectos previos sean idempotentes o estén en otro nodo. Está explicado en [Aprobar una acción frente a proponer y confirmar](../comparacion-langgraph.md#aprobar-una-acción-frente-a-proponer-y-confirmar) y [Usarlos juntos](../comparacion-langgraph.md#usarlos-juntos) (`preparar` y `esperar_persona` en nodos separados), con el ejemplo en [`examples/langgraph`](../../examples/langgraph/README.md).
